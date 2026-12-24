import type { Point } from "./data.ts";
import { $, DAY, color, day, esc, usd } from "./format.ts";
import { live } from "./live.ts";
import { MARKETS } from "./data.ts";

export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const observers: ResizeObserver[] = [];
export const stopCharts = () => { while (observers.length) observers.pop()!.disconnect(); };
const drawOnResize = (element: HTMLElement, draw: () => void) => {
  const observer = new ResizeObserver(draw);
  observer.observe(element);
  observers.push(observer);
};

type Series = { name: string; color: string; points: Point[]; width?: number; area?: boolean };
export function lines(el: HTMLElement, series: Series[], { height = 300, format, min = 0 }: { height?: number; format: (v: number) => string; min?: number }) {
  el.classList.add("plot");
  drawOnResize(el, () => {
    const w = el.clientWidth || 600, left = 62, bottom = 28, all = series.flatMap((s) => s.points);
    if (!all.length) return;
    const x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x)), y1 = Math.max(...all.map((p) => p.y)) * 1.06 || 1;
    const X = (x: number) => left + ((x - x0) / (x1 - x0 || 1)) * (w - left - 6), Y = (y: number) => 8 + (1 - (y - min) / (y1 - min)) * (height - bottom - 8);
    let g = "";
    for (let i = 0; i <= 4; i++) { const v = min + ((y1 - min) * i) / 4; g += `<path d="M${left} ${Y(v)}H${w}" stroke="var(--line)"/><text class="ax" x="${left - 8}" y="${Y(v) + 4}" text-anchor="end">${format(v)}</text>`; }
    const n = Math.max(2, Math.min(6, Math.floor(w / 130)));
    for (let i = 0; i <= n; i++) { const v = x0 + ((x1 - x0) * i) / n; g += `<text class="ax" x="${X(v)}" y="${height - 6}" text-anchor="${i ? (i === n ? "end" : "middle") : "start"}">${day(v)}</text>`; }
    for (const s of series) {
      if (!s.points.length) continue;
      const d = s.points.map((p, i) => (i ? "L" : "M") + X(p.x).toFixed(1) + " " + Y(p.y).toFixed(1)).join("");
      if (s.area) g += `<path d="${d}L${X(s.points.at(-1)!.x)} ${Y(min)}L${X(s.points[0]!.x)} ${Y(min)}Z" fill="${s.color}" opacity=".14"/>`;
      g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 2.2}" stroke-linejoin="round"/>`;
    }
    el.innerHTML = `<svg style="height:${height}px" viewBox="0 0 ${w} ${height}" role="img" aria-label="${esc(el.dataset.label)}">${g}<path class="hair" stroke="var(--mute)" d=""/></svg><div class="tip" hidden></div>`;
    const tip = el.querySelector<HTMLElement>(".tip")!, hair = el.querySelector(".hair")!;
    const leave = () => { tip.hidden = true; hair.setAttribute("d", ""); };
    el.onpointerleave = leave;
    el.onpointermove = (e) => {
      const px = e.clientX - el.getBoundingClientRect().left, at = x0 + ((px - left) / (w - left - 6)) * (x1 - x0);
      const near = series.flatMap((s) => {
        const p = s.points.reduce<Point | undefined>((a, p) => (!a || Math.abs(p.x - at) < Math.abs(a.x - at) ? p : a), undefined);
        return p && Math.abs(p.x - at) < 2 * DAY ? [{ name: s.name, ...p }] : [];
      });
      if (!near.length || px < left) return leave();
      const x = near[0]!.x;
      tip.innerHTML = `<b>${day(x, true)}</b>` + near.map((p) => `<br>${esc(p.name)}: ${format(p.y)}`).join("");
      tip.hidden = false;
      hair.setAttribute("d", `M${X(x)} 8V${height - bottom}`);
      tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, X(x) + (X(x) > w / 2 ? -tip.offsetWidth - 10 : 10))) + "px";
    };
  });
}

