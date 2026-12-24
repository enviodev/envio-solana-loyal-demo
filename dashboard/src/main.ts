import "./style.css";
import { stopCharts } from "./charts.ts";
import { $ } from "./format.ts";
import { isLive, onPulse, start, status } from "./live.ts";
import { snippets } from "./snippets.ts";
import { built } from "./views/built.ts";
import { overview, overviewReady } from "./views/overview.ts";
import { records, recordsReady } from "./views/records.ts";
import { refreshNumbers } from "./views/shared.ts";
import { vault, vaultReady, vaults, vaultsReady } from "./views/vaults.ts";
import { yields, yieldsReady } from "./views/yield.ts";

/** Draws a view into its markup. What it returns stops anything still running. */
type Ready = (first: boolean) => void | (() => void);
const VIEWS: Record<string, [html: () => string, ready: Ready]> = {
  overview: [overview, overviewReady],
  vaults: [vaults, vaultsReady],
  yield: [yields, yieldsReady],
  records: [records, recordsReady],
  built: [built, () => {}],
};

let shownLive = false;
let stop: void | (() => void);
/** Shows the view in the address. `first` is false when the same view is drawn again with newer data. */
function route(first = true) {
  shownLive = isLive();
  const hash = location.hash.slice(1), id = hash.startsWith("vault-") ? hash.slice(6) : "", name = id ? "vaults" : Object.hasOwn(VIEWS, hash) ? hash : "overview";
  stop?.();
  stopCharts();
  $("#app").onpointermove = null;
  for (const a of document.querySelectorAll<HTMLAnchorElement>("nav a")) a.hash === "#" + name ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  $("#app").innerHTML = id ? vault(id) : VIEWS[name]![0]();
  stop = id ? void vaultReady(id) : VIEWS[name]![1](first);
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
  onPulse(() => { if (isLive() && !shownLive && !document.querySelector<HTMLInputElement>("#who")?.value) route(false); });
  onPulse(refreshNumbers);
  onPulse(showStatus);
  setInterval(showStatus, 1000);
} catch (error) {
  console.error(error);
  $("#wait").hidden = false;
}
