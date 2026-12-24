import type { Chain } from "./data.ts";
import { day, span } from "./format.ts";

/** Real time means the newest block read is no older than this, in seconds. */
const REAL_TIME = 60;
/** Answers stop counting as current after this many seconds without one. */
const LOST = 45;

export type Connection = {
  /** The indexer's position, as of its last answer. */
  chain?: Chain;
  answeredAt: number;
  /** When an answer last had a newer block than the one before. */
  movedAt: number;
  failing: boolean;
  /** When the data on the page was saved, if it isn't live. */
  snapshotAt?: number;
};
type Status = { state: "live" | "behind" | "offline"; label: string; detail: string };

/** Whether the page is real-time, in words for the badge and for the text beside the feed. */
export function statusOf({ chain, answeredAt, movedAt, failing, snapshotAt }: Connection, now: number): Status {
  const saved = snapshotAt === undefined ? "" : ` Showing ${day(snapshotAt, true)} until then.`;
  if (!chain) {
    return failing
      ? { state: "offline", label: "Snapshot", detail: `Live data can’t be reached right now, trying again.${saved}` }
      : { state: "behind", label: "Connecting", detail: "Connecting to the live data." };
  }
  if (failing && now - answeredAt > LOST) {
    return { state: "offline", label: "Reconnecting", detail: `Last update ${span(now - answeredAt)} ago. Trying again.` };
  }
  if (!chain.ready) {
    const done = (chain.block - chain.startBlock) / Math.max(1, chain.sourceBlock - chain.startBlock);
    return { state: "behind", label: `Catching up, ${Math.floor(done * 100)}%`, detail: `The indexer is still reading Solana’s history.${saved}` };
  }
  const behind = chain.blockTime === undefined ? 0 : now - chain.blockTime;
  // A visitor's clock can be off, so blocks that keep arriving count too.
  const arriving = now - movedAt < REAL_TIME && chain.sourceBlock - chain.block < 150;
  return behind <= REAL_TIME || arriving
    ? { state: "live", label: "Real-time", detail: `Following Solana block by block. Newest block read ${span(Math.min(behind, REAL_TIME))} ago.` }
    : { state: "behind", label: `${span(behind)} behind`, detail: `The newest block read is ${span(behind)} old. Numbers will catch up.` };
}
