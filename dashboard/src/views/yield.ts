import { lines } from "../charts.ts";
import { MARKETS } from "../data.ts";
import { $, color, day, int, pct, pill } from "../format.ts";
import { live } from "../live.ts";

export function yields() {
  const { against, earnRate: { loyal, main }, pools } = live.history;
  return `<section class="band red"><div>
    <h1>Loyal Earn paid ${pct(loyal, 1)} a year. Kamino Main paid ${pct(main, 1)}.</h1>
    <p class="lead">On average since ${day(against[0]!.date)}: the markets Loyal’s money sat in, against the same USDC left in Main.</p>
    <div class="nums"><div><b>${loyal >= main ? "+" : "−"}${int((100 * Math.abs(loyal - main)) / main)}%</b><span>interest compared with Main</span></div><div><b>${int((100 * against.filter((d) => d.loyal > d.main).length) / against.length)}%</b><span>of days ahead of Main</span></div>${pools.map((p) => `<div><b>${pct(p.rate, 1)}</b><span>a year in ${p.name}, since ${day(p.grown[0]!.date)}</span></div>`).join("")}</div>
  </div></section>
  <section class="band"><div><h2>Loyal against Main, day by day</h2>
    <div id="against" data-label="Loyal Earn yield against Kamino Main by day" style="margin-top:24px"></div>
    <div class="legend"><span class="pill"><i style="background:var(--red)"></i>Loyal Earn</span><span class="pill"><i style="background:var(--main)"></i>Kamino Main</span></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="grid">
    <div class="box"><h2>$100 in Loyal’s vaults</h2><p class="note">What it grew to, from each vault’s own share price.</p><div id="growth" data-label="Growth of $100 in Earn MAX and Looping" style="margin-top:20px"></div>
    <div class="legend">${pools.map((p) => `${pill(p.name)}<span>${pct(p.rate, 1)} a year</span>`).join("")}</div></div>
    <div class="box"><h2>The rate race</h2><p class="note">Seven-day yield of every Kamino market Loyal can pick.</p><div id="rates" data-label="Supply yield by market" style="margin-top:20px"></div>
    <div class="legend">${MARKETS.map(pill).join("")}</div></div>
  </div><p class="note" style="margin-top:18px">Past rates are no promise of future ones.</p></section>`;
}

export function yieldsReady() {
  const { against, days, pools, yieldOf } = live.history, format = (v: number) => pct(v, 1), opened = days[0]?.date ?? 0;
  lines($("#against"), [
    { name: "Kamino Main", color: "var(--main)", points: against.map((d) => ({ x: d.date, y: d.main })) },
    { name: "Loyal Earn", color: "var(--red)", width: 3, points: against.map((d) => ({ x: d.date, y: d.loyal })) },
  ], { height: 340, format });
  lines($("#rates"), MARKETS.map((name) => ({ name, color: color(name), points: yieldOf(name).filter((p) => p.x >= opened) })), { format });
  lines($("#growth"), pools.map((p) => ({ name: p.name, color: color(p.name), width: 3, points: p.grown.map((d) => ({ x: d.date, y: 100 * (1 + d.vault) })) })), { format: (v) => "$" + v.toFixed(1), min: 99 });
}
