import type { HistoryData, PulseData } from "./api.ts";
import { DAY } from "./format.ts";

const dollars = (units: string) => Number(units) / 1e6;

export type FeedEvent = { id: string; time: number; slot: number; amount: number; signature: string } & (
  | { kind: "Move"; vault: string; from: string; to: string }
  | { kind: "Deposit" | "Withdraw"; vault?: string; place: string }
);
export type Point = { x: number; y: number };

/** What changes as blocks land. */
export function readPulse(data: PulseData) {
  const meta = data._meta[0]!, totals = data.Protocol[0];
  const reserves = new Map(
    data.Reserve.map((r) => {
      const principal = dollars(r.loyalPrincipal), value = (Number(r.loyalCollateral) * r.exchangeRate) / 1e6;
      return [r.id, { id: r.id, market: r.market.name, stablecoin: r.name.split(" ").at(-1)!, rate: r.exchangeRate, principal, value }];
    }),
  );
  const market = (reserve: string) => reserves.get(reserve)?.market ?? "Kamino";
  const pools = data.Pool.map((p) => ({ id: p.id, name: p.name, value: dollars(p.value), earned: dollars(p.earned) }));
  const byMarket = new Map<string, number>();
  for (const r of reserves.values()) byMarket.set(r.market, (byMarket.get(r.market) ?? 0) + r.value);
  const earn = [...byMarket.values()].reduce((sum, v) => sum + v, 0);
  // Interest already withdrawn, plus what open positions are worth above what went in.
  const open = [...reserves.values()].reduce((sum, r) => sum + Math.max(0, r.value - r.principal), 0);
  const feed: FeedEvent[] = [
    ...data.moves.map((m) => ({ ...m, kind: "Move" as const, amount: dollars(m.amount), vault: m.vault_id, from: market(m.from_id), to: market(m.to_id) })),
    ...data.flows.map((f) => ({ ...f, amount: dollars(f.liquidity), vault: f.vault_id, place: market(f.reserve_id) })),
    ...data.poolFlows.map((f) => ({ ...f, amount: dollars(f.amount), place: pools.find((p) => p.id === f.pool_id)!.name })),
  ];
  return {
    chain: {
      startBlock: meta.startBlock,
      block: meta.progressBlock,
      blockTime: meta.progressBlockTime ? Date.parse(meta.progressBlockTime) / 1000 : undefined,
      sourceBlock: meta.sourceBlock,
      ready: meta.isReady,
      calls: meta.eventsProcessed,
    },
    vaults: totals?.vaults ?? 0,
    activeVaults: totals?.activeVaults ?? 0,
    earningVaults: totals?.earningVaults ?? 0,
    moves: totals?.rebalances ?? 0,
    volume: dollars(totals?.optimizationVolume ?? "0"),
    reserves,
    pools,
    byMarket,
    earn,
    total: earn + pools.reduce((sum, p) => sum + p.value, 0),
    interest: dollars(totals?.earned ?? "0") + open + pools.reduce((sum, p) => sum + p.earned, 0),
    feed: feed.sort((a, b) => b.slot - a.slot),
  };
}
export type Pulse = ReturnType<typeof readPulse>;

/** What a vault holds now, at the reserves' current rates. */
export const vaultValue = (pulse: Pulse, positions: { reserve_id: string; collateral: string }[]) =>
  positions.reduce((sum, p) => sum + (Number(p.collateral) * (pulse.reserves.get(p.reserve_id)?.rate ?? 0)) / 1e6, 0);
/** What a vault earned: interest withdrawn, plus what its open positions gained. */
export const vaultInterest = (pulse: Pulse, earned: string, positions: { reserve_id: string; principal: string; collateral: string }[]) =>
  dollars(earned) + positions.reduce((sum, p) => sum + (Number(p.principal) > 0 ? Math.max(0, vaultValue(pulse, [p]) - dollars(p.principal)) : 0), 0);

