import { live } from "../live.ts";

/** Measured on a full index from an empty database; see the README. */
const RUN = { backfill: "52 minutes", lines: "1,000" };

export const built = () => `<section class="band envio"><div>
  <div class="by"><svg viewBox="0 0 390 94" aria-hidden="true"><path d="M64.87 74.1V92.82H4.14252e-06V0.520002H63.7V19.24H21.32V37.18H57.72V54.47H21.32V74.1H64.87ZM99.1423 40.04V92.82H77.8223V0.520002H94.7223L137.492 54.86V0.520002H158.812V92.82H141.392L99.1423 40.04ZM189.855 0.520002L211.565 67.86L233.015 0.520002H255.505L221.965 92.82H201.035L167.235 0.520002H189.855ZM264.063 92.82V0.520002H285.383V92.82H264.063ZM343.467 93.6C336.534 93.6 330.25 92.3 324.617 89.7C319.07 87.0133 314.26 83.46 310.187 79.04C306.2 74.5333 303.124 69.5067 300.957 63.96C298.79 58.3267 297.707 52.52 297.707 46.54C297.707 40.3867 298.834 34.5367 301.087 28.99C303.427 23.4433 306.634 18.5033 310.707 14.17C314.867 9.75 319.764 6.28334 325.397 3.77C331.03 1.25667 337.184 1.3113e-06 343.857 1.3113e-06C350.704 1.3113e-06 356.9 1.34334 362.447 4.03C368.08 6.63 372.89 10.1833 376.877 14.69C380.95 19.1967 384.07 24.2667 386.237 29.9C388.404 35.4467 389.487 41.1233 389.487 46.93C389.487 53.0833 388.36 58.9333 386.107 64.48C383.854 70.0267 380.647 75.01 376.487 79.43C372.327 83.7633 367.43 87.23 361.797 89.83C356.25 92.3433 350.14 93.6 343.467 93.6ZM319.417 46.8C319.417 50.3533 319.937 53.82 320.977 57.2C322.017 60.4933 323.534 63.44 325.527 66.04C327.607 68.64 330.164 70.72 333.197 72.28C336.23 73.84 339.697 74.62 343.597 74.62C347.67 74.62 351.224 73.84 354.257 72.28C357.29 70.6333 359.804 68.4667 361.797 65.78C363.79 63.0933 365.264 60.1033 366.217 56.81C367.257 53.43 367.777 50.0067 367.777 46.54C367.777 42.9867 367.257 39.5633 366.217 36.27C365.177 32.9767 363.617 30.03 361.537 27.43C359.457 24.7433 356.9 22.6633 353.867 21.19C350.834 19.7167 347.41 18.98 343.597 18.98C339.524 18.98 335.97 19.76 332.937 21.32C329.99 22.88 327.477 25.0033 325.397 27.69C323.404 30.29 321.887 33.28 320.847 36.66C319.894 39.9533 319.417 43.3333 319.417 46.8Z"/></svg></div>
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
