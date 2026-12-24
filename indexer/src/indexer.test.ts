import { createHash } from "node:crypto";
import { describe, it } from "vitest";
import { createTestIndexer } from "envio";
import { LOYAL_DELEGATE, USDC_MINT, decodeBase58 } from "./shared.js";

const SOLANA = 7565164;
const START_SLOT = 425_000_000;

const MAIN = "7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF";
const ONRE = "47tfyEG9SsdEnUm9cw5kY9BXngQGqu3LBoop9j5uTAv8";
const MAIN_USDC = "D6q6wuQSrifJKZYpR1M8R4YawnLDtDsMmWM1NbBmgJ59";
const ONRE_USDC = "AYL4LMc4ZCVyq3Z7XPJGWDM4H9PiWjqXAAuuHBEGVR2Z";
const VAULT = "GnGb9EYtVfd88cYJzmfwE19CVMCP4wXC3zeVKotmHsGr";
const STRANGER = "4cpJynkdNTcvdfLPvLPmriC1FxR86d7h6T5hjsZx4p4F";
// Token accounts the test makes up; only their balances matter.
const [MAIN_LIQUIDITY, MAIN_COLLATERAL, ONRE_LIQUIDITY, ONRE_COLLATERAL, VAULT_USDC] = [
  "HZiyrv3sJJfmrWaG2ZoZCsLyg9qubCLEyPme39QxhagW",
  "HuW9fzbbshWqKfW4rLTvcfR4eZn44GmTNfYCP5777s9r",
  "8jhD6FcM7GziT9W6m4W2fSm3bpNFfckXJVbopoDceSdQ",
  "A6Zp1b66xjQoKgKBmNuJbKxBssWKa2qeDZZibPoKZhoD",
  "6gTEzK2ZS1DV6pEgVcBTtfSLJ74RBAeGXnL2dixKRqpj",
];
const T0 = 1_797_000_000;
/** The UTC day the move in the first test falls on. */
const DAY_2 = 1_797_033_600;

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** A valid 64-byte transaction signature, distinct per n. */
const signature = (n: number) => {
  let value = 2n ** 511n + BigInt(n);
  let out = "";
  while (value > 0n) {
    out = BASE58[Number(value % 58n)] + out;
    value /= 58n;
  }
  return out;
};
const [S1, S2, S3, S4] = [1, 2, 3, 4].map(signature) as [string, string, string, string];

const accounts = (owner: string, market: string, reserve: string, liquidity: string, collateral: string) => ({
  owner: { address: owner },
  lendingMarket: { address: market },
  reserve: { address: reserve },
  liquidityMint: { address: USDC_MINT },
  liquiditySupply: { address: liquidity },
  collateralSupply: { address: collateral },
  userLiquidity: { address: VAULT_USDC },
});
const token = (address: string, preAmount: bigint, postAmount: bigint) => ({
  address,
  token: { mint: USDC_MINT, preAmount, postAmount },
});
const tx = (signature: string, activities: ReturnType<typeof token>[]) => ({
  signature,
  accountActivities: activities,
});

/** The Squads call that wraps a move made with Loyal's key. */
const signedByLoyal = (slot: number, time: number, signature: string) => ({
  program: "Squads" as const,
  instruction: "executeTransactionSyncV2" as const,
  slot,
  path: [0],
  block: { time },
  accounts: { signer: { address: LOYAL_DELEGATE }, vault: { address: VAULT } },
  transaction: { signature },
});

