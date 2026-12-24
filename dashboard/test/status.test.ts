import assert from "node:assert/strict";
import { test } from "node:test";
import type { Connection } from "../src/status.ts";
import { statusOf } from "../src/status.ts";

const NOW = 1_798_000_000;
const chain = { startBlock: 1_000, block: 11_000, blockTime: NOW - 5, sourceBlock: 11_000, ready: true, calls: 1 };
const live: Connection = { chain, answeredAt: NOW - 3, movedAt: NOW - 3, failing: false };
const DEC_24 = 1_798_070_400;

const cases: [name: string, connection: Connection, state: string, label: string][] = [
  ["the newest block is seconds old", live, "live", "Real-time"],
  ["one request failed a moment ago", { ...live, failing: true }, "live", "Real-time"],
  ["no answer for a minute", { ...live, failing: true, answeredAt: NOW - 60 }, "offline", "Reconnecting"],
  ["blocks stopped five minutes ago", { ...live, chain: { ...chain, blockTime: NOW - 300 }, movedAt: NOW - 290 }, "behind", "5 min behind"],
  ["blocks arrive, and the visitor's clock is an hour fast", { ...live, chain: { ...chain, blockTime: NOW - 3_600 } }, "live", "Real-time"],
  ["blocks arrive, but far from the newest", { ...live, chain: { ...chain, blockTime: NOW - 3_600, sourceBlock: 20_000 } }, "behind", "1 h behind"],
  ["history is a quarter read", { ...live, chain: { ...chain, ready: false, block: 3_500 }, snapshotAt: DEC_24 }, "behind", "Catching up, 25%"],
  ["nothing has answered yet", { answeredAt: 0, movedAt: 0, failing: false }, "behind", "Connecting"],
  ["the API can't be reached", { answeredAt: 0, movedAt: 0, failing: true, snapshotAt: DEC_24 }, "offline", "Snapshot"],
];
for (const [name, connection, state, label] of cases) {
  test(`${label} when ${name}`, () => {
    const status = statusOf(connection, NOW);
    assert.deepEqual({ state: status.state, label: status.label }, { state, label });
  });
}

test("says how old the data on the page is when it isn't live", () => {
  const { detail } = statusOf({ answeredAt: 0, movedAt: 0, failing: true, snapshotAt: DEC_24 }, NOW);
  assert.equal(detail, "Live data can’t be reached right now, trying again. Showing Dec 24, 2026 until then.");
});
