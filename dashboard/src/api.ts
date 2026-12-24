/** The indexer's GraphQL API on Envio Cloud. Each deployment has its own URL. */
export const GRAPHQL_URL: string = import.meta.env?.VITE_GRAPHQL_URL ?? "https://indexer.dev.hyperindex.xyz/REPLACE_ME/v1/graphql";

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
  Protocol: { vaults: number; activeVaults: number; earningVaults: number; earned: Units; rebalances: number; optimizationVolume: Units }[];
  Reserve: { id: string; name: string; market: { name: string }; exchangeRate: number; loyalPrincipal: Units; loyalCollateral: Units }[];
  Pool: { id: string; name: string; value: Units; earned: Units }[];
  moves: MoveRow[];
  flows: { id: string; vault_id: string; reserve_id: string; kind: "Deposit" | "Withdraw"; liquidity: Units; time: number; slot: number; signature: string }[];
  poolFlows: { id: string; pool_id: string; kind: "Deposit" | "Withdraw"; amount: Units; time: number; slot: number; signature: string }[];
};
export type MoveRow = { id: string; vault_id: string; from_id: string; to_id: string; amount: Units; time: number; slot: number; signature: string };
export type HistoryData = PulseData & {
  DailyStats: { date: number; rebalances: number; optimizationVolume: Units; cumulativeOptimizationVolume: Units; netPrincipal: Units }[];
  ReserveDay: { reserve_id: string; date: number; closeRate: number; closeAt: number; loyalDepositVolume: Units; loyalWithdrawalVolume: Units }[];
  PoolDay: { pool_id: string; date: number; value: Units; sharePrice: number }[];
  RouteDay: { date: number; from_id: string; to_id: string; rebalances: number; volume: Units }[];
  ActivityHour: { weekday: number; hour: number; rebalances: number }[];
  biggest: MoveRow[];
  busiest: { id: string; rebalances: number }[];
};
export type VaultRow = {
  id: string; firstSeenAt: number; earned: Units; rebalances: number; rebalanceVolume: Units;
  currentReserve: { market: { name: string } } | null;
  positions: { reserve_id: string; principal: Units; collateral: Units }[];
};
export type ActionRow = {
  id: string; time: number; kind: "Deposit" | "Withdraw"; initiator: "Automation" | "User"; liquidity: Units; signature: string;
  rebalance_id: string | null; reserve: { market: { name: string } };
};

const MOVE = "id vault_id from_id to_id amount time slot signature";
/** What changes as blocks land. Asked for every few seconds, in one small request. */
const PULSE = /* GraphQL */ `
  _meta { startBlock progressBlock progressBlockTime sourceBlock isReady eventsProcessed }
  Protocol { vaults activeVaults earningVaults earned rebalances optimizationVolume }
  Reserve(order_by: { id: asc }) { id name market { name } exchangeRate loyalPrincipal loyalCollateral }
  Pool(order_by: { value: desc }) { id name value earned }
  moves: Rebalance(where: { amount: { _gte: "1000000" } }, order_by: { time: desc }, limit: 10) { ${MOVE} }
  flows: Action(where: { rebalance_id: { _is_null: true }, liquidity: { _gte: "1000000" } }, order_by: { time: desc }, limit: 10) {
    id vault_id reserve_id kind liquidity time slot signature
  }
  poolFlows: PoolAction(where: { amount: { _gte: "1000000" } }, order_by: { time: desc }, limit: 5) { id pool_id kind amount time slot signature }
`;
export const PULSE_QUERY = `query Pulse { ${PULSE} }`;
export const HISTORY_QUERY = /* GraphQL */ `
  query History {
    ${PULSE}
    DailyStats(order_by: { date: asc }) { date rebalances optimizationVolume cumulativeOptimizationVolume netPrincipal }
    ReserveDay(order_by: { date: asc }) { reserve_id date closeRate closeAt loyalDepositVolume loyalWithdrawalVolume }
    PoolDay(order_by: { date: asc }) { pool_id date value sharePrice }
    RouteDay(order_by: { date: asc }) { date from_id to_id rebalances volume }
    ActivityHour { weekday hour rebalances }
    biggest: Rebalance(order_by: { amount: desc }, limit: 5) { ${MOVE} }
    busiest: Vault(order_by: { rebalances: desc }, limit: 5) { id rebalances }
  }
`;

const VAULT = "id firstSeenAt earned rebalances rebalanceVolume currentReserve { market { name } } positions { reserve_id principal collateral }";
export const VAULTS_QUERY = /* GraphQL */ `
  query Vaults($like: String!, $limit: Int!, $offset: Int!) {
    Vault(where: { id: { _ilike: $like } }, order_by: [{ rebalanceVolume: desc }, { id: asc }], limit: $limit, offset: $offset) { ${VAULT} }
  }
`;
export const VAULT_QUERY = /* GraphQL */ `
  query Vault($id: String!, $limit: Int!) {
    Vault_by_pk(id: $id) { ${VAULT} }
    Action(where: { vault_id: { _eq: $id } }, order_by: [{ slot: desc }, { id: desc }], limit: $limit) {
      id time kind initiator liquidity signature rebalance_id reserve { market { name } }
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
