import {
  indexer,
  type Action,
  type DailyStats,
  type Protocol,
  type Reserve,
  type ReserveDay,
  type SvmOnSlotContext,
  type Vault,
} from "envio";
import {
  MARKETS,
  MAX_RATE_DRIFT,
  MIN_RATE_SAMPLE_LIQUIDITY,
  POSITION_DUST,
  ONE_CENT,
  PROTOCOL_ID,
  RATE_SAMPLES,
  USDC_RESERVES,
  USDT_RESERVE,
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

const where = { accounts: { reserve: [...USDC_RESERVES, USDT_RESERVE] } };

const loadReserve = async (context: Context, address: string, market: string): Promise<Reserve> => {
  const existing = await context.Reserve.get(address);
  if (existing) return existing;
  const marketName = MARKETS[market] ?? market.slice(0, 4);
  context.Market.set({ id: market, name: marketName });
  return {
    id: address,
    market_id: market,
    name: `${marketName} ${address === USDT_RESERVE ? "USDT" : "USDC"}`,
    exchangeRate: 0,
    exchangeRateAt: 0,
    recentRates: [],
    loyalPrincipal: 0n,
    loyalCollateral: 0n,
    loyalVaults: 0,
  };
};

const loadProtocol = async (context: Context, time: number): Promise<Protocol> =>
  (await context.Protocol.get(PROTOCOL_ID)) ?? {
    id: PROTOCOL_ID,
    vaults: 0,
    activeVaults: 0,
    earningVaults: 0,
    earned: 0n,
    rebalances: 0,
    optimizationVolume: 0n,
    deposits: 0,
    depositVolume: 0n,
    withdrawals: 0,
    withdrawalVolume: 0n,
    netPrincipal: 0n,
    firstActivityAt: time,
    lastActivityAt: time,
    lastSlot: 0,
  };

const loadDay = async (context: Context, time: number, protocol: Protocol): Promise<DailyStats> => {
  const date = dayStart(time);
  return (
    (await context.DailyStats.get(String(date))) ?? {
      id: String(date),
      date,
      rebalances: 0,
      optimizationVolume: 0n,
      depositVolume: 0n,
      withdrawalVolume: 0n,
      newVaults: 0,
      vaults: protocol.vaults,
      netPrincipal: protocol.netPrincipal,
      cumulativeOptimizationVolume: protocol.optimizationVolume,
    }
  );
};

/** Records a reserve-wide flow and, when the amounts allow, a rate sample. */
const recordReserveFlow = async (
  context: Context,
  reserve: Reserve,
  time: number,
  /** Loyal principal this call moved: the deposit, or what the withdrawal took out of principal. */
  flow: { kind: Action["kind"]; liquidity: bigint; rate: number | undefined; loyalMoved: bigint },
): Promise<Reserve> => {
  const date = dayStart(time);
  const id = `${reserve.id}:${date}`;
  let next = reserve;
  if (flow.rate !== undefined) {
    const recentRates = [...reserve.recentRates, flow.rate].slice(-RATE_SAMPLES);
    next = { ...reserve, recentRates, exchangeRate: median(recentRates), exchangeRateAt: time };
  }
  const rate = next.exchangeRate;
  const day: ReserveDay = (await context.ReserveDay.get(id)) ?? {
    id,
    reserve_id: reserve.id,
    date,
    openRate: rate,
    openAt: time,
    closeRate: rate,
    closeAt: time,
    deposits: 0,
    depositVolume: 0n,
    withdrawals: 0,
    withdrawalVolume: 0n,
    loyalDepositVolume: 0n,
    loyalWithdrawalVolume: 0n,
  };
  const deposit = flow.kind === "Deposit";
  context.ReserveDay.set({
    ...day,
    // A day opened before the reserve's first sample takes its first one.
    openRate: day.openRate || rate,
    openAt: day.openRate ? day.openAt : time,
    closeRate: rate,
    closeAt: flow.rate !== undefined ? time : day.closeAt,
    deposits: day.deposits + (deposit ? 1 : 0),
    depositVolume: day.depositVolume + (deposit ? flow.liquidity : 0n),
    withdrawals: day.withdrawals + (deposit ? 0 : 1),
    withdrawalVolume: day.withdrawalVolume + (deposit ? 0n : flow.liquidity),
    loyalDepositVolume: day.loyalDepositVolume + (deposit ? flow.loyalMoved : 0n),
    loyalWithdrawalVolume: day.loyalWithdrawalVolume + (deposit ? 0n : flow.loyalMoved),
  });
  return next;
};

/** Earn vault of this instruction, if it is one: Loyal's automation is moving
 * it, or its owner is, having joined or been seen before. */
const resolveVault = async (
  context: Context,
  ix: { owner: string; signature: string },
): Promise<{ vault: Vault | undefined; initiator: Action["initiator"] } | undefined> => {
  const [vault, owner, automated] = await Promise.all([
    context.Vault.get(ix.owner),
    context.VaultOwner.get(ix.owner),
    context.AutomatedTransaction.get(`${ix.signature}:${ix.owner}`),
  ]);
  if (automated) return { vault, initiator: "Automation" };
  if (vault || owner) return { vault, initiator: "User" };
  return undefined;
};

/** Moves a vault's principal in one reserve, keeping every total that sums it. */
const movePrincipal = async (
  context: Context,
  args: {
    vault: Vault;
    reserve: Reserve;
    protocol: Protocol;
    day: DailyStats;
    kind: Action["kind"];
    liquidity: bigint;
    collateral: bigint;
    time: number;
  },
) => {
  const { vault, reserve, protocol, day, kind, liquidity, time } = args;
  const id = `${vault.id}:${reserve.id}`;
  const position = (await context.VaultPosition.get(id)) ?? {
    id,
    vault_id: vault.id,
    reserve_id: reserve.id,
    principal: 0n,
    collateral: 0n,
    openedAt: time,
    deposited: 0n,
    withdrawn: 0n,
    updatedAt: time,
  };
  const deposit = kind === "Deposit";
  // Withdrawals carry interest, so principal floors at zero.
  const raw = position.principal + (deposit ? liquidity : -liquidity);
  const principal = raw < 0n ? 0n : raw;
  const delta = principal - position.principal;
  const collateralAfter = position.collateral + (deposit ? args.collateral : -args.collateral);
  const collateral = collateralAfter < 0n ? 0n : collateralAfter;
  const interest = deposit ? 0n : withdrawnInterest(position.principal, liquidity, time - position.openedAt);
  const earned = vault.earned + interest;
  const netPrincipal = vault.netPrincipal + delta;
  const crossed = (before: bigint, after: bigint, line: bigint) => Number(after >= line) - Number(before >= line);
  context.VaultPosition.set({
    ...position,
    principal,
    collateral,
    openedAt: deposit && position.principal === 0n ? time : position.openedAt,
    deposited: position.deposited + (deposit ? liquidity : 0n),
    withdrawn: position.withdrawn + (deposit ? 0n : liquidity),
    updatedAt: time,
  });
  return {
    vault: {
      ...vault,
      netPrincipal,
      earned,
      lastActivityAt: time,
      deposits: vault.deposits + (deposit ? 1 : 0),
      withdrawals: vault.withdrawals + (deposit ? 0 : 1),
      currentReserve_id: deposit ? reserve.id : vault.currentReserve_id,
    },
    reserve: {
      ...reserve,
      loyalPrincipal: reserve.loyalPrincipal + delta,
      loyalCollateral: reserve.loyalCollateral + collateral - position.collateral,
      loyalVaults: reserve.loyalVaults + crossed(position.principal, principal, POSITION_DUST),
    },
    protocol: {
      ...protocol,
      netPrincipal: protocol.netPrincipal + delta,
      activeVaults: protocol.activeVaults + crossed(vault.netPrincipal, netPrincipal, POSITION_DUST),
      earned: protocol.earned + interest,
      earningVaults: protocol.earningVaults + crossed(vault.earned, earned, ONE_CENT),
      deposits: protocol.deposits + (deposit ? 1 : 0),
      depositVolume: protocol.depositVolume + (deposit ? liquidity : 0n),
      withdrawals: protocol.withdrawals + (deposit ? 0 : 1),
      withdrawalVolume: protocol.withdrawalVolume + (deposit ? 0n : -delta),
      lastActivityAt: time,
    },
    day: {
      ...day,
      depositVolume: day.depositVolume + (deposit ? liquidity : 0n),
      withdrawalVolume: day.withdrawalVolume + (deposit ? 0n : -delta),
    },
    moved: deposit ? delta : -delta,
  };
};

/** Counts a move in its day's route and its hour of the week. */
const recordRoute = async (context: Context, from: string, to: string, amount: bigint, time: number) => {
  const date = dayStart(time);
  const routeId = `${date}:${from}:${to}`;
  const at = new Date(time * 1000);
  const [weekday, hour] = [at.getUTCDay(), at.getUTCHours()];
  const hourId = `${weekday}:${hour}`;
  const [route, activity] = await Promise.all([context.RouteDay.get(routeId), context.ActivityHour.get(hourId)]);
  context.RouteDay.set({
    id: routeId,
    date,
    from_id: from,
    to_id: to,
    rebalances: (route?.rebalances ?? 0) + 1,
    volume: (route?.volume ?? 0n) + amount,
  });
  context.ActivityHour.set({ id: hourId, weekday, hour, rebalances: (activity?.rebalances ?? 0) + 1 });
};

const newVault = (id: string, time: number): Vault => ({
  id,
  firstSeenAt: time,
  lastActivityAt: time,
  currentReserve_id: undefined,
  netPrincipal: 0n,
  earned: 0n,
  rebalances: 0,
  rebalanceVolume: 0n,
  deposits: 0,
  withdrawals: 0,
});

const handle = async (
  context: Context,
  ix: {
    kind: Action["kind"];
    owner: string;
    market: string;
    reserveAddress: string;
    liquidity: bigint;
    collateral: bigint;
    rate: number | undefined;
    time: number;
    slot: number;
    signature: string;
    path: readonly number[];
  },
) => {
  const { kind, owner, time, signature } = ix;
  const loyal = await resolveVault(context, ix);
  let reserve = await loadReserve(context, ix.reserveAddress, ix.market);
  const flow = { kind, liquidity: ix.liquidity, rate: ix.rate };
  if (!loyal) {
    context.Reserve.set(await recordReserveFlow(context, reserve, time, { ...flow, loyalMoved: 0n }));
    return;
  }

  let protocol = await loadProtocol(context, time);
  let day = await loadDay(context, time, protocol);
  let vault = loyal.vault;
  if (!vault) {
    vault = newVault(owner, time);
    protocol = { ...protocol, vaults: protocol.vaults + 1 };
    day = { ...day, newVaults: day.newVaults + 1 };
  }
  let moved: bigint;
  ({ vault, reserve, protocol, day, moved } = await movePrincipal(context, {
    vault,
    reserve,
    protocol,
    day,
    kind,
    liquidity: ix.liquidity,
    collateral: ix.collateral,
    time,
  }));
  reserve = await recordReserveFlow(context, reserve, time, { ...flow, loyalMoved: moved });

  const actionId = `${signature}:${ix.path.join(".")}`;
  const txId = `${signature}:${owner}`;
  let rebalanceId: string | undefined;
  if (kind === "Withdraw") {
    context.VaultTransaction.set({
      id: txId,
      withdrawAction_id: actionId,
      withdrawReserve_id: reserve.id,
      withdrawAmount: ix.liquidity,
      rebalance_id: undefined,
    });
  } else {
    const pending = await context.VaultTransaction.get(txId);
    if (pending && pending.withdrawReserve_id !== reserve.id) {
      rebalanceId = txId;
      const existing = await context.Rebalance.get(txId);
      if (existing) {
        // A second deposit leg: the same withdrawal split over two reserves.
        context.Rebalance.set({ ...existing, deposited: existing.deposited + ix.liquidity });
      } else {
        context.Rebalance.set({
          id: txId,
          vault_id: owner,
          from_id: pending.withdrawReserve_id,
          to_id: reserve.id,
          amount: pending.withdrawAmount,
          deposited: ix.liquidity,
          slot: ix.slot,
          time,
          signature,
        });
        const withdrawAction = await context.Action.get(pending.withdrawAction_id);
        if (withdrawAction) context.Action.set({ ...withdrawAction, rebalance_id: txId });
        context.VaultTransaction.set({ ...pending, rebalance_id: txId });
        await recordRoute(context, pending.withdrawReserve_id, reserve.id, pending.withdrawAmount, time);
        vault = {
          ...vault,
          rebalances: vault.rebalances + 1,
          rebalanceVolume: vault.rebalanceVolume + pending.withdrawAmount,
        };
        protocol = {
          ...protocol,
          rebalances: protocol.rebalances + 1,
          optimizationVolume: protocol.optimizationVolume + pending.withdrawAmount,
        };
        day = {
          ...day,
          rebalances: day.rebalances + 1,
          optimizationVolume: day.optimizationVolume + pending.withdrawAmount,
        };
      }
    }
  }

  context.Action.set({
    id: actionId,
    vault_id: owner,
    kind,
    initiator: loyal.initiator,
    reserve_id: reserve.id,
    liquidity: ix.liquidity,
    collateral: ix.collateral,
    rebalance_id: rebalanceId,
    slot: ix.slot,
    time,
    signature,
  });
  protocol = { ...protocol, lastSlot: ix.slot };
  context.Vault.set(vault);
  context.Reserve.set(reserve);
  context.Protocol.set(protocol);
  context.DailyStats.set({
    ...day,
    vaults: protocol.vaults,
    netPrincipal: protocol.netPrincipal,
    cumulativeOptimizationVolume: protocol.optimizationVolume,
  });
};

indexer.onInstruction(
  { program: "KaminoLend", instruction: "depositReserveLiquidityAndObligationCollateralV2", fields, where },
  async ({ instruction, context }) => {
    const { accounts, args, block, transaction } = instruction;
    const liquidity = args.liquidityAmount;
    // The minted collateral lands in the reserve's collateral supply.
    const collateral = tokenGain(accounts.collateralSupply.activity?.token) ?? 0n;
    const rate =
      collateral > 0n && liquidity >= MIN_RATE_SAMPLE_LIQUIDITY ? Number(liquidity) / Number(collateral) : undefined;
    await handle(context, {
      kind: "Deposit",
      owner: accounts.owner.address,
      market: accounts.lendingMarket.address,
      reserveAddress: accounts.reserve.address,
      liquidity,
      collateral: collateral > 0n ? collateral : 0n,
      rate,
      time: block.time,
      slot: block.slot,
      signature: transaction.signature,
      path: instruction.path,
    });
  },
);

indexer.onInstruction(
  { program: "KaminoLend", instruction: "withdrawObligationCollateralAndRedeemReserveCollateralV2", fields, where },
  async ({ instruction, context }) => {
    const { accounts, args, block, transaction } = instruction;
    // u64::MAX asks Kamino for the whole position; the collateral supply then
    // says how much that was.
    const collateral =
      args.collateralAmount === U64_MAX
        ? -(tokenGain(accounts.collateralSupply.activity?.token) ?? 0n)
        : args.collateralAmount;
    const current = (await context.Reserve.get(accounts.reserve.address))?.exchangeRate ?? 0;
    // The redeemed liquidity leaves the reserve's liquidity supply. When that
    // account moved for other reasons too, price the collateral at the rate.
    const paidOut = -(tokenGain(accounts.liquiditySupply.activity?.token) ?? 0n);
    const sample = paidOut > 0n && collateral > 0n ? Number(paidOut) / Number(collateral) : undefined;
    const clean = sample !== undefined && (current === 0 || Math.abs(sample / current - 1) <= MAX_RATE_DRIFT);
    const liquidity = clean ? paidOut : BigInt(Math.round(Number(collateral) * (current || 1)));
    await handle(context, {
      kind: "Withdraw",
      owner: accounts.owner.address,
      market: accounts.lendingMarket.address,
      reserveAddress: accounts.reserve.address,
      liquidity,
      collateral,
      rate: paidOut >= MIN_RATE_SAMPLE_LIQUIDITY ? sample : undefined,
      time: block.time,
      slot: block.slot,
      signature: transaction.signature,
      path: instruction.path,
    });
  },
);
