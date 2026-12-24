import type { HistoryData, PulseData } from "./api.ts";
import { DAY } from "./format.ts";

const dollars = (units: string) => Number(units) / 1e6;

export type FeedEvent = { id: string; time: number; slot: number; amount: number; signature: string } & (
  | { kind: "Move"; vault: string; from: string; to: string }
  | { kind: "Deposit" | "Withdraw"; vault?: string; place: string }
);
export type Point = { x: number; y: number };

/** How far the indexer has read. */
export function readChain(data: PulseData) {
  const meta = data._meta[0]!;
  return {
    startBlock: meta.startBlock,
    block: meta.progressBlock,
    blockTime: meta.progressBlockTime ? Date.parse(meta.progressBlockTime) / 1000 : undefined,
    sourceBlock: meta.sourceBlock,
    ready: meta.isReady,
    calls: meta.eventsProcessed,
  };
}
export type Chain = ReturnType<typeof readChain>;

const addTo = <K>(totals: Map<K, number>, key: K, amount: number) => totals.set(key, (totals.get(key) ?? 0) + amount);
const sumOf = (values: Iterable<number>) => [...values].reduce((sum, v) => sum + v, 0);

/** What changes as blocks land. */
export function readPulse(data: PulseData) {
  const totals = data.Protocol[0]!;
  const reserves = new Map(
    data.Reserve.map((r) => [r.id, { ...r, principal: dollars(r.loyalPrincipal), value: dollars(r.loyalCollateral) * r.exchangeRate }]),
  );
  const market = (reserve: string) => reserves.get(reserve)!.market;
  const pools = data.Pool.map((p) => ({ id: p.id, name: p.name, value: dollars(p.value) }));
  const byMarket = new Map<string, number>();
  for (const r of reserves.values()) addTo(byMarket, r.market, r.value);
  const earn = sumOf(byMarket.values());
  const feed: FeedEvent[] = [
    ...data.moves.map((m) => ({ ...m, kind: "Move" as const, amount: dollars(m.amount), vault: m.vault_id, from: market(m.from_id), to: market(m.to_id) })),
    ...data.flows.map((f) => ({ ...f, amount: dollars(f.amount), vault: f.vault_id, place: market(f.reserve_id) })),
    ...data.poolFlows.map((f) => ({ ...f, amount: dollars(f.amount), place: pools.find((p) => p.id === f.pool_id)!.name })),
  ];
  return {
    chain: readChain(data),
    vaults: totals.vaults,
    moves: totals.rebalances,
    volume: dollars(totals.rebalanceVolume),
    reserves,
    pools,
    byMarket,
    earn,
    total: earn + sumOf(pools.map((p) => p.value)),
    feed: feed.sort((a, b) => b.slot - a.slot),
  };
}
export type Pulse = ReturnType<typeof readPulse>;

/** What a vault holds now, at the reserves' current rates. */
export const vaultValue = (pulse: Pulse, positions: { reserve_id: string; collateral: string }[]) =>
  positions.reduce((sum, p) => sum + dollars(p.collateral) * pulse.reserves.get(p.reserve_id)!.exchangeRate, 0);
/** What a vault earned: interest withdrawn, plus what its open positions gained. */
export const vaultInterest = (pulse: Pulse, earned: string, positions: { reserve_id: string; principal: string; collateral: string }[]) =>
  dollars(earned) + positions.reduce((sum, p) => sum + (Number(p.principal) > 0 ? Math.max(0, vaultValue(pulse, [p]) - dollars(p.principal)) : 0), 0);

/** Seven-day trailing yield per reserve per day, from its exchange rate. */
function yieldsByReserve(rows: HistoryData["ReserveDay"]) {
  const byReserve = Map.groupBy(rows.filter((r) => r.exchangeRate > 0), (r) => r.reserve_id);
  return new Map(
    [...byReserve].map(([reserve, days]) => {
      let j = 0;
      const points = days.flatMap((d, i): Point[] => {
        while (j < i && d.exchangeRateAt - days[j]!.exchangeRateAt > 7.5 * DAY) j++;
        const seconds = d.exchangeRateAt - days[j]!.exchangeRateAt;
        return seconds < 5 * DAY ? [] : [{ x: d.date, y: (d.exchangeRate / days[j]!.exchangeRate) ** ((365 * DAY) / seconds) - 1 }];
      });
      return [reserve, points] as const;
    }),
  );
}

/** What Loyal's vaults held in each reserve at the end of each day, from the first day they held any. */
function heldByDay(rows: HistoryData["ReserveDay"]) {
  const now = new Map<string, number>();
  const days = [...Map.groupBy(rows, (r) => r.date)].map(([date, closes]) => {
    // A reserve nobody touched that day keeps its last value.
    for (const c of closes) now.set(c.reserve_id, dollars(c.loyalCollateral) * c.exchangeRate);
    return { date, held: new Map(now) };
  });
  return days.slice(days.findIndex((d) => sumOf(d.held.values()) > 0));
}

