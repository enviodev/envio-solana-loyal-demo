# Loyal analytics by Envio

A real-time view of [Loyal](https://askloyal.com) on Solana, built on one
[Envio HyperIndex](https://docs.envio.dev) indexer. It follows Loyal's three
products, **Earn**, **Earn MAX** and **Looping**: every move, deposit and
withdrawal, what each vault earned, and what every market pays.

**[Open the dashboard](https://enviodev.github.io/envio-solana-loyal-demo/)**

Independent analytics by Envio, from public Solana data. Not affiliated with,
sponsored or endorsed by Loyal. Names belong to their owners and are used only
to say whose public activity is shown.

## What's on the page

- **Overview**: find your vault by wallet, watch the money map and the live
  activity feed, see what each product holds and pays
- **Vaults**: a leaderboard, and every vault's value, interest and history
- **Yield**: Loyal against staying in Kamino Main, and $100 in each pooled vault
- **Records**: biggest moves, busiest vaults, favourite route, busiest hours
- **Built with Envio**: how fast it was built and what else you can build

A badge in the header says whether the page is real-time, catching up, or
showing its last snapshot.

## Run it

You need Node 24, pnpm, Docker and a free
[Envio API token](https://envio.dev/app/api-tokens).

```bash
# 1. The indexer, with its GraphQL API on http://localhost:8080
cd indexer
pnpm install
echo 'ENVIO_API_TOKEN=<your-token>' > .env
pnpm dev
```

```bash
# 2. The dashboard, in a second terminal, on http://localhost:5173
cd dashboard
pnpm install
VITE_GRAPHQL_URL=http://localhost:8080/v1/graphql pnpm dev
```

From an empty database, six months of history (60M slots, 1.9M calls) takes
about 52 minutes on a 4-core machine. Then the indexer follows new blocks as
they land. Until it has caught up, the page shows its last snapshot and how far
the indexer is. Leave out `VITE_GRAPHQL_URL` to use the hosted API.

Both folders have tests: `pnpm test`. They need no token.

## Deploy

**The indexer** runs on [Envio Cloud](https://envio.dev/app). It was added with:

```bash
npx envio-cloud login
npx envio-cloud indexer add --org enviodev --name loyal \
  --repo envio-solana-loyal-demo --branch main --root-dir indexer/
npx envio-cloud indexer settings set loyal enviodev --auto-deploy=false
```

Auto-deploy is off because the dashboard is on the same branch: a change to the
page shouldn't index the chain again. After an indexer change is on `main`:

```bash
npx envio-cloud deployment deploy loyal <commit> enviodev
npx envio-cloud deployment status loyal <commit> enviodev --watch-till-synced
npx envio-cloud deployment endpoint loyal <commit> enviodev
```

Then set `GRAPHQL_URL` in `dashboard/src/api.ts` to the address it prints.

**The dashboard** goes to GitHub Pages on every push to `main` that touches it
(`.github/workflows/pages.yml`). It needs Settings → Pages → Source set to
**GitHub Actions** once. `pnpm snapshot` in `dashboard/` refreshes the data the
page falls back to when the API can't be reached.

## How it works

Loyal builds on programs that already exist, and the indexer reads all three:

| Program | What it tells us |
|---|---|
| Squads | who joined Earn, and which vault Loyal's key acts for |
| Kamino Lend | money going in and out of each market, and each market's rate |
| Voltr | the value and share price of Earn MAX and Looping |

- **A vault** is known from the moment its owner lets Loyal's key act for their
  smart account. Its address is derived from that account. The API keeps the
  owner's wallet as a hash: you can look up a wallet you know, but not list them.
- **A move** is a withdrawal from one market and a deposit into another, for one
  vault, in one transaction.
- **A market's rate** comes from its exchange rate, the dollars one unit of
  Kamino collateral is worth, over seven days.
- **A pooled vault's rate** comes from its share price over 30 days.
- **Total value** is every Earn vault's collateral at the current exchange rate,
  in USDC and USDT, plus the value of the two pooled vaults.

While it is visible, the page asks the API one small question every ten seconds,
and for the charts every ten minutes.

Addresses and account layouts come from Loyal's open-source workers,
[loyal-labs/loyal-yield-routing](https://github.com/loyal-labs/loyal-yield-routing).