/** Seven-day trailing yield per reserve per day, from its exchange rate. */
function yieldsByReserve(rows: HistoryData["ReserveDay"]) {
  const byReserve = Map.groupBy(rows.filter((r) => r.closeRate > 0), (r) => r.reserve_id);
  return new Map(
    [...byReserve].map(([reserve, days]) => {
      let j = 0;
      const points = days.flatMap((d, i): Point[] => {
        while (j < i && d.closeAt - days[j]!.closeAt > 7.5 * DAY) j++;
        const seconds = d.closeAt - days[j]!.closeAt;
        return seconds < 5 * DAY ? [] : [{ x: d.date, y: (d.closeRate / days[j]!.closeRate) ** ((365 * DAY) / seconds) - 1 }];
      });
      return [reserve, points] as const;
    }),
  );
}

/** Loyal principal per reserve at the end of each day: flows, floored at zero. */
function principalByDay(rows: HistoryData["ReserveDay"]) {
  const now = new Map<string, number>();
  return [...Map.groupBy(rows, (r) => r.date)].map(([date, days]) => {
    for (const d of days) now.set(d.reserve_id, Math.max(0, (now.get(d.reserve_id) ?? 0) + dollars(d.loyalDepositVolume) - dollars(d.loyalWithdrawalVolume)));
    return { date, held: new Map(now) };
  });
}

/** The days behind the charts. */
export function readHistory(data: HistoryData) {
  const pulse = readPulse(data), market = (reserve: string) => pulse.reserves.get(reserve)?.market ?? "Kamino";
  const move = (m: HistoryData["biggest"][number]) => ({ ...m, amount: dollars(m.amount), from: market(m.from_id), to: market(m.to_id) });
  const days = data.DailyStats.map((d) => ({
    date: d.date, moves: d.rebalances, volume: dollars(d.optimizationVolume), volumeSoFar: dollars(d.cumulativeOptimizationVolume), principal: dollars(d.netPrincipal),
  }));
  const yields = yieldsByReserve(data.ReserveDay), held = principalByDay(data.ReserveDay);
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
  const pools = pulse.pools.map((p) => {
    const all = data.PoolDay.filter((d) => d.pool_id === p.id).map((d) => ({ date: d.date, value: dollars(d.value), sharePrice: d.sharePrice }));
    // A vault opens for real after its first test deposits, which make the share price jump.
    const priced = all.filter((d) => d.sharePrice > 0);
    const opened = priced.slice(Math.max(0, priced.findLastIndex((d, i) => i > 0 && Math.abs(d.sharePrice / priced[i - 1]!.sharePrice - 1) > 0.05)));
    const last = opened.at(-1), first = opened.find((d) => last!.date - d.date <= 30 * DAY);
    const rate = last && first && last.date > first.date ? (last.sharePrice / first.sharePrice) ** ((365 * DAY) / (last.date - first.date)) - 1 : 0;
    return { name: p.name, days: all, opened, rate };
  });
  return {
    pulse,
    days,
    held: held.map(({ date, held }) => {
      const byMarket = new Map<string, number>();
      for (const [reserve, usd] of held) byMarket.set(market(reserve), (byMarket.get(market(reserve)) ?? 0) + usd);
      return { date, byMarket };
    }),
    routes: data.RouteDay.map((r) => ({ date: r.date, from: market(r.from_id), to: market(r.to_id), moves: r.rebalances, volume: dollars(r.volume) })),
    hours: data.ActivityHour.map((h) => ({ weekday: h.weekday, hour: h.hour, moves: h.rebalances })),
    biggest: data.biggest.map(move),
    busiest: data.busiest.map((v) => ({ id: v.id, moves: v.rebalances })),
    pools,
    against,
    yieldOf,
    /** A market's latest rate, if enough happened there lately to know it. */
    rateNow: (name: string) => {
      const last = yieldOf(name).at(-1);
      return last && days.length && days.at(-1)!.date - last.x <= 3 * DAY ? last.y : undefined;
    },
  };
}
export type History = ReturnType<typeof readHistory>;

export const MARKETS = ["Main", "OnRe", "Figure", "Maple"];

/** Dollars a second all of Loyal's money earns at today's rates. */
export const earningPerSecond = (pulse: Pulse, history: History) =>
  ([...pulse.byMarket].reduce((sum, [name, value]) => sum + value * (history.rateNow(name) ?? 0), 0) +
    pulse.pools.reduce((sum, p) => sum + p.value * Math.max(0, history.pools.find((h) => h.name === p.name)?.rate ?? 0), 0)) / (365 * DAY);
