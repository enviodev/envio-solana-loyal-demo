import {
  indexer,
  type Action,
  type Protocol,
  type Reserve,
  type SvmOnSlotContext,
  type Vault,
  type VaultPosition,
} from "envio";
import {
  MAX_RATE_DRIFT,
  MIN_RATE_SAMPLE_LIQUIDITY,
  ONE_CENT,
  ONE_DOLLAR,
  PROTOCOL_ID,
  RATE_SAMPLES,
  RESERVES,
  dayStart,
  median,
  tokenGain,
  withdrawnInterest,
} from "../shared.js";

type Context = SvmOnSlotContext;

const U64_MAX = 2n ** 64n - 1n;

const fields = {
  instruction: ["accounts", "args", "path"],
  transaction: ["signature"],
  accountActivity: ["token.preAmount", "token.postAmount"],
  block: ["time"],
} as const;

const where = { accounts: { reserve: Object.keys(RESERVES) } };

const newReserve = (id: string): Reserve => {
  const known = RESERVES[id];
  if (!known) throw new Error(`Reserve ${id} isn't in RESERVES`);
  return { id, ...known, exchangeRate: 0, recentRates: [], loyalPrincipal: 0n, loyalCollateral: 0n };
};

const newVault = (id: string, time: number): Vault => ({
  id,
  firstSeenAt: time,
  currentReserve_id: undefined,
  principal: 0n,
  earned: 0n,
  rebalances: 0,
  rebalanceVolume: 0n,
});

const newProtocol: Protocol = {
  id: PROTOCOL_ID,
  vaults: 0,
  activeVaults: 0,
  earningVaults: 0,
  earned: 0n,
  rebalances: 0,
  rebalanceVolume: 0n,
};

/** A deposit into a reserve or a withdrawal from it, by anyone. */
type Flow = {
  kind: Action["kind"];
  owner: string;
  reserve: string;
  amount: bigint;
  collateral: bigint;
  /** The exchange rate its own numbers give, when they are exact enough. */
  rate: number | undefined;
  time: number;
  slot: number;
  signature: string;
  path: readonly number[];
};

const sampleRate = (reserve: Reserve, rate: number): Reserve => {
  const recentRates = [...reserve.recentRates, rate].slice(-RATE_SAMPLES);
  return { ...reserve, recentRates, exchangeRate: median(recentRates) };
};

const saveReserve = async (context: Context, reserve: Reserve, flow: Flow) => {
  const date = dayStart(flow.time);
  const id = `${reserve.id}:${date}`;
  const day = await context.ReserveDay.get(id);
  context.Reserve.set(reserve);
  context.ReserveDay.set({
    id,
    reserve_id: reserve.id,
    date,
    exchangeRate: reserve.exchangeRate,
    exchangeRateAt: flow.rate === undefined && day ? day.exchangeRateAt : flow.time,
    loyalCollateral: reserve.loyalCollateral,
  });
};

/** How a total of things past a line changes when one of them goes from before to after. */
const crossed = (before: bigint, after: bigint, line: bigint) => Number(after >= line) - Number(before >= line);

const atLeastZero = (value: bigint) => (value > 0n ? value : 0n);

/** Pairs a deposit with the withdrawal before it in the transaction, and counts the move. */
const pairRebalance = async (context: Context, flow: Flow): Promise<{ id: string; amount: bigint } | undefined> => {
  const id = `${flow.signature}:${flow.owner}`;
  const unpaired = await context.UnpairedWithdrawal.get(id);
  const withdrawal = unpaired && (await context.Action.get(unpaired.action_id));
  if (!withdrawal || withdrawal.reserve_id === flow.reserve) return undefined;
  const { reserve_id: from_id, amount } = withdrawal;
  context.UnpairedWithdrawal.deleteUnsafe(id);
  context.Action.set({ ...withdrawal, rebalance_id: id });
  const { slot, time, signature, reserve: to_id } = flow;
  context.Rebalance.set({ id, vault_id: flow.owner, from_id, to_id, amount, slot, time, signature });

  const date = dayStart(time);
  const routeId = `${date}:${from_id}:${to_id}`;
  const at = new Date(time * 1000);
  const [weekday, hour] = [at.getUTCDay(), at.getUTCHours()];
  const hourId = `${weekday}:${hour}`;
  const [route, activity] = await Promise.all([context.RouteDay.get(routeId), context.ActivityHour.get(hourId)]);
  context.RouteDay.set({
    id: routeId,
    date,
    from_id,
    to_id,
    rebalances: (route?.rebalances ?? 0) + 1,
    volume: (route?.volume ?? 0n) + amount,
  });
  context.ActivityHour.set({ id: hourId, weekday, hour, rebalances: (activity?.rebalances ?? 0) + 1 });
  return { id, amount };
};