/** The days behind the charts. */
export function readHistory(data: HistoryData) {
  const pulse = readPulse(data), market = (reserve: string) => pulse.reserves.get(reserve)!.market;
  const routes = data.RouteDay.map((r) => ({ date: r.date, from: market(r.from_id), to: market(r.to_id), moves: r.rebalances, volume: dollars(r.volume) }));
  const routesOn = Map.groupBy(routes, (r) => r.date);
  const yields = yieldsByReserve(data.ReserveDay), held = heldByDay(data.ReserveDay);
  const days = held.map(({ date, held }) => {
    const routes = routesOn.get(date) ?? [], volume = sumOf(routes.map((r) => r.volume)), byMarket = new Map<string, number>();
    for (const [reserve, value] of held) addTo(byMarket, market(reserve), value);
    return { date, routes, moves: sumOf(routes.map((r) => r.moves)), volume, byMarket, earn: sumOf(held.values()) };
  });
  // Some markets have several reserves; the USDC one with the longest history stands for the market.
  const reserveOf = new Map<string, string>();
  for (const r of pulse.reserves.values()) {
    const best = reserveOf.get(r.market);
    if (r.stablecoin === "USDC" && (!best || (yields.get(r.id)?.length ?? 0) > (yields.get(best)?.length ?? 0))) reserveOf.set(r.market, r.id);
  }
  const yieldOf = (name: string) => yields.get(reserveOf.get(name) ?? "") ?? [];
  // What Loyal's money earned each day, weighted by where it sat, beside Main's rate.
  const at = new Map<number, Map<string, number>>();
  for (const [reserve, points] of yields) for (const p of points) (at.get(p.x) ?? at.set(p.x, new Map()).get(p.x)!).set(reserve, p.y);
  const main = reserveOf.get("Main") ?? "";
  const against = held.flatMap(({ date, held }) => {
    let total = 0, sum = 0;
    for (const [reserve, usd] of held) {
      const rate = at.get(date)?.get(reserve);
      if (usd > 0 && rate !== undefined) { total += usd; sum += usd * rate; }
    }
    const mainRate = at.get(date)?.get(main);
    return total < 1000 || mainRate === undefined ? [] : [{ date, loyal: sum / total, main: mainRate, total }];
  });
  // Yearly rates since the start, each day counting for the money there was.
  const average = (key: "loyal" | "main") => sumOf(against.map((d) => d[key] * d.total)) / sumOf(against.map((d) => d.total));
  const mainRates = data.ReserveDay.filter((d) => d.reserve_id === main && d.exchangeRate > 0);
  const pools = pulse.pools.map((p) => {
    // A vault opens for real after its first test deposits, which make the share price jump.
    const priced = data.PoolDay.filter((d) => d.pool_id === p.id && d.sharePrice > 0);
    const opened = priced.slice(Math.max(0, priced.findLastIndex((d, i) => i > 0 && Math.abs(d.sharePrice / priced[i - 1]!.sharePrice - 1) > 0.05)));
    // What a deposit on the first day has gained since, beside the same money in Main.
    const start = opened[0], mainAt = (date: number) => mainRates.findLast((d) => d.date <= date)?.exchangeRate ?? 0;
    const grown = opened.map((d) => ({ date: d.date, vault: d.sharePrice / start!.sharePrice - 1, main: mainAt(d.date) / mainAt(start!.date) - 1 }));
    const last = grown.at(-1), years = last ? (last.date - start!.date) / (365 * DAY) : 0;
    const yearly = (gained: number) => (years ? (1 + gained) ** (1 / years) - 1 : 0);
    return { name: p.name, grown, rate: yearly(last?.vault ?? 0), mainRate: yearly(last?.main ?? 0) };
  }).sort((a, b) => b.rate - a.rate);
  return {
    pulse,
    days,
    routes,
    hours: data.ActivityHour.map((h) => ({ weekday: h.weekday, hour: h.hour, moves: h.rebalances })),
    biggest: data.biggest.map((m) => ({ ...m, amount: dollars(m.amount), from: market(m.from_id), to: market(m.to_id) })),
    busiest: data.busiest.map((v) => ({ id: v.id, moves: v.rebalances })),
    pools,
    against,
    earnRate: { loyal: average("loyal"), main: average("main") },
    yieldOf,
    /** A market's latest rate, if enough happened there lately to know it. */
    rateNow: (name: string) => {
      const last = yieldOf(name).at(-1);
      return last && days.at(-1)!.date - last.x <= 3 * DAY ? last.y : undefined;
    },
  };
}
export type History = ReturnType<typeof readHistory>;

export const MARKETS = ["Main", "OnRe", "Figure", "Maple"];
