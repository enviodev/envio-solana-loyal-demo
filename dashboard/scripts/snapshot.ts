// Saves what the page shows first to public/snapshot.json, so it opens at once
// and still has something to show when the API can't be reached.
import { writeFileSync } from "node:fs";
import { GRAPHQL_URL, HISTORY_QUERY, VAULTS_QUERY, gql } from "../src/api.ts";

const url = process.env.GRAPHQL_URL ?? GRAPHQL_URL;
const [history, vaults] = await Promise.all([
  gql<object>(HISTORY_QUERY, {}, url),
  gql<object>(VAULTS_QUERY, { like: "%", limit: 50, offset: 0 }, url),
]);
const text = JSON.stringify({ takenAt: Math.floor(Date.now() / 1000), history, vaults });
writeFileSync(new URL("../public/snapshot.json", import.meta.url), text);
console.log(`snapshot.json: ${text.length.toLocaleString("en-US")} bytes`);
