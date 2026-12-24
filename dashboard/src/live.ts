import { PULSE_QUERY, VAULTS_QUERY, fetchHistory, gql, type HistoryData, type PulseData, type VaultRow } from "./api.ts";
import { readChain, readHistory, readPulse, type History, type Pulse } from "./data.ts";
import { statusOf, type Connection } from "./status.ts";

const POLL_MS = 10_000;
/** The charts change slowly, so they are asked for again this often. */
const HISTORY_MS = 600_000;
/** How long the page waits for live data before it opens on the snapshot. */
const PATIENCE_MS = 1_200;

/** What the page shows. */
export const live = {} as { pulse: Pulse; history: History };
const connection: Connection = { answeredAt: 0, movedAt: 0, failing: false };
let source: "none" | "snapshot" | "api" = "none";
export const isLive = () => source === "api";
export const status = () => statusOf(connection, Date.now() / 1000);

const listeners: (() => void)[] = [];
export const onPulse = (listener: () => void) => listeners.push(listener);

type Snapshot = { takenAt: number; history: HistoryData; vaults: { Vault: VaultRow[] } };
let request: Promise<Snapshot> | undefined;
/** The data saved with the page, fetched only when the API doesn't answer. */
const snapshot = (): Promise<Snapshot> => (request ??= fetch(`${import.meta.env.BASE_URL}snapshot.json`).then((r) => r.json()));

function show(history: History, from: "snapshot" | "api") {
  live.history = history;
  live.pulse = history.pulse;
  source = from;
}

let historyAt = 0;
async function poll() {
  const known = connection.chain;
  const full = !known || (known.ready && (!isLive() || Date.now() - historyAt > HISTORY_MS));
  const history = full ? await fetchHistory() : undefined, data = history ?? (await gql<PulseData>(PULSE_QUERY));
  const chain = readChain(data), now = Date.now() / 1000;
  if (known && chain.block > known.block) connection.movedAt = now;
  Object.assign(connection, { chain, answeredAt: now, failing: false });
  // Half a history would show wrong totals, so the snapshot stays until all of it is in.
  if (!chain.ready) return;
  if (history) {
    show(readHistory(history), "api");
    connection.snapshotAt = undefined;
    historyAt = Date.now();
  } else if (isLive()) live.pulse = readPulse(data);
}

let failures = 0, timer = 0;
async function tick() {
  if (document.hidden) return;
  try { await poll(); failures = 0; }
  catch (error) { connection.failing = true; failures++; console.warn("Live data:", error); }
  for (const listener of listeners) listener();
  clearTimeout(timer);
  // Ease off when the API is down or busy.
  timer = window.setTimeout(tick, Math.min(120_000, POLL_MS * 2 ** failures));
}

/** Resolves once there is something to show: live data, or the snapshot when
 * that takes too long. Then keeps up with the API while the tab is visible. */
export async function start() {
  document.addEventListener("visibilitychange", tick);
  await Promise.race([tick(), new Promise((resolve) => setTimeout(resolve, PATIENCE_MS))]);
  if (isLive()) return;
  const { takenAt, history } = await snapshot();
  // Live data can have arrived in the meantime.
  if (isLive()) return;
  connection.snapshotAt = takenAt;
  show(readHistory(history), "snapshot");
}

/** The leaderboard: from the API, or the top of it as of the snapshot. */
export async function vaultRows(filter: string, limit: number): Promise<{ rows: VaultRow[]; live: boolean }> {
  if (connection.chain?.ready !== false) {
    try {
      const { Vault } = await gql<{ Vault: VaultRow[] }>(VAULTS_QUERY, { like: `%${filter}%`, limit });
      return { rows: Vault, live: true };
    } catch { /* The snapshot has the top of the list. */ }
  }
  const { vaults } = await snapshot();
  return { rows: vaults.Vault.filter((v) => v.id.toLowerCase().includes(filter.toLowerCase())).slice(0, limit), live: false };
}