const handle = async (context: Context, flow: Flow) => {
  const { kind, owner, amount, time, signature } = flow;
  const positionId = `${owner}:${flow.reserve}`;
  const [knownReserve, knownVault, joined, automated] = await Promise.all([
    context.Reserve.get(flow.reserve),
    context.Vault.get(owner),
    context.VaultOwner.get(owner),
    context.AutomatedTransaction.get(`${signature}:${owner}`),
  ]);
  let reserve = knownReserve ?? newReserve(flow.reserve);
  if (flow.rate !== undefined) reserve = sampleRate(reserve, flow.rate);
  // An Earn vault is one that joined, or that Loyal's key has acted for.
  if (!knownVault && !joined && !automated) return saveReserve(context, reserve, flow);

  const vault = knownVault ?? newVault(owner, time);
  const [protocol = newProtocol, position = { principal: 0n, collateral: 0n, openedAt: time }] = await Promise.all([
    context.Protocol.get(PROTOCOL_ID),
    context.VaultPosition.get(positionId),
  ]);
  const deposit = kind === "Deposit";
  // A withdrawal takes out interest on top of principal. Loyal's looping vaults
  // also take out collateral that calls this indexer doesn't read put in.
  const principal = deposit ? position.principal + amount : atLeastZero(position.principal - amount);
  const collateral = deposit ? position.collateral + flow.collateral : atLeastZero(position.collateral - flow.collateral);
  const interest = deposit ? 0n : withdrawnInterest(position.principal, amount, time - position.openedAt);
  const next: VaultPosition = {
    id: positionId,
    vault_id: owner,
    reserve_id: reserve.id,
    principal,
    collateral,
    openedAt: deposit && position.principal === 0n ? time : position.openedAt,
  };

  const actionId = `${signature}:${flow.path.join(".")}`;
  const rebalance = deposit ? await pairRebalance(context, flow) : undefined;
  if (!deposit) context.UnpairedWithdrawal.set({ id: `${signature}:${owner}`, action_id: actionId });
  const vaultPrincipal = vault.principal + principal - position.principal;
  const earned = vault.earned + interest;

  context.VaultPosition.set(next);
  context.Action.set({
    id: actionId,
    vault_id: owner,
    kind,
    initiator: automated ? "Automation" : "User",
    reserve_id: reserve.id,
    amount,
    rebalance_id: rebalance?.id,
    slot: flow.slot,
    time,
    signature,
  });
  context.Vault.set({
    ...vault,
    currentReserve_id: deposit ? reserve.id : vault.currentReserve_id,
    principal: vaultPrincipal,
    earned,
    rebalances: vault.rebalances + (rebalance ? 1 : 0),
    rebalanceVolume: vault.rebalanceVolume + (rebalance?.amount ?? 0n),
  });
  context.Protocol.set({
    ...protocol,
    vaults: protocol.vaults + (knownVault ? 0 : 1),
    activeVaults: protocol.activeVaults + crossed(vault.principal, vaultPrincipal, ONE_DOLLAR),
    earningVaults: protocol.earningVaults + crossed(vault.earned, earned, ONE_CENT),
    earned: protocol.earned + interest,
    rebalances: protocol.rebalances + (rebalance ? 1 : 0),
    rebalanceVolume: protocol.rebalanceVolume + (rebalance?.amount ?? 0n),
  });
  await saveReserve(
    context,
    {
      ...reserve,
      loyalPrincipal: reserve.loyalPrincipal + principal - position.principal,
      loyalCollateral: reserve.loyalCollateral + collateral - position.collateral,
    },
    flow,
  );
};

indexer.onInstruction(
  { program: "KaminoLend", instruction: "depositReserveLiquidityAndObligationCollateralV2", fields, where },
  async ({ instruction, context }) => {
    const { accounts, args, block, transaction, path } = instruction;
    const amount = args.liquidityAmount;
    // The minted collateral lands in the reserve's collateral supply.
    const collateral = atLeastZero(tokenGain(accounts.collateralSupply.activity?.token) ?? 0n);
    await handle(context, {
      kind: "Deposit",
      owner: accounts.owner.address,
      reserve: accounts.reserve.address,
      amount,
      collateral,
      rate: collateral > 0n && amount >= MIN_RATE_SAMPLE_LIQUIDITY ? Number(amount) / Number(collateral) : undefined,
      time: block.time,
      slot: block.slot,
      signature: transaction.signature,
      path,
    });
  },
);

indexer.onInstruction(
  { program: "KaminoLend", instruction: "withdrawObligationCollateralAndRedeemReserveCollateralV2", fields, where },
  async ({ instruction, context }) => {
    const { accounts, args, block, transaction, path } = instruction;
    // u64::MAX asks Kamino for the whole position; the collateral supply then
    // says how much that was.
    const collateral =
      args.collateralAmount === U64_MAX
        ? atLeastZero(-(tokenGain(accounts.collateralSupply.activity?.token) ?? 0n))
        : args.collateralAmount;
    const current = (await context.Reserve.get(accounts.reserve.address))?.exchangeRate ?? 0;
    // The redeemed money leaves the reserve's liquidity supply. When that
    // account moved for other reasons too, price the collateral at the rate.
    const paidOut = atLeastZero(-(tokenGain(accounts.liquiditySupply.activity?.token) ?? 0n));
    const sample = paidOut > 0n && collateral > 0n ? Number(paidOut) / Number(collateral) : undefined;
    const clean = sample !== undefined && (current === 0 || Math.abs(sample / current - 1) <= MAX_RATE_DRIFT);
    await handle(context, {
      kind: "Withdraw",
      owner: accounts.owner.address,
      reserve: accounts.reserve.address,
      amount: clean ? paidOut : BigInt(Math.round(Number(collateral) * (current || 1))),
      collateral,
      rate: paidOut >= MIN_RATE_SAMPLE_LIQUIDITY ? sample : undefined,
      time: block.time,
      slot: block.slot,
      signature: transaction.signature,
      path,
    });
  },
);
