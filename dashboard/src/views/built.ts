import { live } from "../live.ts";

/** Measured on a full index from an empty database; see the README. */
const RUN = { backfill: "52 minutes", lines: "700" };

export const built = () => `<section class="band envio"><div>
  <div class="by"><svg viewBox="0 0 390 94" aria-hidden="true"><use href="#envio"/></svg></div>
  <h1>Six months of Solana, ready in ${RUN.backfill}</h1>
  <p>That’s how long Envio took to build everything on this page, from an empty database to the latest block. Now it follows the chain as new blocks land.</p>
  <div class="four" style="margin-top:44px">
  <div><b>${((live.pulse.chain.block - live.pulse.chain.startBlock) / 1e6).toFixed(0)}M</b><h3>slots covered</h3><p>HyperSync goes straight to the calls that matter.</p></div>
  <div><b>${(live.pulse.chain.calls / 1e6).toFixed(1)}M</b><h3>calls decoded</h3><p>Even calls nested inside other calls, with balances before and after.</p></div>
  <div><b>3</b><h3>programs, one API</h3><p>Squads, Kamino and Voltr, read together in one place.</p></div>
  <div><b>~${RUN.lines}</b><h3>lines of code</h3><p>Config, schema and handlers. That’s the whole backend.</p></div></div>
  </div></section>
  <section class="band"><div>
  <h2>What will you build?</h2>
  <div class="grid" style="margin-top:26px">
  <div class="box"><h3>Real-time APIs</h3><p style="margin-top:8px">Turn any Solana program into a GraphQL API that follows the chain live. Query it, or subscribe and get changes pushed to your app.</p></div>
  <div class="box"><h3>Analytics</h3><p style="margin-top:8px">Retention, volume, yield by cohort. Send your data to ClickHouse and explore it in SQL.</p></div>
  <div class="box"><h3>Alerts and automations</h3><p style="margin-top:8px">Call a webhook, ping Telegram or feed a queue the moment something happens on-chain.</p></div>
  <div class="box"><h3>Raw chain data</h3><p style="margin-top:8px">HyperSync streams filtered Solana, EVM and Fuel data in bulk, for your own pipelines and research.</p></div></div>
  </div></section>
  <section class="band red"><div class="hero"><div><h2 style="font-size:clamp(32px,4.2vw,52px)">Your protocol could have one of these</h2><p style="margin-top:16px">A live dashboard, user profiles, leaderboards, alerts. Start with the program you already have.</p>
  <div class="btns"><a class="btn on" href="https://envio.dev/app">Start free</a><a class="btn" style="background:#fff;color:#000" href="https://docs.envio.dev/docs/HyperIndex/solana">Solana docs</a></div></div>
  <div class="box" style="color:var(--ink);background:var(--card)"><h3>Three steps to live data</h3><ul style="margin-top:14px"><li>Name the programs and calls you care about.</li><li>Write what to save, in TypeScript.</li><li>Deploy, and query your new API.</li></ul></div></div></section>`;
