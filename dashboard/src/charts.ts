import type { Point } from "./data.ts";
import { DAY, day, esc } from "./format.ts";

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
  el.style.minHeight = `${height}px`;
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
