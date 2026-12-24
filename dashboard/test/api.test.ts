import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchHistory } from "../src/api.ts";

test("reads the whole history from an API that answers with 1,000 rows at most", async (t) => {
  const stored: Record<string, number> = { ReserveDay: 2_345, PoolDay: 1_000, RouteDay: 12 };
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { query } = JSON.parse(init.body as string) as { query: string };
    const data = Object.fromEntries(Object.entries(stored).filter(([table]) => query.includes(table)).map(([table, count]) => {
      const offset = Number(query.match(new RegExp(`${table}\\([^)]*offset: (\\d+)`))?.[1] ?? 0);
      return [table, Array.from({ length: Math.min(1_000, Math.max(0, count - offset)) }, (_, i) => offset + i)];
    }));
    return Response.json({ data });
  });
  const { ReserveDay, PoolDay, RouteDay } = await fetchHistory();
  assert.deepEqual({ ReserveDay, PoolDay, RouteDay }, Object.fromEntries(Object.entries(stored).map(([table, count]) => [table, Array.from({ length: count }, (_, i) => i)])));
});
