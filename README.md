# appcaster

A read-only feed of what people make and mint in Ethereum imd apps, with the apps you can open and play with. Live at https://appcaster.imd.site. No balances or prices in its own text and no connect button. The one wallet moment is posting a sidenote (below).

Snapshot in this build: <!-- snapshot -->block 26632592, 2026-12-15 02:05 UTC<!-- /snapshot -->. The build rewrites this line.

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

## Notes (sidenotes)

Public notes are events on the Sidenotes contract `0x6225e2eacdf209fa4c28c14e645135176b805898` (Ethereum, launch 3737, https://sidenotes.imd.site). `site/notes.mjs` reads every `Note` log from its deploy block (26631398) in 10,000-block calls, draws each range as it answers and reads again every minute. Encoding and decoding follow sidenotes.js 1.1; appcaster draws its own rows and threads.

- **Targets** (lowercase): an app `eip155:1:<lead contract>`; a token `eip155:1:<contract>/<id>`; a site `https://name.imd.site`; a swarm job `imd:job:<id>`. "add a note" on a row writes to the minted token when the row has one, to the job on a swarm work row and on a delivery ("the swarm painted door 13 of …"), to the site on a site row, else to the app. appcaster never writes a note about a transaction: `writeTarget()` turns one into the job it delivered, the token it carries or its app, for new notes and replies, and `sendPost()` refuses anything that is not an app, token, site or job. A transaction appcaster has no row for gets no post box. A like or a hide carries the target of the note it names, as sidenotes.js does, so every reader finds it beside that note.
- **Threads** include everything under the subject (`parentsOf`/`inScope`): an app holds its contracts' tokens, its sites, its swarm jobs and transactions; a site holds the jobs of all its versions; a token holds every transaction that carries it; a job holds its delivery. This comes from `data/owners.json` (every app, site version, job and delivery the build knows, `ownersData` in `scripts/split.mjs`) and the live rows, not from which feed rows are loaded; a transaction outside the loaded rows is read from its history page. A reply stays with the note it answers. A note not about the subject itself has a label ("on door 14", "on issue #54", "on a swarm job: …", "on the site: x.imd.site", "on a transaction: …"); pressing it shows that thing's own thread in place.
- **Feed**: a note is a row ("{author} left a note on {thing} of {app}", a reply "{author} replied to {author} on …"), text as plain text under it, then reply · like · 2 · thread · 3 notes (hide on the visitor's own notes). Likes and hides are never rows. Every other row shows "3 notes" or a quiet "add a note" at the right of its bottom line; it opens the thread in place with a post box at its end. "notes" is a fifth filter.
- **App and site pages**: tabs "activity"/"versions" and "notes · 12"; the notes tab has the post box first, then "everything · 12" / "just the app · 4" (or "just the site"), then the thread newest first with replies indented. The Sidenotes app's activity is its notes, and its events count is its Note logs.
- **Posting**: "post note", "reply", "like" and "hide" ask `window.ethereum` for accounts, the chain (a switch to Ethereum only when another chain is selected) and then one `eth_sendTransaction` to the Sidenotes contract calling `post`, value 0. No connect button, no approvals, no signing, no wallet library. After the receipt the note shows at once with "posted · view transaction". `eth_accounts` is read silently, only to show "hide" on your own notes. One action at a time for each box or note: the button stays off until the wallet or the receipt answers. The text can be edited meanwhile, and an edited draft stays in its box. An incoming note leaves a text box's focus, selection and place on the screen as they were.
- **Cost line**: "recent notes cost 5 to 19 cents · public forever" from the receipts of the newest 8 note transactions (gas used × effective gas price) and the Chainlink ETH/USD feed `0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419`; under 3 receipts, "posting costs gas · public forever". This is the only dollar figure appcaster shows.
- **What shows**: `noteShows()` in `site/notes.mjs` is the one function: a note (kind 0) shows unless its own author hid it (kind 2) or its id is on `HIDE_LIST` (empty in this pass, the place to plug in moderation). Likes count once per author. Text is limited to 4,000 bytes, counted as typed.

## Fixes in this pass

- A profile row for an issue Paper Route delivered now reads "got issue #54 of IMD Daily from Paper Route" (the mint's operator is the Paper Route contract), not "minted IMD Daily #53".
- **Issue numbers.** On chain, IMD Daily token id N carries the name "The IMD Daily | Issue #N+1": `uri(49)` names "Issue #50", `uri(53)` names "Issue #54" (read with `eth_call` on `0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5`). The deliveries shown as "53, 52, 50, 49" before the last pass were the raw token ids, and "#52, #51, #49, #48" after it were a number lower again, so neither matched what each issue prints. Every row now uses the number the token's own name prints (54, 53, 51, 50 for those deliveries), from the `feed-tables.json` issue table and the live token names, including the new Paper Route profile sentence.
- Update rows keep a job title only when there is one job that day and its first sentence is under 40 characters with nothing cut ("appcaster was updated · 2h ago"), and they use the same relative time as other rows.
- A node call that has no answer after 5 seconds, or fails with a network or server error, is asked again on https://ethereum-rpc.publicnode.com (`withSecond` in `site/chain.mjs`); the first answer wins. The gap back to the snapshot draws each 5,000-block range as it answers (`onRange` in `site/live.mjs`).

## Known limits

- The snapshot ends at the newest finalized block, about 15 minutes behind the head. The browser reads the rest.
- The explorer's job pages do not allow reads from another site, so the browser reads the same order text from https://api.imd.fun/jobs/{id}. It reads at most 12 job records and the files of 6 sites a visit: a site's `index.html`, its first two scripts and up to two JSON files they name (such as `imd-deployment.json`), read as text for contract addresses and never run. A site past that is linked by the next build.
- api.imd.fun answers about 60 reads a minute. `npm run data` waits, and gives the site files and other swarm work 40 seconds each (`SCAN_SECS`, `WORK_SECS`) and the icons and titles 60 (`BUDGET`). What is left is read by the next run. In this run 180 of 804 sites have their page title; the others keep the explorer's name.
- A contract launched after the build shows its launch, but its events wait for the next build, because its ABI is not here yet.
- A delivery may add 8 MB to the repository, so this build keeps 2 MB of new cached pictures, the newest first. Other new pictures load from their own address, and a row loses its empty box after 5 seconds.
- Notes are read in the browser only; the build does not snapshot them. A visit reads them from the deploy block (two calls today).
- A swarm delivery newer than the build has no notes control until its job is read from its result (its receipt, then IPFS or api.imd.fun). `site/deliveries.json` holds the job of all 264 built deliveries; `scripts/swarm.mjs` reads the new ones with every build.
- A site row writes notes to its site (its swarm job is in the site's thread); a swarm work row writes to its job.
- Hosting (the explorer job's "Hosted" row, appcaster.imd.site) is done by the publisher from the committed dist/; this job did not publish.
- "Back" keeps your place while the page stays open. A reload starts at the top.
- An app is left off the lists when every contract of its launch is named as a token or a pool hook and it has no site.

## Removed in this pass

- `scripts/backfill.mjs` (nothing called it), `scripts/first-screen.mjs` and `site/first-screen.json` (a preview no page read any more)
- in `site/home.mjs`: the streaming snapshot reader, the first-screen check, the "new apps" filter, the unused `nameTile` helper and its import, and the unused startup variables `historyFlight`, `preview` and `metadata`; in `site/feed.mjs`: the unused `feedItem` renderer; in `site/style.css`: rules for elements no page draws
- cached pictures in `site/media/` that no token or app uses
- the README's history, moved to `docs/history.md`; tests named after passes, now named after features
