import { lines, still } from "../charts.ts";
import { MARKETS, type FeedEvent } from "../data.ts";
import { findForm, finder } from "../find.ts";
import { $, clock, color, day, esc, int, pct, pill, span, txUrl, usd, vaultLink } from "../format.ts";
import { live, onPulse } from "../live.ts";
import { growth } from "../growth.ts";
import { river } from "../river.ts";
import { liveNumber } from "./shared.ts";

const COIN = `<svg id="coin" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="49" fill="#c98a00"/><circle cx="50" cy="50" r="44" fill="#ffc93c"/><circle cx="50" cy="50" r="35" fill="none" stroke="#e0a100" stroke-width="3"/><text x="50" y="31" text-anchor="middle" font-size="30" font-weight="700" style="fill:#7a5200">$</text></svg>`;

const ABOUT: Record<string, string> = {
  "Earn MAX": "Real-world yield, multiplied with leverage on Kamino.",
  Looping: "The same looping strategy, open through Backyard.",
};
/** The product on the first card. */
const LEAD = "Earn MAX";
const lead = () => live.history.pools.find((p) => p.name === LEAD)!;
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
  bars([...[...live.pulse.byMarket].filter(([, value]) => value >= 100).map(([name, value]) => ({ name, value })), ...live.pulse.pools].sort((a, b) => b.value - a.value), (value) => pct(value / live.pulse.total, 0));
const whoPays = () =>
  bars([...MARKETS.map((name) => ({ name, value: live.history.rateNow(name) ?? 0 })), ...live.history.pools.map((p) => ({ name: p.name, value: p.rate }))].filter((x) => x.value > 0).sort((a, b) => b.value - a.value), pct);

export function overview() {
  const { history } = live, best = lead();
  return `<section class="band red"><div class="hero">
    <div><h1>USDC that never sits still</h1>
    <p><a href="https://askloyal.com">Loyal</a> puts its users’ USDC to work on Kamino. See what it pays, follow every move, or find your own vault.</p>
    ${findForm()}<p class="who">Independent analytics by Envio, from public Solana data. Not affiliated with Loyal.</p></div>
    <div class="stage">${COIN}<div class="stagecard"><div class="count"><b>${pct(best.rate, 1)}</b><span>a year in ${LEAD}</span></div><div id="growth"></div>
      <p class="note" id="growth-note">Gain since it opened on ${day(best.grown[0]!.date)}, from its on-chain share price. Past rates are no promise of future ones.</p></div></div>
  </div>
  <div class="nums"><div><b>${(best.rate / best.mainRate).toFixed(1)}×</b><span>what Kamino Main paid, in ${LEAD}</span></div><div>${liveNumber("volume")}<span>moved between markets</span></div><div>${liveNumber("moves")}<span>moves between markets</span></div><div>${liveNumber("vaults")}<span>vaults put to work</span></div></div>
  </section>
  <section class="band black"><div class="live">
    <div><p class="on"><i class="dot"></i><span class="status-label"></span></p><h2>Money on the move</h2><p>Moves, deposits and withdrawals across Earn, Earn MAX and Looping, as they land on Solana. Every line is a real transaction you can open.</p>
    <p class="hosted">Block <b id="block"></b><br><span class="status-detail"></span></p></div>
    <ul id="feed" aria-label="Latest activity"></ul>
  </div></section>
  <section class="band"><div><h2>Three ways to put USDC to work</h2><div class="three">
    ${history.pools.map((p) => `<div class="box"><h3>${esc(p.name)}</h3><span class="big">${pct(p.rate, 1)}</span><p>${esc(ABOUT[p.name] ?? "")}</p><div class="spark" data-pool="${esc(p.name)}" data-label="${esc(p.name)} gain by day"></div><p class="note">A year since it opened on ${day(p.grown[0]!.date)}. Kamino Main paid ${pct(p.mainRate, 1)}.</p></div>`).join("")}
    <div class="box"><h3>Earn</h3><span class="big">${pct(history.earnRate.loyal, 1)}</span><p>A vault per user, moved between Kamino markets to earn more.</p><div class="spark" id="earn-days" data-label="Earn yield by day"></div><p class="note">A year on average since ${day(history.against[0]!.date)}. Kamino Main paid ${pct(history.earnRate.main, 1)}.</p></div>
  </div><div class="btns"><a class="btn on" href="https://app.askloyal.com">Open Loyal</a></div></div></section>
  <section class="band" style="padding-top:0"><div class="grid">
    <div class="box"><h2>Who pays the most</h2><p class="note">Yearly rate. Markets over the last 7 days, vaults since they opened.</p>${whoPays()}<div class="btns"><a class="btn on" href="#yield">Compare the yields</a></div></div>
    <div class="box"><h2>Where the money is</h2><p class="note">Share of all the money in Loyal, by market and vault.</p><div id="places">${whereMoneyIs()}</div></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="box"><h2>Every move Earn has made</h2><p class="note">Each river is a market, as thick as the money in it. Each thread is a day’s moves from one to another.</p>
    <div class="count"><b id="sum"></b><span id="when"></span></div><div id="river"></div><div class="btns"><a class="btn on" href="#records">See the records</a></div></div></section>`;
}

function drawFeed() {
  const list = $("#feed"), shown = new Set([...list.children].map((li) => (li as HTMLElement).dataset.id));
  const rows = live.pulse.feed.slice(0, FEED_ROWS);
  if (!shown.size) list.innerHTML = rows.map(feedRow).join("");
  else for (const event of rows.filter((e) => !shown.has(e.id)).reverse()) {
    list.insertAdjacentHTML("afterbegin", feedRow(event));
    list.firstElementChild!.classList.add("new");
  }
  while (list.children.length > FEED_ROWS) list.lastElementChild!.remove();
  for (const at of list.querySelectorAll<HTMLElement>("[data-time]")) at.textContent = `${span(Date.now() / 1000 - Number(at.dataset.time))} ago`;
}

export function overviewReady(first: boolean) {
  finder(); refreshOverview();
  const stopGrowth = growth($("#growth"), lead(), $("#growth-note"), first);
  const stopRiver = river(live.history, () => live.pulse.volume);
  const spark = (el: HTMLElement, name: string, stroke: string, points: { x: number; y: number }[]) => lines(el, [{ name, color: stroke, area: true, points }], { height: 150, format: (v) => pct(v, 1) });
  spark($("#earn-days"), "A year", "var(--red)", live.history.against.map((d) => ({ x: d.date, y: d.loyal })));
  for (const p of live.history.pools) {
    const el = document.querySelector<HTMLElement>(`[data-pool="${CSS.escape(p.name)}"]`);
    if (el) spark(el, "Gained", color(p.name), p.grown.map((d) => ({ x: d.date, y: d.vault })));
  }
  // The coin behind the card leans toward the pointer.
  const coin = $("#coin");
  $("#app").onpointermove = still ? null : (e) => {
    if (!coin.isConnected) return;
    const box = coin.getBoundingClientRect();
    coin.style.rotate = (28 * (e.clientX - box.left - box.width / 2)) / innerWidth + "deg";
  };
  return () => { stopGrowth(); stopRiver(); };
}
function refreshOverview() {
  if (!document.querySelector("#feed")) return;
  drawFeed();
  $("#places").innerHTML = whereMoneyIs();
  $("#block").textContent = int(live.pulse.chain.block);
}
onPulse(refreshOverview);
