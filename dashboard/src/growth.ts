import { day, esc, pct } from "./format.ts";
import { still } from "./charts.ts";
import type { History } from "./data.ts";

const HEIGHT = 330, FOOT = 26, HEAD = 34;
const gain = (value: number) => `${value < 0 ? "−" : "+"}${pct(Math.abs(value))}`;

/** What a vault's deposit has gained, over what the same money would have in Kamino Main. */
export function growth(el: HTMLElement, pool: History["pools"][number], caption: HTMLElement, animate: boolean) {
  const { grown } = pool, first = grown[0]!, last = grown.at(-1)!, rest = caption.innerHTML;
  const values = grown.flatMap((d) => [d.vault, d.main]), top = Math.max(...values), low = Math.min(0, ...values);
  let width = 0, X = (_: number) => 0;
  const Y = (v: number) => HEIGHT - FOOT - ((v - low) / (top - low)) * (HEIGHT - FOOT - HEAD);
  const draw = () => {
    if (width === el.clientWidth) return;
    width = el.clientWidth;
    X = (date) => ((date - first.date) / (last.date - first.date)) * (width - 8);
    const line = (key: "vault" | "main") => grown.map((d) => `${X(d.date).toFixed(1)} ${Y(d[key]).toFixed(1)}`).join("L");
    const area = (key: "vault" | "main") => `M0 ${Y(low)}L${line(key)}V${Y(low)}Z`;
    const months = grown.filter((d) => new Date(d.date * 1000).getUTCDate() === 1).map((d) => `<text class="ax" x="${X(d.date)}" y="${HEIGHT - 4}">${day(d.date).split(" ")[0]}</text>`).join("");
    const tip = `cx="${X(last.date)}" cy="${Y(last.vault)}"`;
    el.innerHTML = `<svg viewBox="0 0 ${width} ${HEIGHT}" height="${HEIGHT}" role="img" aria-label="${esc(pool.name)} gained ${pct(last.vault)} since ${day(first.date)}, Kamino Main ${pct(last.main)}">
      <path d="${area("vault")}" fill="var(--red)"/><path d="${area("main")}" fill="var(--main)"/><path d="M${line("vault")}" fill="none" stroke="var(--red)" stroke-width="3" stroke-linejoin="round"/>
      <circle class="ping" ${tip} r="6"/><circle ${tip} r="5" fill="var(--red)"/>
      <text class="on-card" x="${X(last.date) - 14}" y="${Y(last.vault) - 14}" text-anchor="end">${esc(pool.name)} ${gain(last.vault)}</text>
      <text class="on-main" x="${width - 22}" y="${Y(low) - 14}" text-anchor="end">Kamino Main ${gain(last.main)}</text>${months}<path class="hair" stroke="var(--mute)" d=""/></svg>`;
  };
  el.classList.toggle("reveal", animate && !still);
  draw();
  const resized = new ResizeObserver(draw);
  resized.observe(el);
  el.onpointermove = (e) => {
    const x = e.clientX - el.getBoundingClientRect().left;
    const d = grown.reduce((a, b) => (Math.abs(X(b.date) - x) < Math.abs(X(a.date) - x) ? b : a));
    el.querySelector(".hair")!.setAttribute("d", `M${X(d.date)} ${HEAD}V${HEIGHT - FOOT}`);
    caption.textContent = `By ${day(d.date)}: ${pool.name} ${gain(d.vault)}, Kamino Main ${gain(d.main)}.`;
  };
  el.onpointerleave = () => { el.querySelector(".hair")!.setAttribute("d", ""); caption.innerHTML = rest; };
  return () => resized.disconnect();
}
