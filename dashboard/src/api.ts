/** The indexer's GraphQL API on Envio Cloud. Each deployment has its own URL. */
export const GRAPHQL_URL: string = import.meta.env?.VITE_GRAPHQL_URL ?? "https://indexer.dev.hyperindex.xyz/0076a21/v1/graphql";

export async function gql<T>(query: string, variables: Record<string, unknown> = {}, url = GRAPHQL_URL): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`The API answered with HTTP ${response.status}`);
  const body = await response.json();
  if (body.errors) throw new Error(body.errors.map((e: { message: string }) => e.message).join("; "));
  return body.data as T;
}

/** Amounts are base units with six decimals, sent as strings. */
type Units = string;

export type PulseData = {
  _meta: { startBlock: number; progressBlock: number; progressBlockTime: string | null; sourceBlock: number; isReady: boolean; eventsProcessed: number }[];
  Protocol: { vaults: number; rebalances: number; rebalanceVolume: Units }[];
  Reserve: { id: string; market: string; stablecoin: string; exchangeRate: number; loyalPrincipal: Units; loyalCollateral: Units }[];
  Pool: { id: string; name: string; value: Units }[];
  moves: MoveRow[];
  flows: { id: string; vault_id: string; reserve_id: string; kind: "Deposit" | "Withdraw"; amount: Units; time: number; slot: number; signature: string }[];
  poolFlows: { id: string; pool_id: string; kind: "Deposit" | "Withdraw"; amount: Units; time: number; slot: number; signature: string }[];
};
type MoveRow = { id: string; vault_id: string; from_id: string; to_id: string; amount: Units; time: number; slot: number; signature: string };
export type HistoryData = PulseData & {
  ReserveDay: { reserve_id: string; date: number; exchangeRate: number; exchangeRateAt: number; loyalCollateral: Units }[];
  PoolDay: { pool_id: string; date: number; sharePrice: number }[];
  RouteDay: { date: number; from_id: string; to_id: string; rebalances: number; volume: Units }[];
  ActivityHour: { weekday: number; hour: number; rebalances: number }[];
  biggest: MoveRow[];
  busiest: { id: string; rebalances: number }[];
};
export type VaultRow = {
  id: string; firstSeenAt: number; earned: Units; rebalances: number; rebalanceVolume: Units;
  currentReserve: { market: string } | null;
  positions: { reserve_id: string; principal: Units; collateral: Units }[];
};
export type ActionRow = {
  id: string; time: number; kind: "Deposit" | "Withdraw"; initiator: "Automation" | "User"; amount: Units; signature: string;
  rebalance_id: string | null; reserve: { market: string };
};

const MOVE = "id vault_id from_id to_id amount time slot signature";
/** What changes as blocks land. Asked for every few seconds, in one small request. */
const PULSE = /* GraphQL */ `
  _meta { startBlock progressBlock progressBlockTime sourceBlock isReady eventsProcessed }
  Protocol { vaults rebalances rebalanceVolume }
  Reserve(order_by: { id: asc }) { id market stablecoin exchangeRate loyalPrincipal loyalCollateral }
  Pool(order_by: { value: desc }) { id name value }
  moves: Rebalance(where: { amount: { _gte: "1000000" } }, order_by: { time: desc }, limit: 10) { ${MOVE} }
  flows: Action(where: { rebalance_id: { _is_null: true }, amount: { _gte: "1000000" } }, order_by: { time: desc }, limit: 10) {
    id vault_id reserve_id kind amount time slot signature
  }
  poolFlows: PoolAction(where: { amount: { _gte: "1000000" } }, order_by: { time: desc }, limit: 5) { id pool_id kind amount time slot signature }
`;
export const PULSE_QUERY = `query Pulse { ${PULSE} }`;
/** Envio Cloud answers with 1,000 rows at most, and these tables grow every day. */
const PAGE = 1_000;
const DAILY = {
  ReserveDay: "reserve_id date exchangeRate exchangeRateAt loyalCollateral",
  PoolDay: "pool_id date sharePrice",
  RouteDay: "date from_id to_id rebalances volume",
};
const dailyPage = (table: keyof typeof DAILY, offset = 0) =>
  `${table}(order_by: [{ date: asc }, { id: asc }], limit: ${PAGE}, offset: ${offset}) { ${DAILY[table]} }`;

const HISTORY = /* GraphQL */ `
  query History {
    ${PULSE}
    ${dailyPage("ReserveDay")}
    ${dailyPage("PoolDay")}
    ${dailyPage("RouteDay")}
    ActivityHour { weekday hour rebalances }
    biggest: Rebalance(order_by: { amount: desc }, limit: 5) { ${MOVE} }
    busiest: Vault(order_by: { rebalances: desc }, limit: 5) { id rebalances }
  }
`;

/** Everything behind the charts, however many pages it takes. */
export async function fetchHistory(url = GRAPHQL_URL): Promise<HistoryData> {
  const data = await gql<HistoryData>(HISTORY, {}, url);
  await Promise.all((Object.keys(DAILY) as (keyof typeof DAILY)[]).map(async (table) => {
    const rows: unknown[] = data[table];
    for (let last = rows.length; last === PAGE;) {
      const page = (await gql<Record<string, unknown[]>>(`query More { ${dailyPage(table, rows.length)} }`, {}, url))[table]!;
      rows.push(...page);
      last = page.length;
    }
  }));
  return data;
}

const VAULT = "id firstSeenAt earned rebalances rebalanceVolume currentReserve { market } positions { reserve_id principal collateral }";
export const VAULTS_QUERY = /* GraphQL */ `
  query Vaults($like: String!, $limit: Int!) {
    Vault(where: { id: { _ilike: $like } }, order_by: [{ rebalanceVolume: desc }, { id: asc }], limit: $limit) { ${VAULT} }
  }
`;
export const VAULT_QUERY = /* GraphQL */ `
  query Vault($id: String!, $limit: Int!) {
    Vault_by_pk(id: $id) { ${VAULT} }
    Action(where: { vault_id: { _eq: $id } }, order_by: [{ slot: desc }, { id: desc }], limit: $limit) {
      id time kind initiator amount signature rebalance_id reserve { market }
    }
  }
`;
/** Finds a vault by its own address or by a hash of the wallet that owns it. */
export const FIND_QUERY = /* GraphQL */ `
  query Find($address: String!, $walletHash: String!) {
    Vault_by_pk(id: $address) { id }
    VaultOwner(where: { walletHash: { _eq: $walletHash } }) { id }
  }
`;
