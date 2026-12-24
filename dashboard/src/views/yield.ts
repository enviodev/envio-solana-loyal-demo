import { lines } from "../charts.ts";
import { MARKETS } from "../data.ts";
import { $, color, day, int, pct, pill, usd } from "../format.ts";
import { live } from "../live.ts";
import { liveNumber, rollUp } from "./shared.ts";

export function yields() {
  const { against, pools } = live.history, total = against.reduce((s, d) => s + d.total, 0);
  const average = (key: "loyal" | "main") => against.reduce((s, d) => s + d[key] * d.total, 0) / total;
  const loyal = average("loyal"), main = average("main"), extra = against.reduce((s, d) => s + (d.total * (d.loyal - d.main)) / 365, 0);
  return `<section class="band red"><div>
    <h1>${loyal > main ? "Moving pays" : "Loyal’s money earned"} ${pct(loyal)}. Staying put pays ${pct(main)}.</h1>
    <p class="lead">Average yearly rate since ${day(against[0]!.date)}: Loyal Earn against the same USDC left in Kamino Main.</p>
    <div class="nums"><div><b>${extra >= 0 ? "+" : ""}${usd(extra)}</b><span>extra interest from moving</span></div><div><b>${int((100 * against.filter((d) => d.loyal > d.main).length) / against.length)}%</b><span>of days ahead of Main</span></div><div>${liveNumber("interest")}<span>earned across Loyal</span></div><div>${liveNumber("earningVaults")}<span>Earn vaults that earned interest</span></div></div>
  </div></section>
  <section class="band"><div><h2>Loyal against Main, day by day</h2>
    <div id="against" data-label="Loyal Earn yield against Kamino Main by day" style="margin-top:24px"></div>
    <div class="legend"><span class="pill"><i style="background:var(--red)"></i>Loyal Earn</span><span class="pill"><i style="background:var(--main)"></i>Kamino Main</span></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="grid">
    <div class="box"><h2>$100 in Loyal’s vaults</h2><p class="note">What it grew to, from each vault’s own share price.</p><div id="growth" data-label="Growth of $100 in Earn MAX and Looping" style="margin-top:20px"></div>
    <div class="legend">${pools.map((p) => `${pill(p.name)}<span>${pct(p.rate, 1)} a year lately</span>`).join("")}</div></div>
    <div class="box"><h2>The rate race</h2><p class="note">Seven-day yield of every Kamino market Loyal can pick.</p><div id="rates" data-label="Supply yield by market" style="margin-top:20px"></div>
    <div class="legend">${MARKETS.map(pill).join("")}</div></div>
  </div><p class="note" style="margin-top:18px">Past rates are no promise of future ones.</p></section>`;
}

export function yieldsReady() {
  rollUp();
  const { against, days, pools, yieldOf } = live.history, format = (v: number) => pct(v, 1), opened = days[0]?.date ?? 0;
  lines($("#against"), [
    { name: "Kamino Main", color: "var(--main)", points: against.map((d) => ({ x: d.date, y: d.main })) },
    { name: "Loyal Earn", color: "var(--red)", width: 3, points: against.map((d) => ({ x: d.date, y: d.loyal })) },
  ], { height: 340, format });
  lines($("#rates"), MARKETS.map((name) => ({ name, color: color(name), points: yieldOf(name).filter((p) => p.x >= opened) })), { format });
  lines($("#growth"), pools.map((p) => ({ name: p.name, color: color(p.name), width: 3, points: p.opened.map((d) => ({ x: d.date, y: (100 * d.sharePrice) / p.opened[0]!.sharePrice })) })), { format: (v) => "$" + v.toFixed(1), min: 99 });
}