let playing = false;
export const stopMoneyMap = () => { playing = false; };
type Arc = [x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, volume: number];
/** The money map: markets sized by the Loyal money in them, arcs by what moved. */
export function moneyMap() {
  const { days, held, routes } = live.history;
  const routesOn = Map.groupBy(routes, (r) => r.date), heldOn = new Map(held.map((h) => [h.date, h.byMarket]));
  const totals = new Map<string, { from: string; to: string; volume: number }>();
  for (const r of routes) {
    const key = `${r.from}>${r.to}`;
    totals.set(key, { from: r.from, to: r.to, volume: (totals.get(key)?.volume ?? 0) + r.volume });
  }
  const range = $<HTMLInputElement>("#range"), button = $("#play"), box = $("#map");
  let i = days.length, arcs: Arc[] = [], last = 0;
  range.max = String(days.length);
  const draw = () => {
    const w = box.clientWidth || 500, h = Math.min(430, Math.max(330, w * 0.78)), end = i >= days.length, d = days[Math.min(i, days.length - 1)];
    if (!d) return;
    const at: Record<string, [number, number]> = { Main: [w * 0.16, h * 0.47], OnRe: [w * 0.82, h * 0.47], Figure: [w * 0.5, h * 0.84], Maple: [w * 0.5, h * 0.13] };
    const list = end ? [...totals.values()] : (routesOn.get(d.date) ?? []);
    const top = end ? Math.max(...list.map((r) => r.volume)) : 5e6;
    let g = "";
    const shapes: Arc[] = [];
    for (const { from, to, volume } of list) {
      if (from === to || !at[from] || !at[to]) continue;
      const [x0, y0] = at[from], [x1, y1] = at[to], dx = x1 - x0, dy = y1 - y0, bend = 0.16;
      const cx = (x0 + x1) / 2 - dy * bend, cy = (y0 + y1) / 2 + dx * bend, width = Math.max(1, 22 * Math.sqrt(Math.min(1, volume / top)));
      g += `<path d="M${x0} ${y0}Q${cx} ${cy} ${x1} ${y1}" fill="none" stroke="${color(from)}" stroke-width="${width}" opacity="${end ? 0.42 : 0.55}"/>`;
      shapes.push([x0, y0, cx, cy, x1, y1, volume]);
    }
    if (end) for (const [x0, y0, cx, cy, x1, y1, v] of shapes) {
      if (v < (w < 500 ? 1e8 : 5e7)) continue;
      g += `<text x="${(x0 + 2 * cx + x1) / 4}" y="${(y0 + 2 * cy + y1) / 4 + 5}" text-anchor="middle" font-size="15" font-weight="700">${usd(v)}</text>`;
    }
    arcs = playing ? shapes : [];
    for (const name of MARKETS) {
      const money = heldOn.get(d.date)?.get(name) ?? 0, r = 24 + Math.sqrt(money / 7e5) * 30, [x, y] = at[name]!;
      g += `<circle cx="${x}" cy="${y}" r="${r}" fill="${color(name)}"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="700" style="fill:light-dark(#fff,#000)">${name}</text><text x="${x}" y="${y + r + 18}" text-anchor="middle" font-size="14" font-weight="600">${money < 100 ? "" : usd(money)}</text>`;
    }
    box.innerHTML = `<svg style="height:${h}px" viewBox="0 0 ${w} ${h}" role="img" aria-label="Money moving between Kamino markets">${g}<g id="dots"></g></svg>`;
    $("#sum").textContent = usd(end ? live.pulse.volume : d.volumeSoFar);
    $("#when").textContent = end ? "moved in total" : "moved by " + day(d.date);
    range.value = String(i);
    range.setAttribute("aria-valuetext", day(d.date, true));
  };
  const step = (now: number) => {
    if (!playing || !box.isConnected) { playing = false; return; }
    const since = now - last;
    if (since > 110) {
      last = now;
      if (++i >= days.length) { playing = false; button.textContent = "Play again"; draw(); return; }
      draw();
    }
    const p = Math.min(1, since / 110), q = 1 - p, dots = document.querySelector("#dots");
    if (dots) dots.innerHTML = arcs.map(([x0, y0, cx, cy, x1, y1, v]) => `<circle cx="${q * q * x0 + 2 * q * p * cx + p * p * x1}" cy="${q * q * y0 + 2 * q * p * cy + p * p * y1}" r="${4 + 7 * Math.sqrt(Math.min(1, v / 5e6))}" fill="#fff" stroke="#111" stroke-width="1.5"/>`).join("");
    requestAnimationFrame(step);
  };
  const play = () => { if (i >= days.length) i = 0; playing = true; last = performance.now(); button.textContent = "Pause"; draw(); requestAnimationFrame(step); };
  const pause = () => { playing = false; button.textContent = "Play"; draw(); };
  button.onclick = () => (playing ? pause() : play());
  range.oninput = () => { playing = false; button.textContent = "Play"; i = Number(range.value); draw(); };
  drawOnResize(box, draw);
  draw();
  if (!still) setTimeout(() => { if (button.isConnected && !playing && i >= days.length) play(); }, 700);
}
