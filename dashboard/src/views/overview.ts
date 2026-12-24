import { lines, moneyMap, still } from "../charts.ts";
import { MARKETS, earningPerSecond, type FeedEvent } from "../data.ts";
import { findForm, finder } from "../find.ts";
import { $, clock, color, esc, int, pct, pill, span, txUrl, usd, vaultLink } from "../format.ts";
import { live, onPulse } from "../live.ts";
import { liveNumber, rollUp } from "./shared.ts";

const COIN = `<svg id="coin" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="49" fill="#c98a00"/><circle cx="50" cy="50" r="44" fill="#ffc93c"/><circle cx="50" cy="50" r="35" fill="none" stroke="#e0a100" stroke-width="3"/><text x="50" y="31" text-anchor="middle" font-size="30" font-weight="700" style="fill:#7a5200">$</text></svg>`;

const ABOUT: Record<string, string> = {
  "Earn MAX": "Real-world yield, multiplied on Kamino, for Loyal app users.",
  Looping: "The same looping strategy, open through Backyard.",
};
const FEED_ROWS = 7;

function feedRow(event: FeedEvent) {
  const [what, who] = event.kind === "Move"
    ? [`${pill(event.from)} → ${pill(event.to)}`, `for ${vaultLink(event.vault)}`]
    : [`${event.kind === "Deposit" ? "into" : "from"} ${pill(event.place)}`, event.vault ? `by ${vaultLink(event.vault)}` : ""];
  return `<li data-id="${esc(event.id)}"><span class="tag ${event.kind}">${event.kind}</span><span class="what">${what}<span class="by2">${who}</span></span><b>${usd(event.amount)}</b><a class="at" href="${txUrl(event.signature)}" title="${clock(event.time)} UTC" data-time="${event.time}">${span(Date.now() / 1000 - event.time)} ago</a></li>`;
}

const bars = (list: { name: string; value: number }[], format: (v: number) => string) =>
  list.map(({ name, value }) => `<div class="bar"><span>${esc(name)}</span><i style="width:${(100 * value) / list[0]!.value}%;background:${color(name)}"></i><span>${format(value)}</span></div>`).join("");
const whereMoneyIs = () =>
  bars([...[...live.pulse.byMarket].filter(([, value]) => value >= 100).map(([name, value]) => ({ name, value })), ...live.pulse.pools].sort((a, b) => b.value - a.value), usd);
const whoPays = () =>
  bars([...MARKETS.map((name) => ({ name, value: live.history.rateNow(name) ?? 0 })), ...live.history.pools.map((p) => ({ name: p.name, value: p.rate }))].filter((x) => x.value > 0).sort((a, b) => b.value - a.value), pct);

/** Money moved each day, drawn as the skyline of the black card. */
const skyline = () => {
  const days = live.history.days.slice(-60), top = Math.max(...days.map((d) => d.volume));
  return `<div class="skyline" aria-hidden="true">${days.map((d) => `<i style="height:${Math.max(3, 100 * Math.sqrt(d.volume / top))}%"></i>`).join("")}</div>`;
};

