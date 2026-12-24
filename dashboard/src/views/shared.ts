import { int, usd } from "../format.ts";
import { live } from "../live.ts";
import { still } from "../charts.ts";
import type { Pulse } from "../data.ts";

/** Numbers that follow the chain wherever they stand on the page. */
const LIVE = {
  moves: [(p: Pulse) => p.moves, int],
  vaults: [(p: Pulse) => p.vaults, int],
  volume: [(p: Pulse) => p.volume, usd],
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
