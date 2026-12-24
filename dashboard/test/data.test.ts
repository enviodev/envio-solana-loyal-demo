import assert from "node:assert/strict";
import { test } from "node:test";
import type { HistoryData } from "../src/api.ts";
import { readHistory, vaultInterest, vaultValue } from "../src/data.ts";

const DAY = 86_400;
const START = 20_000 * DAY;
const units = (dollars: number) => String(dollars * 1e6);
/** A rate that grows 10% a year, or 20% for OnRe. */
const rate = (yearly: number, day: number) => (1 + yearly) ** (day / 365);
const close = (reserve_id: string, yearly: number, day: number, held: number) => ({
  reserve_id, date: START + day * DAY, exchangeRate: rate(yearly, day), exchangeRateAt: START + day * DAY, loyalCollateral: units(held),
});
const move = (id: string, slot: number) => ({
  id, vault_id: "vault", from_id: "main", to_id: "onre", amount: units(1_000), time: START + 8 * DAY, slot, signature: id,
});

// Ten days. 1,000 units sit in Main from day 7, and move to OnRe on day 8.
// Nobody touches OnRe on day 9, so it has no row for that day.
const history: HistoryData = {
  _meta: [{ startBlock: 1, progressBlock: 99, progressBlockTime: "2026-12-24T00:00:00+00:00", sourceBlock: 100, isReady: true, eventsProcessed: 5 }],
  Protocol: [{ vaults: 1, rebalances: 1, rebalanceVolume: units(1_000) }],
  Reserve: [
    { id: "main", market: "Main", stablecoin: "USDC", exchangeRate: rate(0.1, 9), loyalPrincipal: "0", loyalCollateral: "0" },
    { id: "onre", market: "OnRe", stablecoin: "USDC", exchangeRate: 1.5, loyalPrincipal: units(1_400), loyalCollateral: units(1_000) },
  ],
  Pool: [{ id: "pool", name: "Looping", value: units(500) }],
  moves: [move("move", 50)],
  flows: [{ id: "flow", vault_id: "vault", reserve_id: "main", kind: "Deposit", amount: units(1_000), time: START, slot: 40, signature: "flow" }],
  poolFlows: [{ id: "poolFlow", pool_id: "pool", kind: "Deposit", amount: units(500), time: START, slot: 60, signature: "poolFlow" }],
  ReserveDay: [
    // More than a week before the first yield: the 0.5 must not count.
    { ...close("main", 0.1, -1, 0), exchangeRate: 0.5 },
    ...Array.from({ length: 10 }, (_, day) => [
      close("main", 0.1, day, day === 7 ? 1_000 : 0),
      ...(day === 9 ? [] : [close("onre", 0.2, day, day === 8 ? 1_000 : 0)]),
    ]).flat(),
  ],
  PoolDay: [
    // A test deposit first made a share worth 5, then the vault opened at 1.
    { pool_id: "pool", date: START, sharePrice: 5 },
    { pool_id: "pool", date: START + DAY, sharePrice: 1 },
    { pool_id: "pool", date: START + 9 * DAY, sharePrice: rate(0.1, 8) },
  ],
  RouteDay: [{ date: START + 8 * DAY, from_id: "main", to_id: "onre", rebalances: 1, volume: units(1_000) }],
  ActivityHour: [],
  biggest: [move("move", 50)],
  busiest: [{ id: "vault", rebalances: 1 }],
};
const round = (value: number) => Math.round(value * 1e4) / 1e4;

test("adds up what Loyal holds, and puts its activity newest first", () => {
  const { pulse } = readHistory(history);
  assert.deepEqual(
    { earn: pulse.earn, total: pulse.total, feed: pulse.feed.map((e) => e.id) },
    // 1,000 units at 1.5, and 500 in the pool.
    { earn: 1_500, total: 2_000, feed: ["poolFlow", "move", "flow"] },
  );
});

test("follows the money day by day, from the first day there is any", () => {
  const { days } = readHistory(history);
  assert.deepEqual(
    days.map((d) => ({ day: (d.date - START) / DAY, main: round(d.byMarket.get("Main")!), onre: round(d.byMarket.get("OnRe")!), volume: d.volume })),
    [
      { day: 7, main: round(1_000 * rate(0.1, 7)), onre: 0, volume: 0 },
      { day: 8, main: 0, onre: round(1_000 * rate(0.2, 8)), volume: 1_000 },
      // OnRe keeps its last value on a day nobody touched it.
      { day: 9, main: 0, onre: round(1_000 * rate(0.2, 8)), volume: 0 },
    ],
  );
});

test("reads yearly yields from exchange rates and share prices", () => {
  const { against, earnRate, pools, rateNow } = readHistory(history);
  assert.deepEqual(
    {
      against: against.map((d) => [(d.date - START) / DAY, round(d.loyal), round(d.main)]),
      main: round(rateNow("Main")!),
      onre: round(rateNow("OnRe")!),
      maple: rateNow("Maple"),
      earn: [round(earnRate.loyal), round(earnRate.main)],
      looping: [round(pools[0]!.rate), round(pools[0]!.mainRate)],
      grown: pools[0]!.grown.map((d) => [(d.date - START) / DAY, round(d.vault), round(d.main)]),
    },
    // Loyal's yield is that of the market its money sat in. What the pool gained counts from its real opening.
    { against: [[7, 0.1, 0.1], [8, 0.2, 0.1]], main: 0.1, onre: 0.2, maple: undefined, earn: [0.1501, 0.1], looping: [0.1, 0.1], grown: [[1, 0, 0], [9, round(rate(0.1, 8) - 1), round(rate(0.1, 8) - 1)]] },
  );
});

test("values one vault at today's rates", () => {
  const { pulse } = readHistory(history);
  const positions = [
    { reserve_id: "onre", principal: units(140), collateral: units(100) },
    // Collateral that was never paid in as principal isn't interest.
    { reserve_id: "onre", principal: "0", collateral: units(100) },
  ];
  assert.deepEqual({ value: vaultValue(pulse, positions), interest: vaultInterest(pulse, units(2), positions) }, { value: 300, interest: 12 });
});