describe("Loyal Earn", () => {
  it("pairs an automation withdraw and deposit into a rebalance, and keeps counting the vault's own withdrawal", async (t) => {
    const indexer = createTestIndexer();
    // 1. A stranger's deposit into OnRe: a rate sample (1.0757), not Loyal's.
    // 2. Loyal's automation seeds the vault in Main with 1,000 USDC.
    // 3. It moves the vault from Main to OnRe: 1,000.05 USDC out, all of it in.
    // 4. The vault's owner withdraws 400 USDC from OnRe through the app.
    await indexer.process({
      chains: {
        [SOLANA]: {
          startBlock: START_SLOT,
          simulate: [
            {
              program: "KaminoLend",
              instruction: "depositReserveLiquidityAndObligationCollateralV2",
              slot: START_SLOT + 1,
              block: { time: T0 },
              args: { liquidityAmount: 1_075_700_000n },
              accounts: accounts(STRANGER, ONRE, ONRE_USDC, ONRE_LIQUIDITY, ONRE_COLLATERAL),
              transaction: tx(S1, [token(ONRE_COLLATERAL, 0n, 1_000_000_000n)]),
            },
            signedByLoyal(START_SLOT + 2, T0 + 60, S2),
            {
              program: "KaminoLend",
              instruction: "depositReserveLiquidityAndObligationCollateralV2",
              slot: START_SLOT + 2,
              path: [0, 1],
              block: { time: T0 + 60 },
              args: { liquidityAmount: 1_000_000_000n },
              accounts: accounts(VAULT, MAIN, MAIN_USDC, MAIN_LIQUIDITY, MAIN_COLLATERAL),
              transaction: tx(S2, [token(MAIN_COLLATERAL, 0n, 800_000_000n)]),
            },
            signedByLoyal(START_SLOT + 3, T0 + 86_400, S3),
            {
              program: "KaminoLend",
              instruction: "withdrawObligationCollateralAndRedeemReserveCollateralV2",
              slot: START_SLOT + 3,
              path: [0, 1],
              block: { time: T0 + 86_400 },
              args: { collateralAmount: 800_000_000n },
              accounts: accounts(VAULT, MAIN, MAIN_USDC, MAIN_LIQUIDITY, MAIN_COLLATERAL),
              transaction: tx(S3, [
                token(MAIN_LIQUIDITY, 5_000_000_000n, 3_999_950_000n),
                token(ONRE_COLLATERAL, 1_000_000_000n, 1_929_659_000n),
              ]),
            },
            {
              program: "KaminoLend",
              instruction: "depositReserveLiquidityAndObligationCollateralV2",
              slot: START_SLOT + 3,
              path: [0, 2],
              block: { time: T0 + 86_400 },
              args: { liquidityAmount: 1_000_050_000n },
              accounts: accounts(VAULT, ONRE, ONRE_USDC, ONRE_LIQUIDITY, ONRE_COLLATERAL),
              transaction: tx(S3, [
                token(MAIN_LIQUIDITY, 5_000_000_000n, 3_999_950_000n),
                token(ONRE_COLLATERAL, 1_000_000_000n, 1_929_659_000n),
              ]),
            },
            {
              program: "KaminoLend",
              instruction: "withdrawObligationCollateralAndRedeemReserveCollateralV2",
              slot: START_SLOT + 4,
              block: { time: T0 + 2 * 86_400 },
              args: { collateralAmount: 371_864_000n },
              accounts: accounts(VAULT, ONRE, ONRE_USDC, ONRE_LIQUIDITY, ONRE_COLLATERAL),
              transaction: tx(S4, [token(ONRE_LIQUIDITY, 2_000_000_000n, 1_600_000_000n)]),
            },
          ],
        },
      },
    });

    t.expect({
      protocol: await indexer.Protocol.get("loyal"),
      rebalances: await indexer.Rebalance.getAll(),
      initiators: (await indexer.Action.getAll()).map((action) => `${action.signature} ${action.kind} ${action.initiator}`),
      reserves: (await indexer.Reserve.getAll())
        .map(({ name, loyalPrincipal, loyalCollateral, loyalVaults }) => ({ name, loyalPrincipal, loyalCollateral, loyalVaults }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      routes: await indexer.RouteDay.getAll(),
      hours: await indexer.ActivityHour.getAll(),
    }).toEqual({
      protocol: {
        id: "loyal",
        vaults: 1,
        activeVaults: 1,
        earningVaults: 1,
        earned: 50_000n,
        rebalances: 1,
        optimizationVolume: 1_000_050_000n,
        deposits: 2,
        depositVolume: 2_000_050_000n,
        withdrawals: 2,
        // The 0.05 USDC of interest on the Main withdrawal isn't principal.
        withdrawalVolume: 1_400_000_000n,
        netPrincipal: 600_050_000n,
        firstActivityAt: T0 + 60,
        lastActivityAt: T0 + 2 * 86_400,
        lastSlot: START_SLOT + 4,
      },
      rebalances: [
        {
          id: `${S3}:${VAULT}`,
          vault_id: VAULT,
          from_id: MAIN_USDC,
          to_id: ONRE_USDC,
          amount: 1_000_050_000n,
          deposited: 1_000_050_000n,
          slot: START_SLOT + 3,
          time: T0 + 86_400,
          signature: S3,
        },
      ],
      initiators: [
        `${S2} Deposit Automation`,
        `${S3} Withdraw Automation`,
        `${S3} Deposit Automation`,
        `${S4} Withdraw User`,
      ],
      reserves: [
        { name: "Main USDC", loyalPrincipal: 0n, loyalCollateral: 0n, loyalVaults: 0 },
        { name: "OnRe USDC", loyalPrincipal: 600_050_000n, loyalCollateral: 557_795_000n, loyalVaults: 1 },
      ],
      routes: [
        {
          id: `${DAY_2}:${MAIN_USDC}:${ONRE_USDC}`,
          date: DAY_2,
          from_id: MAIN_USDC,
          to_id: ONRE_USDC,
          rebalances: 1,
          volume: 1_000_050_000n,
        },
      ],
      hours: [{ id: "6:14", weekday: 6, hour: 14, rebalances: 1 }],
    });
  });

  it("knows a vault from the moment its owner joins, and counts what they put in before the automation's first move", async (t) => {
    const indexer = createTestIndexer();
    // Real addresses: this wallet's smart account and the Earn vault it derives.
    const wallet = "9Ajj7FVtzDHkGJrKbGuEKC6QQTypgaeUXKNASAfvm2PB";
    const vault = "726hxETqszcBLNsJmWPM4mqTSP9k493bTaYRQdmm6NHe";
    const join = (n: number, settings: string, key: string) => ({
      program: "Squads" as const,
      instruction: "executeSettingsTransactionSync" as const,
      slot: START_SLOT + n,
      block: { time: T0 + n },
      data: Buffer.concat([Buffer.from("8ad140a34f43e94c0101", "hex"), decodeBase58(key)]),
      accounts: { settings: { address: settings }, signer: { address: wallet } },
      transaction: { signature: signature(30 + n) },
    });
    await indexer.process({
      chains: {
        [SOLANA]: {
          startBlock: START_SLOT,
          simulate: [
            join(1, "8dPs4ToPtZwunSdCMhRMp64mqbfK28LEL5a144y5bwCX", LOYAL_DELEGATE),
            // Someone else's smart account, with a policy for another key.
            join(2, "4PQiGQn4AkkxPP4agjkbqwSDtnmB3wsHUcWmoGKEXDZJ", STRANGER),
            {
              program: "KaminoLend",
              instruction: "depositReserveLiquidityAndObligationCollateralV2",
              slot: START_SLOT + 3,
              block: { time: T0 + 3 },
              args: { liquidityAmount: 250_000_000n },
              accounts: accounts(vault, MAIN, MAIN_USDC, MAIN_LIQUIDITY, MAIN_COLLATERAL),
              transaction: tx(signature(33), [token(MAIN_COLLATERAL, 0n, 200_000_000n)]),
            },
          ],
        },
      },
    });
    t.expect({ owners: await indexer.VaultOwner.getAll(), positions: await indexer.VaultPosition.getAll() }).toEqual({
      owners: [{ id: vault, walletHash: createHash("sha256").update(wallet).digest("hex"), joinedAt: T0 + 1 }],
      positions: [
        {
          id: `${vault}:${MAIN_USDC}`,
          vault_id: vault,
          reserve_id: MAIN_USDC,
          principal: 250_000_000n,
          collateral: 200_000_000n,
          openedAt: T0 + 3,
          deposited: 250_000_000n,
          withdrawn: 0n,
          updatedAt: T0 + 3,
        },
      ],
    });
  });

  it("ignores a rate sample from a transaction that moved the reserve's account for another reason", async (t) => {
    const indexer = createTestIndexer();
    // Main pays 1.25 USDC per collateral unit. In the third deposit's
    // transaction the collateral supply gained 2% less than the deposit minted.
    const minted = [800_000_000n, 800_000_000n, 784_000_000n, 800_000_000n];
    await indexer.process({
      chains: {
        [SOLANA]: {
          startBlock: START_SLOT,
          simulate: minted.map((collateral, i) => ({
            program: "KaminoLend" as const,
            instruction: "depositReserveLiquidityAndObligationCollateralV2" as const,
            slot: START_SLOT + 1 + i,
            block: { time: T0 + i },
            args: { liquidityAmount: 1_000_000_000n },
            accounts: accounts(STRANGER, MAIN, MAIN_USDC, MAIN_LIQUIDITY, MAIN_COLLATERAL),
            transaction: tx(signature(10 + i), [token(MAIN_COLLATERAL, 0n, collateral)]),
          })),
        },
      },
    });
    t.expect((await indexer.Reserve.getOrThrow(MAIN_USDC)).exchangeRate).toBe(1.25);
  });

  it("follows a pooled vault's value, share price and earnings", async (t) => {
    const indexer = createTestIndexer();
    const EARN_MAX = "HXtk15EA5pBg3rSKxBm8sWPExScPkTknSRp37fXNHgNA";
    /** A Voltr event as the program logs it: its name's hash, then numbers at fixed places. */
    const log = (name: string, size: number, numbers: Record<number, bigint>) => {
      const data = Buffer.alloc(size);
      createHash("sha256").update(`event:${name}`).digest().copy(data, 0, 0, 8);
      for (const [at, value] of Object.entries(numbers)) data.writeBigUInt64LE(value, Number(at));
      return { kind: "data", message: data.toString("base64") };
    };
    const call = <I extends string>(instruction: I, n: number, event: ReturnType<typeof log>) => ({
      program: "Voltr" as const,
      instruction,
      slot: START_SLOT + n,
      block: { time: T0 + n },
      accounts: { user: { address: STRANGER }, vault: { address: EARN_MAX } },
      logs: [event],
      transaction: { signature: signature(20 + n) },
    });
    await indexer.process({
      chains: {
        [SOLANA]: {
          startBlock: START_SLOT,
          simulate: [
            call("depositVault", 1, log("DepositVaultEvent", 224, { 40: 1_000_000_000n, 128: 1_000_000_000n })),
            call("depositStrategy", 2, log("DepositStrategyEvent", 312, { 208: 1_000_000_000n, 216: 1_010_000_000n, 232: 1_000_000_000n })),
            call("withdrawVault", 3, log("WithdrawVaultEvent", 232, { 40: 10_000_000n, 128: 1_010_000_000n, 136: 1_000_000_000n })),
          ],
        },
      },
    });
    t.expect(await indexer.Pool.getAll()).toEqual([
      {
        id: EARN_MAX,
        name: "Earn MAX",
        value: 1_000_000_000n,
        sharePrice: 1.01,
        earned: 10_000_000n,
        deposits: 1,
        depositVolume: 1_000_000_000n,
        withdrawals: 1,
        withdrawalVolume: 10_000_000n,
        depositors: 1,
        updatedAt: T0 + 3,
      },
    ]);
  });
});
