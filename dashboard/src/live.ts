import { HISTORY_QUERY, PULSE_QUERY, VAULTS_QUERY, gql, type HistoryData, type PulseData, type VaultRow } from "./api.ts";
import { readHistory, readPulse, type History, type Pulse } from "./data.ts";
import { day, span } from "./format.ts";

const POLL_MS = 10_000;
/** How long the page waits for live data before it opens on the snapshot. */
const PATIENCE_MS = 2_500;
/** A page's charts are asked for again at most this often. */
const HISTORY_MS = 60_000;
/** Real time means the newest block read is no older than this. */
const REAL_TIME_SECONDS = 60;

export const live: { pulse: Pulse; history: History; readAt: number } = {} as never;
/** The leaderboard as of the snapshot, for when the API can't be reached. */
export let snapshotVaults: VaultRow[] = [];

let source: "snapshot" | "api" = "snapshot";
let failing = false;
let takenAt = 0;
let movedAt = 0;
let historyAt = 0;
export const isLive = () => source === "api";
const listeners: (() => void)[] = [];
export const onPulse = (listener: () => void) => listeners.push(listener);

/** Whether the page is real-time, in words for the badge and for its tooltip. */
export function status(): { state: "live" | "behind" | "offline"; label: string; detail: string } {
  if (source === "snapshot") {
    return failing
      ? { state: "offline", label: "Snapshot", detail: `Live data can’t be reached right now. Showing ${day(takenAt, true)}, and trying again.` }
      : { state: "behind", label: "Connecting", detail: "Connecting to the live data." };
  }
  const { chain } = live.pulse, now = Date.now() / 1000;
  if (failing && now - live.readAt > 45) return { state: "offline", label: "Reconnecting", detail: `Last update ${span(now - live.readAt)} ago. Trying again.` };
  if (!chain.ready) {
    const done = (chain.block - chain.startBlock) / Math.max(1, chain.sourceBlock - chain.startBlock);
    return { state: "behind", label: `Catching up, ${Math.floor(done * 100)}%`, detail: "The indexer is still reading Solana’s history. Numbers grow until it reaches the latest block." };
  }
  const behind = chain.blockTime === undefined ? 0 : now - chain.blockTime;
  // A visitor's clock can be off, so blocks that keep arriving count too.
  const arriving = now - movedAt < REAL_TIME_SECONDS && chain.sourceBlock - chain.block < 150;
  return behind <= REAL_TIME_SECONDS || arriving
    ? { state: "live", label: "Real-time", detail: `Following Solana block by block. Newest block read ${span(Math.min(behind, REAL_TIME_SECONDS))} ago.` }
    : { state: "behind", label: `${span(behind)} behind`, detail: `The newest block read is ${span(behind)} old. Numbers will catch up.` };
}

function accept(pulse: Pulse) {
  const now = Date.now() / 1000;
  // The first answer doesn't show yet that blocks are arriving.
  if (source === "api" && pulse.chain.block > live.pulse.chain.block) movedAt = now;
  live.pulse = pulse;
  live.readAt = now;
  source = "api";
  failing = false;
}

async function poll() {
  const due = Date.now() - historyAt > HISTORY_MS;
  // New charts only when something moved since the last ones.
  const full = source === "snapshot" || (due && live.pulse.moves !== live.history.pulse.moves);
  if (full) {
    const history = readHistory(await gql<HistoryData>(HISTORY_QUERY));
    live.history = history;
    historyAt = Date.now();
    accept(history.pulse);
  } else accept(readPulse(await gql<PulseData>(PULSE_QUERY)));
}

/** Keeps up with the API while the tab is visible. Resolves with the first live
 * answer, or with the snapshot when that takes too long. */
export async function start() {
  const snapshot = (await fetch(`${import.meta.env.BASE_URL}snapshot.json`).then((r) => r.json())) as { takenAt: number; history: HistoryData; vaults: { Vault: VaultRow[] } };
  live.history = readHistory(snapshot.history);
  live.pulse = live.history.pulse;
  takenAt = snapshot.takenAt;
  snapshotVaults = snapshot.vaults.Vault;
  let failures = 0, timer = 0;
  const tick = async () => {
    clearTimeout(timer);
    if (document.hidden) return;
    try { await poll(); failures = 0; }
    catch (error) { failing = true; failures++; console.warn("Live data:", error); }
    for (const listener of listeners) listener();
    // Ease off when the API is down or busy.
    timer = window.setTimeout(tick, Math.min(120_000, POLL_MS * 2 ** failures));
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void tick(); });
  await Promise.race([tick(), new Promise((resolve) => setTimeout(resolve, PATIENCE_MS))]);
}

export async function vaultRows(filter: string, limit: number): Promise<{ rows: VaultRow[]; live: boolean }> {
  try {
    const { Vault } = await gql<{ Vault: VaultRow[] }>(VAULTS_QUERY, { like: `%${filter}%`, limit, offset: 0 });
    return { rows: Vault, live: true };
  } catch {
    return { rows: snapshotVaults.filter((v) => v.id.toLowerCase().includes(filter.toLowerCase())).slice(0, limit), live: false };
  }
}
