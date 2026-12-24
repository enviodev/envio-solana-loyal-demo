import "./style.css";
import { stopCharts, stopMoneyMap } from "./charts.ts";
import { $ } from "./format.ts";
import { isLive, onPulse, start, status } from "./live.ts";
import { snippets } from "./snippets.ts";
import { built } from "./views/built.ts";
import { overview, overviewReady } from "./views/overview.ts";
import { records, recordsReady } from "./views/records.ts";
import { refreshNumbers } from "./views/shared.ts";
import { vault, vaultReady, vaults, vaultsReady } from "./views/vaults.ts";
import { yields, yieldsReady } from "./views/yield.ts";

const VIEWS: Record<string, [html: () => string, ready: () => void]> = {
  overview: [overview, overviewReady],
  vaults: [vaults, vaultsReady],
  yield: [yields, yieldsReady],
  records: [records, recordsReady],
  built: [built, () => {}],
};

let shownLive = false;
function route() {
  shownLive = isLive();
  const hash = location.hash.slice(1), id = hash.startsWith("vault-") ? hash.slice(6) : "", name = id ? "vaults" : Object.hasOwn(VIEWS, hash) ? hash : "overview";
  stopMoneyMap();
  stopCharts();
  $("#app").onpointermove = null;
  for (const a of document.querySelectorAll<HTMLAnchorElement>("nav a")) a.hash === "#" + name ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  $("#app").innerHTML = id ? vault(id) : VIEWS[name]![0]();
  id ? void vaultReady(id) : VIEWS[name]![1]();
  showStatus();
}

function showStatus() {
  const { state, label, detail } = status();
  document.body.dataset.state = state;
  $("#status").title = detail;
  for (const el of document.querySelectorAll(".status-label")) el.textContent = label;
  for (const el of document.querySelectorAll(".status-detail")) el.textContent = detail;
}

snippets();
try {
  await start();
  route();
  scrollTo(0, 0);
  addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
  // The page opened on the snapshot and live data has arrived since.
  onPulse(() => { if (isLive() && !shownLive && !document.querySelector("#who:focus")) route(); });
  onPulse(refreshNumbers);
  onPulse(showStatus);
  setInterval(showStatus, 1000);
} catch (error) {
  console.error(error);
  $("#wait").textContent = "The page couldn’t load its data. Reload to try again.";
}
