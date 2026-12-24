import { VAULT_QUERY, gql, type ActionRow, type VaultRow } from "../api.ts";
import { vaultInterest, vaultValue } from "../data.ts";
import { findForm, finder, remember, remembered } from "../find.ts";
import { $, accountUrl, day, esc, int, pct, pill, short, txUrl, usd, vaultLink } from "../format.ts";
import { live, vaultRows } from "../live.ts";

let filter = "", limit = 50;

export const vaults = () => `<section class="band red"><div><h1>Find your vault</h1><p class="lead">Paste your wallet to see what you hold, what you’ve earned and everywhere your money has been.</p>${findForm()}</div></section>
  <section class="band"><div><h2>The vault leaderboard</h2><p>${int(live.pulse.vaults)} vaults, ranked by how much money has moved through them.</p>
  <div class="btns"><input type="search" id="filter" class="btn" placeholder="Filter by part of an address" aria-label="Filter vaults by part of an address" value="${esc(filter)}"></div>
  <table class="stack" style="margin-top:18px"><thead><tr><th>Vault</th><th class="n">Value</th><th class="n">Earned</th><th class="n">Moves</th><th class="n">Volume moved</th><th class="gap">Market</th><th>First seen</th></tr></thead><tbody id="rows"></tbody></table>
  <p class="note" id="shown" role="status" style="margin:16px 0">Loading…</p><button class="btn on" id="more" hidden>Show more</button></div></section>`;

const market = (v: VaultRow) => v.currentReserve?.market.name;
async function drawRows() {
  const asked = filter, { rows, live: isLive } = await vaultRows(asked, limit + 1);
  if (asked !== filter || !document.querySelector("#rows")) return;
  const shown = rows.slice(0, limit), { pulse } = live;
  $("#rows").innerHTML = shown.map((v) => `<tr><td data-label="Vault">${vaultLink(v.id)}</td><td class="n" data-label="Value">${usd(vaultValue(pulse, v.positions))}</td><td class="n" data-label="Earned">${usd(vaultInterest(pulse, v.earned, v.positions))}</td><td class="n" data-label="Moves">${int(v.rebalances)}</td><td class="n" data-label="Volume moved">${usd(Number(v.rebalanceVolume) / 1e6)}</td><td class="gap" data-label="Market">${market(v) ? pill(market(v)!) : ""}</td><td data-label="First seen">${day(v.firstSeenAt, true)}</td></tr>`).join("");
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

export const vault = (id: string) => `<section class="band red" id="vault"><div><p style="font-weight:500"><a href="#vaults">All vaults</a></p><h1 style="margin-top:14px">Vault ${esc(short(id))}</h1><p class="mono address">${esc(id)}</p><p role="status">Loading…</p></div></section>
  <section class="band"><div><h2>Everywhere this money has been</h2><div id="actions" style="margin-top:16px"></div></div></section>`;

export async function vaultReady(id: string) {
  const PAGE = 60;
  let size = PAGE;
  const load = async () => {
    const box = document.querySelector<HTMLElement>("#vault>div");
    if (!box) return;
    let found: VaultRow | null, actions: ActionRow[];
    try { ({ Vault_by_pk: found, Action: actions } = await gql<{ Vault_by_pk: VaultRow | null; Action: ActionRow[] }>(VAULT_QUERY, { id, limit: size + 1 })); }
    catch { box.querySelector("[role=status]")!.textContent = "Live data can’t be reached right now. Reload the page in a minute to see this vault."; return; }
    if (!box.isConnected) return;
    if (!found) { box.querySelector("[role=status]")!.innerHTML = `Nothing has been deposited here yet.`; return; }
    const value = vaultValue(live.pulse, found.positions), name = market(found), rate = name && live.history.rateNow(name);
    box.innerHTML = `<p style="font-weight:500"><a href="#vaults">All vaults</a></p><h1 style="margin-top:14px">${value >= 0.01 ? `${usd(value)} at work${rate ? `, earning ${pct(rate)}` : ""}` : "Nothing in this vault right now"}</h1>
      <p class="mono address">${esc(id)}</p>
      <div class="btns"><button class="btn on" id="keep"></button><a class="btn light" href="${accountUrl(id)}">Open on Solscan</a></div>
      <div class="nums"><div><b>${usd(vaultInterest(live.pulse, found.earned, found.positions))}</b><span>interest earned</span></div><div><b>${int(found.rebalances)}</b><span>moves between markets</span></div><div><b>${usd(Number(found.rebalanceVolume) / 1e6)}</b><span>moved in total</span></div><div><b>${esc(name ?? "–")}</b><span>market now, in Earn since ${day(found.firstSeenAt)}</span></div></div>`;
    const keep = $("#keep"), label = () => { keep.textContent = remembered() === id ? "My vault, saved on this device" : "This is my vault"; };
    keep.onclick = () => { remember(remembered() === id ? null : id); label(); };
    label();
    $("#actions").innerHTML = `<table class="stack"><thead><tr><th>Date</th><th>What happened</th><th>Market</th><th class="n">Amount</th><th class="gap">Moved by</th><th>Transaction</th></tr></thead><tbody>${actions.slice(0, size).map((a) => `<tr><td data-label="Date">${day(a.time, true)}</td><td data-label="What happened">${a.kind === "Withdraw" ? (a.rebalance_id ? "Moved out" : "Withdrawal") : a.rebalance_id ? "Moved in" : "Deposit"}</td><td data-label="Market">${pill(a.reserve.market.name)}</td><td class="n" data-label="Amount">$${(Number(a.liquidity) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td><td class="gap" data-label="Moved by">${a.initiator === "User" ? "Owner" : "Loyal"}</td><td data-label="Transaction"><a class="mono" href="${txUrl(a.signature)}">${esc(short(a.signature))}</a></td></tr>`).join("")}</tbody></table>${actions.length > size ? `<button class="btn on" id="older" style="margin-top:18px">Show older moves</button>` : ""}`;
    const older = document.querySelector<HTMLElement>("#older");
    if (older) older.onclick = () => { size += 5 * PAGE; void load(); };
  };
  await load();
}
