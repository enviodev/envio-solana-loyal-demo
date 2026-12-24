import { VAULT_QUERY, gql, type ActionRow, type VaultRow } from "../api.ts";
import { vaultInterest, vaultValue } from "../data.ts";
import { findForm, finder, remember, remembered } from "../find.ts";
import { $, accountUrl, day, esc, int, pct, pill, short, txUrl, usd, vaultLink } from "../format.ts";
import { live, vaultRows } from "../live.ts";

let filter = "", limit = 50;

export const vaults = () => `<section class="band red"><div><h1>Find your vault</h1><p class="lead">Paste your wallet to see what you hold, what you’ve earned and everywhere your money has been.</p>${findForm()}</div></section>
  <section class="band"><div><h2>The vault leaderboard</h2><p>${int(live.pulse.vaults)} vaults, ranked by how much money has moved through them.</p>
  <div class="btns"><input type="search" id="filter" class="btn" placeholder="Filter by part of an address" aria-label="Filter vaults by part of an address" value="${esc(filter)}"></div>
  <p class="note" id="shown" role="status" style="margin:14px 0 0">Loading…</p><div class="tall"><table class="stack board" style="margin-top:8px"><thead><tr><th>Vault</th><th class="n">Value</th><th class="n">Earned</th><th class="n">Moves</th><th class="n">Volume moved</th><th class="gap">Market</th><th>First seen</th></tr></thead><tbody id="rows"></tbody></table>
  <button class="btn on" id="more" hidden>Show more</button></div></div></section>`;

const market = (v: VaultRow) => v.currentReserve?.market;
async function drawRows() {
  const asked = filter, { rows, live: isLive } = await vaultRows(asked, limit + 1);
  if (asked !== filter || !document.querySelector("#rows")) return;
  const shown = rows.slice(0, limit), { pulse } = live;
  $("#rows").innerHTML = shown.map((v) => ({ v, value: vaultValue(pulse, v.positions) })).map(({ v, value }) => `<tr><td data-label="Vault">${vaultLink(v.id)}</td><td class="n" data-label="Value">${usd(value)}</td><td class="n" data-label="Earned">${usd(vaultInterest(pulse, v.earned, v.positions))}</td><td class="n" data-label="Moves">${int(v.rebalances)}</td><td class="n" data-label="Volume moved">${usd(Number(v.rebalanceVolume) / 1e6)}</td><td class="gap" data-label="Market">${value >= 0.01 ? pill(market(v)!) : ""}</td><td data-label="First seen">${day(v.firstSeenAt, true)}</td></tr>`).join("");
  $("#shown").textContent = !shown.length ? "No vault matches that." : isLive ? `Showing ${int(shown.length)}.` : `Live data can’t be reached right now. Showing the top ${int(shown.length)} from the last snapshot.`;
  $("#more").hidden = rows.length <= limit || !isLive;
}
export function vaultsReady() {
  finder();
  void drawRows();
  let typing = 0;
  $("#filter").oninput = (e) => {
    filter = (e.target as HTMLInputElement).value.replace(/[^1-9A-HJ-NP-Za-km-z]/g, "");
    limit = 50;
    clearTimeout(typing);
    typing = window.setTimeout(drawRows, 300);
  };
  $("#more").onclick = () => { limit += 100; void drawRows(); };
}

const vaultHead = (id: string, title: string, keep: string, nums: [value: string, label: string][]) =>
  `<p style="font-weight:500"><a href="#vaults">All vaults</a></p><h1 style="margin-top:14px">${title}</h1><p class="mono address">${esc(id)}</p>
  <div class="btns"><button class="btn on" id="keep"${keep ? "" : " disabled"}>${keep || "This is my vault"}</button><a class="btn light" href="${accountUrl(id)}">Open on Solscan</a></div>
  <div class="nums">${nums.map(([value, label]) => `<div><b>${value}</b><span>${label}</span></div>`).join("")}</div>`;
const VAULT_LABELS = ["interest earned", "moves between markets", "moved in total", "market now"];
const keepLabel = (id: string) => (remembered() === id ? "My vault, saved on this device" : "This is my vault");

export const vault = (id: string) => `<section class="band red"><div id="vault">${vaultHead(id, `Vault ${esc(short(id))}`, "", VAULT_LABELS.map((label) => ["…", label]))}</div></section>
  <section class="band"><div><h2>Everywhere this money has been</h2><p id="note" role="status">Loading…</p><div id="actions" class="tall" style="margin-top:16px"></div></div></section>`;

export async function vaultReady(id: string) {
  const PAGE = 60;
  let size = PAGE;
  const load = async () => {
    const box = document.querySelector<HTMLElement>("#vault");
    if (!box) return;
    let found: VaultRow | null, actions: ActionRow[];
    try { ({ Vault_by_pk: found, Action: actions } = await gql<{ Vault_by_pk: VaultRow | null; Action: ActionRow[] }>(VAULT_QUERY, { id, limit: size + 1 })); }
    catch { $("#note").textContent = "Live data can’t be reached right now. Reload the page in a minute to see this vault."; return; }
    if (!box.isConnected) return;
    if (!found) { $("#note").textContent = "Nothing has been deposited here yet."; return; }
    const value = vaultValue(live.pulse, found.positions), name = market(found), rate = name && live.history.rateNow(name);
    const title = value >= 0.01 ? `${usd(value)} at work${rate ? `, earning ${pct(rate)}` : ""}` : "Nothing in this vault right now";
    const nums = [usd(vaultInterest(live.pulse, found.earned, found.positions)), int(found.rebalances), usd(Number(found.rebalanceVolume) / 1e6), esc(name ?? "–")];
    box.innerHTML = vaultHead(id, title, keepLabel(id), nums.map((value, i) => [value, VAULT_LABELS[i]!]));
    $("#note").textContent = `In Earn since ${day(found.firstSeenAt, true)}.`;
    const keep = $("#keep");
    keep.onclick = () => { remember(remembered() === id ? null : id); keep.textContent = keepLabel(id); };
    $("#actions").innerHTML = `<table class="stack"><thead><tr><th>Date</th><th>What happened</th><th>Market</th><th class="n">Amount</th><th class="gap">Moved by</th><th>Transaction</th></tr></thead><tbody>${actions.slice(0, size).map((a) => `<tr><td data-label="Date">${day(a.time, true)}</td><td data-label="What happened">${a.kind === "Withdraw" ? (a.rebalance_id ? "Moved out" : "Withdrawal") : a.rebalance_id ? "Moved in" : "Deposit"}</td><td data-label="Market">${pill(a.reserve.market)}</td><td class="n" data-label="Amount">$${(Number(a.amount) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td><td class="gap" data-label="Moved by">${a.initiator === "User" ? "Owner" : "Loyal"}</td><td data-label="Transaction"><a class="mono" href="${txUrl(a.signature)}">${esc(short(a.signature))}</a></td></tr>`).join("")}</tbody></table>${actions.length > size ? `<button class="btn on" id="older" style="margin-top:18px">Show older moves</button>` : ""}`;
    const older = document.querySelector<HTMLElement>("#older");
    if (older) older.onclick = () => { size += 5 * PAGE; void load(); };
  };
  await load();
}
