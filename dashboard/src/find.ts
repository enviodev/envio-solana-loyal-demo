import { FIND_QUERY, gql } from "./api.ts";
import { $, esc, short } from "./format.ts";

const KEY = "loyal-vault";
export const remembered = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const remember = (id: string | null) => { try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY); } catch { /* private browsing */ } };

/** Vaults for a vault address, or for the wallet that owns them. The API knows wallets by hash only. */
async function vaultsOf(address: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address));
  const walletHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const found = await gql<{ Vault_by_pk: { id: string } | null; VaultOwner: { id: string }[] }>(FIND_QUERY, { address, walletHash });
  return found.Vault_by_pk ? [address] : found.VaultOwner.map((o) => o.id);
}

export const findForm = () => `<form class="find" id="find"><input id="who" name="who" autocomplete="off" spellcheck="false" placeholder="Your wallet or vault address" aria-label="Your wallet or vault address"><button class="btn">Find my vault</button></form><p class="said" id="said" role="status">${remembered() ? `<a href="#vault-${esc(remembered())}">Back to my vault</a>` : "Read only. Nothing to connect or sign."}</p>`;

export function finder() {
  $("#find").onsubmit = async (event) => {
    event.preventDefault();
    const address = $<HTMLInputElement>("#who").value.trim(), said = $("#said");
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) { said.textContent = "That isn’t a full Solana address. Paste the whole thing, 32 to 44 characters."; return; }
    said.textContent = "Looking…";
    try {
      const found = await vaultsOf(address);
      if (found.length === 1) { location.hash = "vault-" + found[0]; return; }
      said.innerHTML = found.length ? `${found.length} vaults: ` + found.map((id) => `<a href="#vault-${esc(id)}">${esc(short(id))}</a>`).join(", ") : "No Earn vault for this address yet.";
    } catch { said.textContent = "Live data can’t be reached right now. Try again in a minute."; }
  };
}
