import { MARKETS, type History } from "./data.ts";
import { $, color, day, int, usd } from "./format.ts";
import { still } from "./charts.ts";

/** Top to bottom, so the two markets money moves between most are neighbours. */
const LANES = ["OnRe", "Main", "Figure", "Maple"];
/** Lights travelling along the threads at a time. */
const LIGHTS = 42;

type Thread = { x: number; y0: number; y1: number; name: string; volume: number };
const THREAD = 34;
/** Room above each river for its name, and for the threads to be seen. */
const GAP = 46;

/** A line through the points that levels out at each one, so it never shows more or less than the day had. */
const smooth = (points: (readonly [number, number])[]) => points.map(([x, y], i) => {
  if (!i) return `${x.toFixed(1)} ${y.toFixed(1)}`;
  const [px, py] = points[i - 1]!, middle = ((px + x) / 2).toFixed(1);
  return `C${middle} ${py.toFixed(1)} ${middle} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
}).join("");

/** A point on a thread, from 0 to 1: it leaves and arrives level. */
const pointOn = ({ x, y0, y1 }: Thread, t: number) => {
  const q = 1 - t, a = 3 * q * q * t, b = 3 * q * t * t;
  return [x + THREAD * (a * 0.55 + b * 0.45 + t ** 3), y0 * (q ** 3 + a) + y1 * (b + t ** 3)] as const;
};

/** The whole history in one picture. Each market is a river as thick as the
 * money in it, and every day's moves are threads from one river to another. */
export function river(history: History, volume: () => number) {
  const { days } = history, box = $("#river"), canvas = document.createElement("canvas");
  const peak = new Map(LANES.map((name) => [name, Math.max(...days.map((d) => d.byMarket.get(name) ?? 0))]));
  const busiest = Math.max(...days.flatMap((d) => d.routes.map((r) => r.volume)));
  let threads: Thread[] = [], colors: Record<string, string> = {}, width = 0, height = 0;

  const total = () => { $("#sum").textContent = usd(volume()); $("#when").textContent = `moved since ${day(days[0]!.date)}`; };
  const draw = () => {
    width = box.clientWidth; height = box.clientHeight;
    const perDollar = (height - 40 - GAP * LANES.length) / Math.max(1, [...peak.values()].reduce((a, b) => a + b, 0));
    const right = width - THREAD, X = (i: number) => (i / Math.max(1, days.length - 1)) * right;
    const half = (value: number) => 0.6 + (value * perDollar) / 2;
    const middles = new Map<string, number>();
    let above = 0;
    for (const name of LANES) { const h = half(peak.get(name)!); middles.set(name, above + GAP + h); above += GAP + 2 * h; }
    const Y = (name: string) => middles.get(name)!;
    threads = days.flatMap((d, i) => d.routes.filter((r) => r.from !== r.to && MARKETS.includes(r.from) && MARKETS.includes(r.to))
      .map((r) => ({ x: X(i), y0: Y(r.from), y1: Y(r.to), name: r.from, volume: r.volume })));
    const paths = threads.map((t) => `<path d="M${t.x.toFixed(1)} ${t.y0}c${THREAD * 0.55} 0 ${THREAD * 0.45} ${t.y1 - t.y0} ${THREAD} ${t.y1 - t.y0}" stroke="${color(t.name)}" stroke-width="${(0.4 + (width / 110) * Math.sqrt(t.volume / busiest)).toFixed(2)}"/>`).join("");
    const rivers = LANES.map((name) => {
      const edge = days.map((d, i) => [X(i), half(d.byMarket.get(name) ?? 0)] as const), y = Y(name), end = edge.at(-1)![1];
      const top = smooth(edge.map(([x, h]) => [x, y - h])), bottom = smooth(edge.map(([x, h]) => [x, y + h] as const).reverse());
      return `<path data-lane="${name}" d="M${top}L${width} ${y - end}V${y + end}L${bottom}Z" fill="${color(name)}"/>`;
    }).join("");
    const labels = LANES.map((name) => {
      const y = Y(name) - half(peak.get(name)!) - 12;
      return `<text x="0" y="${y}" font-weight="600">${name}</text>`;
    }).join("");
    const months = days.flatMap((d, i) => (new Date(d.date * 1000).getUTCDate() === 1 && X(i) < width - 30 ? [`<text class="ax" x="${X(i)}" y="${height - 4}">${day(d.date).split(" ")[0]}</text>`] : [])).join("");
    box.querySelector("svg")!.outerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Money in each Kamino market since ${day(days[0]!.date)}, and every move between them"><g class="threads">${paths}</g>${rivers}<g class="labels">${labels}</g>${months}<path class="hair" stroke="var(--mute)" d=""/></svg>`;
    colors = Object.fromEntries([...box.querySelectorAll<SVGElement>("[data-lane]")].map((path) => [path.dataset.lane!, getComputedStyle(path).fill]));
    const scale = Math.min(2, devicePixelRatio);
    canvas.width = width * scale; canvas.height = height * scale;
    canvas.getContext("2d")!.setTransform(scale, 0, 0, scale, 0, 0);
  };

  box.innerHTML = "<svg></svg>";
  box.append(canvas);
  const resized = new ResizeObserver(() => { if (box.clientWidth !== width) draw(); });
  draw(); total();
  resized.observe(box);
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", draw);

  // A day under the pointer: its line on the picture, its money in the title.
  box.onpointermove = (e) => {
    const right = width - THREAD, x = e.clientX - box.getBoundingClientRect().left, i = Math.max(0, Math.min(days.length - 1, Math.round((x / right) * (days.length - 1)))), d = days[i]!;
    const at = (i / Math.max(1, days.length - 1)) * right;
    box.querySelector(".hair")!.setAttribute("d", `M${at} 0V${height - 22}`);
    $("#sum").textContent = usd(d.volume);
    $("#when").textContent = `in ${int(d.moves)} ${d.moves === 1 ? "move" : "moves"} on ${day(d.date)}`;
  };
  box.onpointerleave = () => { box.querySelector(".hair")!.setAttribute("d", ""); total(); };

  // Lights follow real moves, the bigger ones more often.
  type Light = { thread: Thread; start: number; time: number };
  const weights: number[] = [];
  let sum = 0;
  for (const t of threads) weights.push((sum += Math.sqrt(t.volume)));
  const send = (now: number, wait: number): Light => {
    const pick = Math.random() * sum;
    return { thread: threads[weights.findIndex((w) => w >= pick)]!, start: now + wait, time: 1400 + Math.random() * 1600 };
  };
  let lights: Light[] = [], seen = true, frame = 0;
  const visible = new IntersectionObserver(([entry]) => { seen = entry!.isIntersecting; if (seen && !frame) frame = requestAnimationFrame(step); });
  function step(now: number) {
    frame = 0;
    if (!seen || !box.isConnected) return;
    if (!lights.length) lights = Array.from({ length: LIGHTS }, () => send(now, Math.random() * 2500));
    const g = canvas.getContext("2d")!;
    g.clearRect(0, 0, width, height);
    g.lineCap = "round";
    lights = lights.map((light) => {
      const t = (now - light.start) / light.time;
      if (t >= 1.25) return send(now, Math.random() * 600);
      if (t <= 0) return light;
      const size = 2 + 3 * Math.sqrt(light.thread.volume / busiest);
      // A tail of short strokes, fading behind the head and out at both ends.
      for (let k = 0; k < 9; k++) {
        const a = Math.min(1, t - k * 0.028), b = Math.min(1, t - (k + 1) * 0.028);
        if (b <= 0 || a === b) continue;
        g.globalAlpha = (1 - k / 9) * Math.min(1, t * 6);
        g.lineWidth = size * (1 - k / 12);
        g.strokeStyle = k || !scheme.matches ? colors[light.thread.name]! : "#fff";
        g.beginPath(); g.moveTo(...pointOn(light.thread, a)); g.lineTo(...pointOn(light.thread, b)); g.stroke();
      }
      return light;
    });
    g.globalAlpha = 1;
    frame = requestAnimationFrame(step);
  }
  if (!still && threads.length) visible.observe(box);

  return () => { resized.disconnect(); visible.disconnect(); scheme.removeEventListener("change", draw); cancelAnimationFrame(frame); };
}