export function overview() {
  const { pulse } = live;
  return `<section class="band red"><div class="hero">
    <div><h1>USDC that never sits still</h1>
    <p><a href="https://askloyal.com">Loyal</a> moves its users’ cash to whichever Kamino market pays more. Watch every dollar travel, or find your own vault.</p>
    ${findForm()}<p class="who">Independent analytics by Envio, from public Solana data. Not affiliated with Loyal.</p></div>
    <div class="stage">${COIN}<div class="stagecard"><div class="count"><b id="sum"></b><span id="when"></span></div><div id="map"></div>
    <div class="play"><button class="btn" id="play">Play</button><input type="range" id="range" min="0" aria-label="Day"></div></div></div>
  </div>
  <div class="nums"><div>${liveNumber("total")}<span>working in Loyal</span></div><div><b id="tick"></b><span>interest earned, counting at today’s rates</span></div><div>${liveNumber("moves")}<span>moves between markets</span></div><div>${liveNumber("vaults")}<span>vaults put to work</span></div></div>
  </section>
  <section class="band black"><div class="live">
    <div><p class="on"><i class="dot"></i><span class="status-label"></span></p><h2>Money on the move</h2><p>Moves, deposits and withdrawals across Earn, Earn MAX and Looping, as they land on Solana. Every line is a real transaction you can open.</p>
    <p class="hosted"><span class="status-detail"></span><br>Block <b id="block"></b></p></div>
    <ul id="feed" aria-label="Latest activity"></ul>
  </div></section>
  <section class="band"><div><h2>Three ways to put USDC to work</h2><div class="three">
    <div class="box"><h3>Earn</h3><span class="big">${liveNumber("earn")}</span><p>A vault per user, moved between Kamino markets for the best rate.</p><div class="spark" id="earn-days" data-label="Earn deposits by day"></div><p class="note">${int(pulse.activeVaults)} vaults holding a dollar or more</p></div>
    ${pulse.pools.map((p) => `<div class="box"><h3>${esc(p.name)}</h3><span class="big"><b>${usd(p.value)}</b></span><p>${esc(ABOUT[p.name] ?? "")}</p><div class="spark" data-pool="${esc(p.name)}" data-label="${esc(p.name)} value by day"></div><p class="note">${usd(p.earned)} earned for depositors so far</p></div>`).join("")}
  </div><div class="btns"><a class="btn on" href="https://app.askloyal.com">Open Loyal</a></div></div></section>
  <section class="band" style="padding-top:0"><div class="grid">
    <div class="box"><h2>Who pays the most</h2><p class="note">Yearly rate. Markets over the last 7 days, vaults over 30.</p>${whoPays()}<div class="btns"><a class="btn on" href="#yield">Does moving pay off?</a></div></div>
    <div class="box"><h2>Where the money is</h2><p class="note">Every dollar in Loyal, by market and vault.</p><div id="places">${whereMoneyIs()}</div></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="box dark daybox"><div><h2><span data-live="volume">${usd(pulse.volume)}</span> moved, and counting</h2><p>The biggest single hop, the busiest day, the vaults that never rest.</p><div class="btns"><a class="btn" href="#records">See the records</a></div></div>${skyline()}</div></section>`;
}

/** Interest counting up in place, from the last reading at today's rates. */
function countInterest() {
  const el = $("#tick");
  const show = () => {
    const value = live.pulse.interest + earningPerSecond(live.pulse, live.history) * Math.max(0, live.readAt ? Date.now() / 1000 - live.readAt : 0);
    el.innerHTML = "$" + int(Math.floor(value)) + `<small>${(value % 1).toFixed(4).slice(1)}</small>`;
  };
  show();
  if (still) return;
  const timer = setInterval(() => (el.isConnected ? show() : clearInterval(timer)), 90);
}

function drawFeed() {
  const list = $("#feed"), shown = new Set([...list.children].map((li) => (li as HTMLElement).dataset.id));
  const rows = live.pulse.feed.slice(0, FEED_ROWS), first = !shown.size;
  if (first) { list.innerHTML = rows.map(feedRow).join(""); }
  else for (const event of rows.filter((e) => !shown.has(e.id)).reverse()) {
    list.insertAdjacentHTML("afterbegin", feedRow(event));
    list.firstElementChild!.classList.add("new");
  }
  while (list.children.length > FEED_ROWS) list.lastElementChild!.remove();
  for (const at of list.querySelectorAll<HTMLElement>("[data-time]")) at.textContent = `${span(Date.now() / 1000 - Number(at.dataset.time))} ago`;
}

export function overviewReady() {
  finder(); moneyMap(); countInterest(); rollUp(); refreshOverview();
  const spark = (el: HTMLElement, name: string, stroke: string, points: { x: number; y: number }[]) => lines(el, [{ name, color: stroke, area: true, points }], { height: 150, format: usd });
  spark($("#earn-days"), "Deposits", "var(--red)", live.history.days.map((d) => ({ x: d.date, y: d.principal })));
  for (const p of live.history.pools) {
    const el = document.querySelector<HTMLElement>(`[data-pool="${CSS.escape(p.name)}"]`);
    if (el) spark(el, "Value", color(p.name), p.days.map((d) => ({ x: d.date, y: d.value })));
  }
  // The coin behind the money map leans toward the pointer.
  const coin = $("#coin");
  $("#app").onpointermove = still ? null : (e) => {
    if (!coin.isConnected) return;
    const box = coin.getBoundingClientRect();
    coin.style.rotate = (28 * (e.clientX - box.left - box.width / 2)) / innerWidth + "deg";
  };
}
export function refreshOverview() {
  if (!document.querySelector("#feed")) return;
  drawFeed();
  $("#places").innerHTML = whereMoneyIs();
  $("#block").textContent = int(live.pulse.chain.block);
}
onPulse(refreshOverview);
