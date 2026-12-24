import { lines } from "../charts.ts";
import { $, day, esc, int, pill, short, txUrl, usd, vaultLink } from "../format.ts";
import { live } from "../live.ts";
import { liveNumber, rollUp } from "./shared.ts";

const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function records() {
  const { days, routes, hours, biggest, busiest } = live.history, { pulse } = live;
  const richest = days.reduce((a, b) => (b.volume > a.volume ? b : a)), restless = days.reduce((a, b) => (b.moves > a.moves ? b : a));
  const between = new Map<string, { a: string; b: string; moves: number; volume: number }>();
  for (const r of routes) {
    if (r.from === r.to) continue;
    const [a, b] = [r.from, r.to].sort() as [string, string], sum = between.get(a + b) ?? { a, b, moves: 0, volume: 0 };
    between.set(a + b, { a, b, moves: sum.moves + r.moves, volume: sum.volume + r.volume });
  }
  const favourite = [...between.values()].reduce((a, b) => (b.volume > a.volume ? b : a));
  const at = new Map(hours.map((h) => [`${h.weekday}:${h.hour}`, h.moves])), hottest = Math.max(...at.values());
  const cell = (weekday: number, hour: number) => {
    const moves = at.get(`${weekday}:${hour}`) ?? 0;
    return `<i title="${WEEK[weekday]} ${hour}:00, ${int(moves)} moves" style="background:color-mix(in srgb,var(--red) ${Math.round(100 * Math.sqrt(moves / hottest))}%,var(--bg))"></i>`;
  };
  const HOURS = Array.from({ length: 24 }, (_, h) => h);
  return `<section class="band red"><div><h1><span data-live="volume">${usd(pulse.volume)}</span> moved by <span data-live="total">${usd(pulse.total)}</span></h1>
    <p class="lead">The same dollars, chasing better rates again and again. That’s today’s money moving ${int(pulse.volume / pulse.total)} times over.</p>
    <div class="nums"><div><b>${usd(richest.volume)}</b><span>biggest day, ${day(richest.date)}</span></div><div><b>${int(restless.moves)}</b><span>most moves in a day, ${day(restless.date)}</span></div><div><b>${usd(biggest[0]!.amount)}</b><span>biggest single move, ${day(biggest[0]!.time)}</span></div><div>${liveNumber("moves")}<span>moves so far</span></div></div>
  </div></section>
  <section class="band"><div><h2>Money moved, every day</h2><div id="volume" data-label="Money moved by day" style="margin-top:24px"></div></div></section>
  <section class="band" style="padding-top:0"><div class="grid">
    <div class="box"><h2>Biggest moves</h2><table style="margin-top:14px"><tbody>${biggest.map((m) => `<tr><td>${pill(m.from)} → ${pill(m.to)}<br><span class="note">${vaultLink(m.vault_id)} · <a href="${txUrl(m.signature)}">${day(m.time, true)}</a></span></td><td class="n"><b>${usd(m.amount)}</b></td></tr>`).join("")}</tbody></table></div>
    <div class="box"><h2>Busiest vaults</h2><p class="note">Moves made for each one.</p>${busiest.map((v) => `<div class="bar wide"><span><a class="mono" href="#vault-${esc(v.id)}">${esc(short(v.id))}</a></span><i style="width:${(100 * v.moves) / busiest[0]!.moves}%;background:var(--red)"></i><span>${int(v.moves)}</span></div>`).join("")}
    <h3 style="margin-top:30px">Favourite route</h3><p style="margin-top:8px">${pill(favourite.a)} ⇄ ${pill(favourite.b)}, travelled ${int(favourite.moves)} times with ${usd(favourite.volume)}.</p></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="box"><h2>When money moves</h2><p class="note">Moves by hour, UTC. Hotter means busier. It never really sleeps.</p>
    <div class="scroll"><div class="heat" role="img" aria-label="Moves by weekday and hour">${WEEK.map((name, weekday) => `<span>${name}</span>${HOURS.map((h) => cell(weekday, h)).join("")}`).join("")}<span></span>${HOURS.map((h) => `<span class="h">${h % 6 ? "" : h}</span>`).join("")}</div></div></div></section>`;
}
export function recordsReady() {
  rollUp();
  lines($("#volume"), [{ name: "Moved", color: "var(--red)", area: true, points: live.history.days.map((d) => ({ x: d.date, y: d.volume })) }], { format: usd });
}
