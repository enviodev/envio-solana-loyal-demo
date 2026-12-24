export const DAY = 86_400;

export const $ = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector)!;
export const esc = (value: unknown) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const int = (n: number) => Math.round(n).toLocaleString("en-US");
export const usd = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? "−$" : "$";
  if (a >= 1e6) return sign + (a / 1e6).toFixed(a >= 1e8 ? 1 : 2) + "M";
  if (a >= 1e4) return sign + (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + "K";
  return sign + a.toLocaleString("en-US", { maximumFractionDigits: a >= 100 ? 0 : 2 });
};
export const pct = (x: number, digits = 2) => (x * 100).toFixed(digits) + "%";
export const day = (time: number, year = false) =>
  new Date(time * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: year ? "numeric" : undefined, timeZone: "UTC" });
export const clock = (time: number) =>
  new Date(time * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
/** "12 s", "4 min", "3 h", "2 days". */
export const span = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < DAY) return `${Math.floor(s / 3600)} h`;
  return s < 2 * DAY ? "1 day" : `${Math.floor(s / DAY)} days`;
};
export const short = (address: string) => address.slice(0, 4) + "…" + address.slice(-4);
export const txUrl = (signature: string) => "https://solscan.io/tx/" + encodeURIComponent(signature);
export const accountUrl = (address: string) => "https://solscan.io/account/" + encodeURIComponent(address);

const COLORS: Record<string, string> = {
  Main: "--main", OnRe: "--onre", Figure: "--figure", Maple: "--maple", "Earn MAX": "--max", Looping: "--loop",
};
/** The color of a market or a pooled vault, by name. */
export const color = (name: string) => `var(${COLORS[name] ?? "--other"})`;
export const pill = (name: string) => `<span class="pill"><i style="background:${color(name)}"></i>${esc(name)}</span>`;
export const vaultLink = (id: string) => `<a class="mono" href="#vault-${esc(id)}">${esc(short(id))}</a>`;
