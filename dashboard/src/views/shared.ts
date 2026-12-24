import { int, usd } from "../format.ts";
import { live } from "../live.ts";
import { still } from "../charts.ts";
import type { Pulse } from "../data.ts";

/** Numbers that follow the chain wherever they stand on the page. */
const LIVE = {
  total: [(p: Pulse) => p.total, usd],
  earn: [(p: Pulse) => p.earn, usd],
  moves: [(p: Pulse) => p.moves, int],
  vaults: [(p: Pulse) => p.vaults, int],
  volume: [(p: Pulse) => p.volume, usd],
  interest: [(p: Pulse) => p.interest, usd],
  earningVaults: [(p: Pulse) => p.earningVaults, int],
} as const;
export const liveNumber = (name: keyof typeof LIVE) => `<b data-live="${name}">${LIVE[name][1](LIVE[name][0](live.pulse))}</b>`;
export const refreshNumbers = () => {
  for (const el of document.querySelectorAll<HTMLElement>("[data-live]")) {
    const [read, format] = LIVE[el.dataset.live as keyof typeof LIVE], text = format(read(live.pulse));
    if (el.textContent === text) continue;
    el.textContent = text;
    if (!still) el.animate([{ opacity: 0.35 }, { opacity: 1 }], 700);
  }
};
/** Live numbers roll up to their value once, when a view opens. */
export function rollUp() {
  if (still) return;
  const all = [...document.querySelectorAll<HTMLElement>("[data-live]")].map((el) => ({ el, entry: LIVE[el.dataset.live as keyof typeof LIVE] }));
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / 1100), q = 1 - (1 - p) ** 3;
    for (const { el, entry } of all) el.textContent = entry[1](entry[0](live.pulse) * q);
    if (p < 1 && all[0]?.el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
