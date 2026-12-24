import { createHash } from "node:crypto";
import { indexer, type Pool, type PoolDay, type SvmOnSlotContext } from "envio";
import { POOLS, dayStart } from "../shared.js";

type Context = SvmOnSlotContext;

const fields = {
  instruction: ["accounts", "path"],
  log: ["message"],
  transaction: ["signature"],
  block: ["time"],
} as const;

const where = { accounts: { vault: Object.keys(POOLS) } };

/** Where each Voltr event keeps its numbers, in bytes from its start. */
const EVENTS = {
  DepositVaultEvent: { amount: 40, valueBefore: 120, valueAfter: 128, shares: undefined },
  WithdrawVaultEvent: { amount: 40, valueBefore: 128, valueAfter: 136, shares: undefined },
  DepositStrategyEvent: { amount: 200, valueBefore: 208, valueAfter: 216, shares: 232 },
  WithdrawStrategyEvent: { amount: 200, valueBefore: 208, valueAfter: 216, shares: 232 },
} as const;

/** Reads a Voltr event out of the instruction's logs. */
const readEvent = (name: keyof typeof EVENTS, logs: readonly { readonly message: string }[]) => {
  const discriminator = createHash("sha256").update(`event:${name}`).digest().subarray(0, 8);
  for (const { message } of logs) {
    const data = Buffer.from(message.replace(/^Program data: /, ""), "base64");
    if (!data.subarray(0, 8).equals(discriminator)) continue;
    const at = EVENTS[name];
    return {
      amount: data.readBigUInt64LE(at.amount),
      valueBefore: data.readBigUInt64LE(at.valueBefore),
      valueAfter: data.readBigUInt64LE(at.valueAfter),
      shares: at.shares === undefined ? undefined : data.readBigUInt64LE(at.shares),
    };
  }
  return undefined;
};

const loadPool = async (context: Context, id: string): Promise<Pool> =>
  (await context.Pool.get(id)) ?? {
    id,
    name: POOLS[id] ?? id,
    value: 0n,
    sharePrice: 0,
    earned: 0n,
    deposits: 0,
    depositVolume: 0n,
    withdrawals: 0,
    withdrawalVolume: 0n,
    depositors: 0,
    updatedAt: 0,
  };

const savePool = async (context: Context, pool: Pool, flow: { deposited: bigint; withdrawn: bigint }) => {
  const date = dayStart(pool.updatedAt);
  const id = `${pool.id}:${date}`;
  const day: PoolDay | undefined = await context.PoolDay.get(id);
  context.Pool.set(pool);
  context.PoolDay.set({
    id,
    pool_id: pool.id,
    date,
    value: pool.value,
    sharePrice: pool.sharePrice,
    earned: pool.earned,
    depositVolume: (day?.depositVolume ?? 0n) + flow.deposited,
    withdrawalVolume: (day?.withdrawalVolume ?? 0n) + flow.withdrawn,
  });
};

for (const [instruction, kind, eventName] of [
  ["depositVault", "Deposit", "DepositVaultEvent"],
  ["withdrawVault", "Withdraw", "WithdrawVaultEvent"],
] as const) {
  indexer.onInstruction({ program: "Voltr", instruction, fields, where }, async ({ instruction, context }) => {
    const { accounts, block, transaction, path } = instruction;
    const event = readEvent(eventName, instruction.logs);
    if (!event) {
      context.log.error(`No ${eventName} in transaction ${transaction.signature}`);
      return;
    }
    const pool = await loadPool(context, accounts.vault.address);
    const address = accounts.user.address;
    const depositorId = `${pool.id}:${address}`;
    const depositor = await context.PoolDepositor.get(depositorId);
    const deposited = kind === "Deposit" ? event.amount : 0n;
    const withdrawn = kind === "Withdraw" ? event.amount : 0n;
    context.PoolDepositor.set({
      id: depositorId,
      pool_id: pool.id,
      address,
      deposited: (depositor?.deposited ?? 0n) + deposited,
      withdrawn: (depositor?.withdrawn ?? 0n) + withdrawn,
    });
    context.PoolAction.set({
      id: `${transaction.signature}:${path.join(".")}`,
      pool_id: pool.id,
      kind,
      user: address,
      amount: event.amount,
      slot: block.slot,
      time: block.time,
      signature: transaction.signature,
    });
    await savePool(
      context,
      {
        ...pool,
        value: event.valueAfter,
        deposits: pool.deposits + (kind === "Deposit" ? 1 : 0),
        depositVolume: pool.depositVolume + deposited,
        withdrawals: pool.withdrawals + (kind === "Withdraw" ? 1 : 0),
        withdrawalVolume: pool.withdrawalVolume + withdrawn,
        depositors: pool.depositors + (depositor ? 0 : 1),
        updatedAt: block.time,
      },
      { deposited, withdrawn },
    );
  });
}

for (const [instruction, eventName] of [
  ["depositStrategy", "DepositStrategyEvent"],
  ["withdrawStrategy", "WithdrawStrategyEvent"],
] as const) {
  indexer.onInstruction({ program: "Voltr", instruction, fields, where }, async ({ instruction, context }) => {
    const { accounts, block, transaction } = instruction;
    const event = readEvent(eventName, instruction.logs);
    if (!event) {
      context.log.error(`No ${eventName} in transaction ${transaction.signature}`);
      return;
    }
    const pool = await loadPool(context, accounts.vault.address);
    await savePool(
      context,
      {
        ...pool,
        value: event.valueAfter,
        sharePrice: event.shares ? Number(event.valueAfter) / Number(event.shares) : pool.sharePrice,
        earned: pool.earned + event.valueAfter - event.valueBefore,
        updatedAt: block.time,
      },
      { deposited: 0n, withdrawn: 0n },
    );
  });
}
