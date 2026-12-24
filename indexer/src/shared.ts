import { createHash } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";

/** Loyal's delegated policy signer: the key its automation signs every Earn
 * move with, inside a Squads Smart Account transaction. Hardcoded in
 * loyal-labs/loyal-yield-routing (go/workers/internal/backyard/build.go). */
export const LOYAL_DELEGATE = "62JLkPeE4oG65LRB3W3m52RVicmYq3xFHdv7TecCsPj5";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** The Kamino markets Loyal's workers know (go/workers/internal/fleet/types.go). */
export const MARKETS: Record<string, string> = {
  "7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF": "Main",
  CqAoLuqWtavaVE8deBjMKe8ZfSt9ghR6Vb8nfsyabyHA: "Figure",
  "6WEGfej9B9wjxRs6t4BYpb9iCXd8CpTpJ8fVSNzHCC5y": "Maple",
  "47tfyEG9SsdEnUm9cw5kY9BXngQGqu3LBoop9j5uTAv8": "OnRe",
  Btu8835QDYgdTnMJJBSidbfQhrZzryZbMhCpty6h6Xdk: "Auto",
  BJnbcRHqvppTyGesLzWASGKnmnF1wq9jZu6ExrjT7wvF: "Ethena",
};
/** Every USDC reserve in those markets. Filtering on the reserve alone is the
 * cheapest server-side filter: its account slot is indexed, the mint's isn't.
 * A reserve Kamino adds to a market later has to be added here. */
export const USDC_RESERVES = [
  "D6q6wuQSrifJKZYpR1M8R4YawnLDtDsMmWM1NbBmgJ59", // Main
  "AWnKJ9dsiHcoDCThxE5E93ikDTAXkApoNwrKM2tp9KFJ", // Main
  "AYL4LMc4ZCVyq3Z7XPJGWDM4H9PiWjqXAAuuHBEGVR2Z", // OnRe
  "6kmkjcVrp7RfyRBrfCoKbe6Wss3urVaaB1Lez5kSNHd1", // OnRe
  "8Lvi1DFPoAGPQ25qpRKzzRaSAnWdeVZqt9XmEapm8uLt", // OnRe
  "2MeXgm7kJnZbBsqStvyto8am8hsTAvfKMtZVSYrH7Kui", // OnRe
  "9GJ9GBRwCp4pHmWrQ43L5xpc9Vykg7jnfwcFGN8FoHYu", // Figure
  "Atj6UREVWa7WxbF2EMKNyfmYUY1U1txughe2gjhcPDCo", // Maple
  "5rvXFUUZp1JsJ3bhJUYwWC2bEzo6WEnmAXZ9vnku9dDR", // Auto
];
/** Main's USDT reserve: the one other stablecoin Loyal users hold in any
 * amount. Its amounts have six decimals too, and count as dollars. */
export const USDT_RESERVE = "H3t6qZ1JkguCNTi9uzVKqQ7dvt2cum4XiXWom6Gn5e5S";

/** Loyal's pooled vaults on Voltr (go/workers/internal/backyard/vault.go). */
export const POOLS: Record<string, string> = {
  HXtk15EA5pBg3rSKxBm8sWPExScPkTknSRp37fXNHgNA: "Earn MAX",
  GrHZD15bMiUwrVPsmBwz8GRoQeDZN6wNEQVdW8k8SxV1: "Looping",
};

export const PROTOCOL_ID = "loyal";
export const DAY = 86_400;
export const dayStart = (time: number) => time - (time % DAY);

/** Below this a deposit's collateral is too coarse for a rate sample: Kamino
 * rounds collateral down by up to one unit. 100 USDC keeps the error under
 * 1e-8, far below a day's interest. */
export const MIN_RATE_SAMPLE_LIQUIDITY = 100_000_000n;
/** The exchange rate is the median of this many samples. A transaction that
 * moves the same token account in another instruction too gives a wrong sample,
 * and the median keeps it from moving the rate. */
export const RATE_SAMPLES = 21;
/** A withdrawal whose own numbers are further than this from the rate had its
 * token account moved by something else, so it is priced at the rate instead. */
export const MAX_RATE_DRIFT = 0.0025;
/** Principal under one USDC is dust left by rounding, not a position. */
export const POSITION_DUST = 1_000_000n;
export const ONE_CENT = 10_000n;

/** Interest a withdrawal brought out: what it paid above the principal.
 *
 * Looping vaults also take out money that calls this indexer doesn't read put
 * in. Growth faster than 30% a year is that, not interest, and counts as none. */
export const withdrawnInterest = (principal: bigint, liquidity: bigint, seconds: number): bigint => {
  const gain = liquidity - principal;
  const most = BigInt(Math.round((Number(principal) * 0.3 * (seconds + 3600)) / 31_536_000)) + 10_000n;
  return principal > 0n && gain > 0n && gain <= most ? gain : 0n;
};

type TokenActivity = { readonly preAmount: bigint | undefined; readonly postAmount: bigint | undefined } | undefined;

/** How much a token account gained over the whole transaction. */
export const tokenGain = (token: TokenActivity): bigint | undefined =>
  token?.preAmount === undefined || token.postAmount === undefined
    ? undefined
    : token.postAmount - token.preAmount;

export const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** The 32 bytes of a Solana address. */
export const decodeBase58 = (address: string): Buffer => {
  const number = [...address].reduce((sum, letter) => sum * 58n + BigInt(BASE58.indexOf(letter)), 0n);
  return Buffer.from(number.toString(16).padStart(64, "0"), "hex");
};

const encodeBase58 = (bytes: Buffer): string => {
  let text = "";
  for (let number = BigInt(`0x${bytes.toString("hex")}`); number > 0n; number /= 58n) {
    text = BASE58[Number(number % 58n)] + text;
  }
  return "1".repeat(bytes.findIndex((byte) => byte !== 0)) + text;
};

const isOnCurve = (bytes: Buffer): boolean => {
  try {
    ed25519.Point.fromBytes(bytes);
    return true;
  } catch {
    return false;
  }
};

const SQUADS_PROGRAM = decodeBase58("SMRTzfY6DfH5ik3TKiyLFfXexV8uSG3d2UksSCYdunG");

/** A user's Earn vault is vault 1 of their Squads smart account, at an address
 * derived from the account's settings. */
export const earnVaultOf = (settings: string): string => {
  const seed = Buffer.from("smart_account");
  for (let bump = 255; bump >= 0; bump--) {
    const address = createHash("sha256")
      .update(Buffer.concat([seed, decodeBase58(settings), seed, Buffer.from([1, bump]), SQUADS_PROGRAM]))
      .update("ProgramDerivedAddress")
      .digest();
    // A program's address is one that no private key can have.
    if (!isOnCurve(address)) return encodeBase58(address);
  }
  throw new Error(`No Earn vault address for settings ${settings}`);
};
