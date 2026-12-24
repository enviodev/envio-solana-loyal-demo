import { createHash } from "node:crypto";
import { indexer } from "envio";
import { LOYAL_DELEGATE, decodeBase58, earnVaultOf } from "../shared.js";

const LOYAL_KEY = decodeBase58(LOYAL_DELEGATE);

/** Loyal's key acts for a vault: the Kamino calls that follow in this transaction are the automation's. */
indexer.onInstruction(
  {
    program: "Squads",
    instruction: "executeTransactionSyncV2",
    fields: { instruction: ["accounts"], transaction: ["signature"] },
    where: { accounts: { signer: LOYAL_DELEGATE } },
  },
  async ({ instruction, context }) => {
    context.AutomatedTransaction.set({
      id: `${instruction.transaction.signature}:${instruction.accounts.vault.address}`,
    });
  },
);

/** A user joins Earn: their wallet creates a policy that names Loyal's key. */
indexer.onInstruction(
  {
    program: "Squads",
    instruction: "executeSettingsTransactionSync",
    fields: { instruction: ["accounts", "data"], block: ["time"] },
  },
  async ({ instruction, context }) => {
    if (!Buffer.from(instruction.data).includes(LOYAL_KEY)) return;
    const { settings, signer } = instruction.accounts;
    const id = earnVaultOf(settings.address);
    const owner = await context.VaultOwner.get(id);
    context.VaultOwner.set({
      id,
      walletHash: createHash("sha256").update(signer.address).digest("hex"),
      joinedAt: owner?.joinedAt ?? instruction.block.time,
    });
  },
);
