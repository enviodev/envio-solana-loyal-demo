import { createHash } from "node:crypto";
import { describe, it } from "vitest";
import { createTestIndexer } from "envio";
import { LOYAL_DELEGATE, decodeBase58 } from "./shared.js";

const SOLANA = 7565164;
const START_SLOT = 425_000_000;

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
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
        .map(({ market, loyalPrincipal, loyalCollateral }) => ({ market, loyalPrincipal, loyalCollateral }))
        .sort((a, b) => a.market.localeCompare(b.market)),
      closes: (await indexer.ReserveDay.getAll()).map(({ id, loyalCollateral }) => ({ id, loyalCollateral })),
      vaults: await indexer.Vault.getAll(),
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
        rebalanceVolume: 1_000_050_000n,
      },
      rebalances: [
        {
          id: `${S3}:${VAULT}`,
          vault_id: VAULT,
          from_id: MAIN_USDC,
          to_id: ONRE_USDC,
          amount: 1_000_050_000n,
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
        { market: "Main", loyalPrincipal: 0n, loyalCollateral: 0n },
        { market: "OnRe", loyalPrincipal: 600_050_000n, loyalCollateral: 557_795_000n },
      ],
      closes: [
        { id: `${ONRE_USDC}:${DAY_2 - 86_400}`, loyalCollateral: 0n },
        { id: `${MAIN_USDC}:${DAY_2 - 86_400}`, loyalCollateral: 800_000_000n },
        { id: `${MAIN_USDC}:${DAY_2}`, loyalCollateral: 0n },
        { id: `${ONRE_USDC}:${DAY_2}`, loyalCollateral: 929_659_000n },
        { id: `${ONRE_USDC}:${DAY_2 + 86_400}`, loyalCollateral: 557_795_000n },
      ],
      vaults: [
        {
          id: VAULT,
          firstSeenAt: T0 + 60,
          currentReserve_id: ONRE_USDC,
          principal: 600_050_000n,
          earned: 50_000n,
          rebalances: 1,
          rebalanceVolume: 1_000_050_000n,
        },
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
      owners: [{ id: vault, walletHash: createHash("sha256").update(wallet).digest("hex") }],
      positions: [
        {
          id: `${vault}:${MAIN_USDC}`,
          vault_id: vault,
          reserve_id: MAIN_USDC,
          principal: 250_000_000n,
          collateral: 200_000_000n,
          openedAt: T0 + 3,
        },
      ],
    });
  });

  it("counts one move per withdrawal, and only between two reserves", async (t) => {
    const indexer = createTestIndexer();
    const time = T0 + 60;
    const move = {
      program: "KaminoLend" as const,
      slot: START_SLOT + 2,
      block: { time },
      transaction: tx(signature(51), [token(MAIN_LIQUIDITY, 50_000_000n, 0n), token(MAIN_COLLATERAL, 0n, 8_000_000n)]),
    };
    const deposit = (step: number, reserve: ReturnType<typeof accounts>, liquidityAmount: bigint) => ({
      ...move,
      instruction: "depositReserveLiquidityAndObligationCollateralV2" as const,
      path: [step],
      args: { liquidityAmount },
      accounts: reserve,
    });
    const main = accounts(VAULT, MAIN, MAIN_USDC, MAIN_LIQUIDITY, MAIN_COLLATERAL);
    const onre = accounts(VAULT, ONRE, ONRE_USDC, ONRE_LIQUIDITY, ONRE_COLLATERAL);
    await indexer.process({
      chains: {
        [SOLANA]: {
          startBlock: START_SLOT,
          simulate: [
            { ...deposit(1, main, 100_000_000n), slot: START_SLOT + 1, block: { time: T0 }, transaction: tx(signature(50), [token(MAIN_COLLATERAL, 0n, 80_000_000n)]) },
            signedByLoyal(START_SLOT + 2, time, signature(51)),
            {
              ...move,
              instruction: "withdrawObligationCollateralAndRedeemReserveCollateralV2",
              path: [0, 1],
              args: { collateralAmount: 40_000_000n },
              accounts: main,
            },
            // 10 back into the same reserve, then 25 and 15 into the other one.
            deposit(2, main, 10_000_000n),
            deposit(3, onre, 25_000_000n),
            deposit(4, onre, 15_000_000n),
          ],
        },
      },
    });
    const id = `${signature(51)}:${VAULT}`;
    t.expect({
      moves: (await indexer.Rebalance.getAll()).map(({ id, from_id, to_id, amount }) => ({ id, from_id, to_id, amount })),
      counted: (await indexer.Vault.getAll()).map(({ rebalances, rebalanceVolume }) => ({ rebalances, rebalanceVolume })),
      halves: (await indexer.Action.getAll()).map(({ kind, amount, rebalance_id }) => [kind, amount, rebalance_id]),
      // Moves this small don't sample the rate, so its time stays the first deposit's.
      sampledAt: (await indexer.ReserveDay.getOrThrow(`${MAIN_USDC}:${DAY_2 - 86_400}`)).exchangeRateAt,
    }).toEqual({
      moves: [{ id, from_id: MAIN_USDC, to_id: ONRE_USDC, amount: 50_000_000n }],
      counted: [{ rebalances: 1, rebalanceVolume: 50_000_000n }],
      halves: [
        ["Withdraw", 50_000_000n, id],
        ["Deposit", 10_000_000n, undefined],
        ["Deposit", 25_000_000n, id],
        ["Deposit", 15_000_000n, undefined],
      ],
      sampledAt: T0,
    });
  });

  it("prices a withdrawal when the reserve's accounts don't say it plainly, and tells interest from other money", async (t) => {
    const indexer = createTestIndexer();
    const U64_MAX = 2n ** 64n - 1n;
    const WEEK = 7 * 86_400;
    const deposit = (n: number, time: number, liquidity: bigint, collateral: bigint) => ({
      program: "KaminoLend" as const,
      instruction: "depositReserveLiquidityAndObligationCollateralV2" as const,
      slot: START_SLOT + n,
      path: [1],
      block: { time },
      args: { liquidityAmount: liquidity },
      accounts: accounts(VAULT, MAIN, MAIN_USDC, MAIN_LIQUIDITY, MAIN_COLLATERAL),
      transaction: tx(signature(40 + n), [token(MAIN_COLLATERAL, 0n, collateral)]),
    });
    const withdraw = (n: number, time: number, collateral: bigint, activities: ReturnType<typeof token>[]) => ({
      program: "KaminoLend" as const,
      instruction: "withdrawObligationCollateralAndRedeemReserveCollateralV2" as const,
      slot: START_SLOT + n,
      block: { time },
      args: { collateralAmount: collateral },
      accounts: accounts(VAULT, MAIN, MAIN_USDC, MAIN_LIQUIDITY, MAIN_COLLATERAL),
      transaction: tx(signature(40 + n), activities),
    });
    await indexer.process({
      chains: {
        [SOLANA]: {
          startBlock: START_SLOT,
          simulate: [
            signedByLoyal(START_SLOT + 1, T0, signature(41)),
            deposit(1, T0, 1_000_000_000n, 800_000_000n),
            // "Everything", a week later: the collateral account says how much. 2 USDC of interest.
            withdraw(2, T0 + WEEK, U64_MAX, [
              token(MAIN_COLLATERAL, 800_000_000n, 0n),
              token(MAIN_LIQUIDITY, 1_002_000_000n, 0n),
            ]),
            deposit(3, T0 + WEEK, 1_000_000_000n, 800_000_000n),
            // Someone's deposit in the same transaction hid 40% of the payout: priced at 1.25 instead.
            withdraw(4, T0 + WEEK + 60, 400_000_000n, [token(MAIN_LIQUIDITY, 1_000_000_000n, 700_000_000n)]),
            // Three times what went in, a minute later, is not interest.
            withdraw(5, T0 + WEEK + 120, 1_200_000_000n, [token(MAIN_LIQUIDITY, 1_500_000_000n, 0n)]),
          ],
        },
      },
    });
    t.expect({
      withdrawals: (await indexer.Action.getAll()).filter((action) => action.kind === "Withdraw").map((action) => action.amount),
      positions: (await indexer.VaultPosition.getAll()).map(({ principal, collateral, openedAt }) => ({ principal, collateral, openedAt })),
      protocol: await indexer.Protocol.get("loyal"),
    }).toEqual({
      withdrawals: [1_002_000_000n, 500_000_000n, 1_500_000_000n],
      positions: [{ principal: 0n, collateral: 0n, openedAt: T0 + WEEK }],
      protocol: {
        id: "loyal",
        vaults: 1,
        activeVaults: 0,
        earningVaults: 1,
        earned: 2_000_000n,
        rebalances: 0,
        rebalanceVolume: 0n,
      },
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
    t.expect({
      pools: await indexer.Pool.getAll(),
      actions: (await indexer.PoolAction.getAll()).map(({ kind, amount }) => ({ kind, amount })),
    }).toEqual({
      pools: [{ id: EARN_MAX, name: "Earn MAX", value: 1_000_000_000n, sharePrice: 1.01, earned: 10_000_000n }],
      actions: [
        { kind: "Deposit", amount: 1_000_000_000n },
        { kind: "Withdraw", amount: 10_000_000n },
      ],
    });
  });
});
