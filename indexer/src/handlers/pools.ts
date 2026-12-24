import { createHash } from "node:crypto";
import { indexer, type Pool, type SvmOnSlotContext } from "envio";
import { POOLS, dayStart } from "../shared.js";

const fields = {
  instruction: ["accounts", "path"],
  log: ["message"],
  transaction: ["signature"],
  block: ["time"],
} as const;

const where = { accounts: { vault: Object.keys(POOLS) } };

/** Voltr logs an event with every call, named by its first eight bytes. */
const eventId = (name: string) => createHash("sha256").update(`event:${name}`).digest().subarray(0, 8);

const findEvent = (id: Buffer, logs: readonly { readonly message: string }[]): Buffer | undefined =>
  logs.map(({ message }) => Buffer.from(message, "base64")).find((data) => data.subarray(0, 8).equals(id));

const loadPool = async (context: SvmOnSlotContext, id: string): Promise<Pool> =>
  (await context.Pool.get(id)) ?? { id, name: POOLS[id] ?? id, value: 0n, sharePrice: 0, earned: 0n };

const savePool = (context: SvmOnSlotContext, pool: Pool, time: number) => {
  const date = dayStart(time);
  const { id: pool_id, value, sharePrice } = pool;
  context.Pool.set(pool);
  context.PoolDay.set({ id: `${pool_id}:${date}`, pool_id, date, value, sharePrice });
};

// The offsets below are where each event keeps its numbers.
for (const { instruction, kind, event, valueAfterAt } of [
  { instruction: "depositVault", kind: "Deposit", event: "DepositVaultEvent", valueAfterAt: 128 },
  { instruction: "withdrawVault", kind: "Withdraw", event: "WithdrawVaultEvent", valueAfterAt: 136 },
] as const) {
  const id = eventId(event);
  indexer.onInstruction({ program: "Voltr", instruction, fields, where }, async ({ instruction, context }) => {
    const { accounts, block, transaction, path } = instruction;
    const data = findEvent(id, instruction.logs);
    if (!data) return context.log.error(`No ${event} in transaction ${transaction.signature}`);
    const pool = await loadPool(context, accounts.vault.address);
    context.PoolAction.set({
      id: `${transaction.signature}:${path.join(".")}`,
      pool_id: pool.id,
      kind,
      amount: data.readBigUInt64LE(40),
      slot: block.slot,
      time: block.time,
      signature: transaction.signature,
    });
    savePool(context, { ...pool, value: data.readBigUInt64LE(valueAfterAt) }, block.time);
  });
}

for (const { instruction, event } of [
  { instruction: "depositStrategy", event: "DepositStrategyEvent" },
  { instruction: "withdrawStrategy", event: "WithdrawStrategyEvent" },
] as const) {
  const id = eventId(event);
  indexer.onInstruction({ program: "Voltr", instruction, fields, where }, async ({ instruction, context }) => {
    const { accounts, block, transaction } = instruction;
    const data = findEvent(id, instruction.logs);
    if (!data) return context.log.error(`No ${event} in transaction ${transaction.signature}`);
    const pool = await loadPool(context, accounts.vault.address);
    const valueBefore = data.readBigUInt64LE(208);
    const value = data.readBigUInt64LE(216);
    const shares = data.readBigUInt64LE(232);
    savePool(
      context,
      {
        ...pool,
        value,
        sharePrice: shares > 0n ? Number(value) / Number(shares) : pool.sharePrice,
        earned: pool.earned + value - valueBefore,
      },
      block.time,
    );
  });
}
