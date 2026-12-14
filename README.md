# appcaster

A read-only feed of what people make and mint in Ethereum imd apps, with the apps you can open and play with. Live at https://appcaster.imd.site. No wallet connection, no balances, no prices, no transactions.

Snapshot in this build: <!-- snapshot -->block 26631826, 2026-12-14 23:31 UTC<!-- /snapshot -->. The build rewrites this line.

## Commands

```
npm ci              install
npm run data        read everything again, every step in order; stops at the first failure
npm run build       read the chain up to its newest finalized block, then write dist/
npm run preview     serve dist/ on this machine
npm run dev         the page from source (needs a dist/data/ from a build)
npm run typecheck
npm test
```

`npm run build` needs a node. It uses https://rpc.mevblocker.io unless `RPC_URL` names another. When no node answers, the build stops with a message and leaves the last export as it was; it never ships the old snapshot quietly.

## How the data is made

1. `npm run data` runs the catalogue (launches, ABIs), the snapshot (events), the pictures, then `scripts/digest.mjs`. That runs, in order: feed tables, issue names, swarm deliveries, result pictures, result ids, token pictures, orders, contracts, senders, makers and jobs, sites, job titles, site icons and page titles, picture addresses, app icons. `npm run digest -- --from sites` starts at one step, `--only sites` runs one.
2. Snapshot, orders, senders and sites go on from the last run. `--full` on `snapshot.mjs`, `intake.mjs` or `senders.mjs` reads from the start.
3. `npm run build` first runs `scripts/fresh.mjs` (new events; when there are any, their swarm deliveries and senders). `scripts/split.mjs` then cuts the snapshot into small files under `dist/data/`.

In the browser one `eth_getLogs` call reads the last 7,200 blocks and those rows are drawn. The gap back to the snapshot follows, four ranges of 5,000 blocks at a time. Until the first call answers, placeholder rows hold the top. Every "this week" number comes from `weekRows()` in `site/home.mjs`: the snapshot's last week (`data/known.json`) plus the live events.

A site belongs to an app when its order text, or its own files, name that app's contract (`site/site-link.mjs`, used by the build and the browser). An order that names an existing site of the same wallet is a new version of that site.

More: [docs/catalogue.md](docs/catalogue.md), [docs/media.md](docs/media.md), [docs/snapshot.md](docs/snapshot.md), [docs/written.md](docs/written.md), [DESIGN.md](DESIGN.md), [docs/validation.md](docs/validation.md), [docs/history.md](docs/history.md).

## Known limits

- The snapshot ends at the newest finalized block, about 15 minutes behind the head. The browser reads the rest.
- The explorer's job pages do not allow reads from another site, so the browser reads the same order text from https://api.imd.fun/jobs/{id}. It reads at most 12 job records and the files of 6 sites a visit: a site's `index.html`, its first two scripts and up to two JSON files they name (such as `imd-deployment.json`), read as text for contract addresses and never run. A site past that is linked by the next build.
- api.imd.fun answers about 60 reads a minute. `npm run data` waits, and gives the site files and other swarm work 40 seconds each (`SCAN_SECS`, `WORK_SECS`) and the icons and titles 60 (`BUDGET`). What is left is read by the next run. In this run 180 of 804 sites have their page title; the others keep the explorer's name.
- A contract launched after the build shows its launch, but its events wait for the next build, because its ABI is not here yet.
- A delivery may add 8 MB to the repository, so this build keeps 2 MB of new cached pictures, the newest first. Other new pictures load from their own address, and a row loses its empty box after 5 seconds.
- "Back" keeps your place while the page stays open. A reload starts at the top.
- An app is left off the lists when every contract of its launch is named as a token or a pool hook and it has no site.

## Removed in this pass

- `scripts/backfill.mjs` (nothing called it), `scripts/first-screen.mjs` and `site/first-screen.json` (a preview no page read any more)
- in `site/home.mjs`: the streaming snapshot reader, the first-screen check, the "new apps" filter, the unused `nameTile` helper and its import, and the unused startup variables `historyFlight`, `preview` and `metadata`; in `site/feed.mjs`: the unused `feedItem` renderer; in `site/style.css`: rules for elements no page draws
- cached pictures in `site/media/` that no token or app uses
- the README's history, moved to `docs/history.md`; tests named after passes, now named after features
