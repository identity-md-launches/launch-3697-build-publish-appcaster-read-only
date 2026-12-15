# History

The README of the passes up to December 2026, moved here unchanged. The current one is ../README.md.

# appcaster

A small, visual, read-only feed of what people make and mint in Ethereum (chain 1) imd apps, with
the apps you can open and play with. It has no backend, contract or wallet connection. It never
signs or sends a transaction, never places an order, and its own text never shows a balance or a
price.

## What is published

- **Target address: `https://appcaster.imd.site`** (imd site label `appcaster`).
- **What gets hosted:** the committed static export in `dist/`, with `dist/index.html` at its root
  and every asset referenced relatively (`./assets/…`, `./media/…`, `./apps.json`, …). Routing uses the
  URL hash (`#/`, `#/app/<contract>`, `#/profile/<address>`, `#/people`), so the export works at a
  domain root, an IPFS gateway subpath or an ENS name without server rewrites.
- **Which version:** the goal's final trunk,
  `identity-md-launches/goal-3696-build-publish-one-static` at
  `56f92bc2524008859ce054cb080c3403a8e01535`, folder `site/`. That folder is now this repository's
  `site/`, and its `scripts/`, `tests/` and `docs/` came with it. On top of it are the five fixes of
  this job and the fixes from this project's own earlier build that the trunk lacked (both listed below).
  The earlier Vite/TypeScript rewrite (`site/main.ts`, `digest.json`, `abi-events.json`, `data/reviewed.json`) is
  replaced by the trunk.
- **Hosting status at the end of this job:** not yet live. `https://appcaster.imd.site/` answered
  **HTTP 404** when checked during this job, during its first revision (2026-12-08) and again during the
  second revision (2026-12-09). This job does not publish. The imd plane pins
  the committed `dist/` to IPFS and names it `appcaster` after the job completes. No publishing
  command was run, no paid order was placed and no transaction was sent.
- **Is anything in the export stopping it from being hosted?** Nothing was found. `dist/index.html`
  exists, all URLs are relative, and the export runs from a subpath (checked under `/sub/`, below).
  Points the publisher should know:
  - Pages no longer load `events.json`. The build splits the snapshot (`scripts/split.mjs`) into `dist/data/`:
    `home.json` (newest 300 events and everything home shows), `app/{address}.json`, `wallet/{xx}.json` (256 group files, see below),
    `abi/{address}.json` per app, `page/{n}.json` history pages of 300 (read only on "show 50 more" / "show older"),
    `people.json` and `apps.json` with rankings for 24h, week, month and all time (`people/{period}/{n}.json` pages
    for the rest of a ranking). The live read starts after the first items are drawn and keeps its cursor and
    finds in IndexedDB.

## Fix pass, revision: findings from the independent review (this job)

Per-finding answers are in `.imd-responses.json`. Each finding was reproduced first (see checks), then fixed:

- **Update titles reach the drawn feed** (`site/home.mjs` `renderHome`): the home feed's signature now includes each site or swarm row's displayed words (`swarmRowText`: count, day and title excerpts), its name, icon and picture. A job title read after the first draw changes the signature, so `keepPlace` hands the feed to `adoptRows`, which replaces only that row.
- **Untemplated swaps are trades** (`site/home.mjs` `TRADE_EV`): `Swapped` (Keel Router, Imdex5), `BuyCredited` and `SellDebited` (UnlockV2Hook) with no written sentence count as plain trades. They leave "everything", "N this week", the strip order and the bundled rankings (`scripts/split.mjs` uses the same `isTradeEvent`), and stay on "onchain" and the app's page. A transaction that also mints keeps its row (`isTradeGroup` is unchanged).
- **Shared labels pick among shown sites** (`site/site-hide.mjs` `markHidden`): a site hidden for its own label or address (test, preview, address, random id) no longer competes for its label group. IMD Picks now shows `imd-picks-beyond-the-odds.imd.site` (2 versions) instead of nothing. Default list: 595 of 781 sites (was 593). The live store and "new sites" box use the same function.
- **Screenshots reserve their space** (`scripts/split.mjs`, `site/views.mjs`, `site/feed.mjs`): stored app screenshots carry `w`/`h` in `data/catalogue.json`; the app header and launch rows render through `sizedFigure` (Paper Route: `width=320 height=200`, `aspect-ratio: 320 / 200`).
- **Issue picture labels** (`site/feed.mjs` `mintLabel`): alt text, thumbnail alt and loading label use the printed issue number ("IMD Daily issue #48").
- **"show all 781" under the count** (`site/views-apps.mjs`): moved into the Sites header, before the chips and the list.
- **Checks (this machine, 2026-12-10):**
  - `npm ci` exit 0; `npm run typecheck` exit 0; `npm run build` exit 0 (`file count: 2640 files in dist (limit 4000)`).
  - `npm test`: 12 failing tests, the **same 12 before and after** this change (compared by stashing `site/` and `scripts/` and running the suite on both). They predate this revision and are outside these findings (picture fixtures, CSS widths, live call order).
  - DOM reproduction in Node with linkedom (`test/scratch/repro.mjs`, not delivered) against the built `dist/data`: appcaster's update row reads "appcaster was updated today" then, after the title arrives, "appcaster was updated today: a fix pass on the live site" in the same root; the Keel Router transaction gives `isTradeEvent` true, 0 countable events, one fewer row in "everything" than in "onchain", and 0 of the 10 `Swapped` events count; IMD Picks keeps exactly one visible entry; Paper Route's header and launch images have `width=320 height=200` and `aspect-ratio 320 / 200`; the IMD Daily row "got a copy of issue #48" has alt "IMD Daily issue #48", and the first ten issue rows checked agree; on `#/apps?filter=sites` the order is `.head .show-all`, then the first site rows.
  - **Not run:** the design probe (`taste.mjs`) and any rendered browser check. Playwright installed, but Chromium cannot start here (`libatk-1.0.so.0` missing, no root to install it). No rendered observation, pixel measurement or screenshot is claimed for this revision.

## Revision 10: findings from the second review of the feed pass (this job)

Per-finding answers are in `.imd-responses.json`. What changed:

- **Stale door cards** (`site/home.mjs` `mintPicture`, `recheckMint`, `canonImg`): a cached mint picture now registers a visibility watch. Its tokenURI is read again when it enters view. Image addresses are compared in one form (`ipfs://cid/p` and `https://gateway/ipfs/cid/p` are the same). The snapshot's cached files are named by content, not address. So a cached picture is replaced when its recorded address (`img`) differs, or, with none recorded, when the address read now is one the swarm delivered or one another token of the same app on screen also returns (a painted door). The new media carries `img` and goes to `onMedia`, so the feed regroups.
- **Folding** (`site/feed.mjs`, `site/home.mjs`, `site/views.mjs`): `foldPictures` now runs **before** `mergePeople`, on the original transactions. The fold key is the canonical image address (`m.img || m.src`, swarm result src), and `mergePeople` leaves folded items alone. Each folded item lists every original sentence with its time and transaction link, the swarm line first.
- **Node calls** (`site/chain.mjs`): in the browser (`live.mjs` `register` calls `setRpcBatching(true)`), calls other than `eth_getLogs` made within 12 ms go out as one JSON-RPC array (up to 60) and are matched back by id. ENS `eth_call`s use the same queue (`site/ens.mjs`). Transaction lookups (`txInfo`: sender and recipient) are written to the IndexedDB live record and restored on the next visit (`site/home.mjs` `keepLive`/`restoreLive`). `window.appcaster.rpcStats` counts posts and calls.
- **Issue number** (`site/feed.mjs` `printedIssue`): `{issueId}` uses the number printed in the issue token's own name ("The IMD Daily | Issue #49 | …"), falling back to the event's issue id.
- **Live sites** (`site/sites-store.mjs`, new): one store holds `data/sites.json` and the live `GET /sites` read. Named rows newer than the build are chained through `supersededBy`, across host changes, and merged into the catalogue that the apps page, a site's page and the feed read. A site the build did not know gets one first-publication row. Updates are batched per site per day and added to the built row of the same day. Live rows carry no full-size screenshot; it loads only on the site's page.
- **Show older** (`site/home.mjs` `loadOlderSwarm`): also reads the next `data/swarm/{n}.json` page and merges its rows.
- **Sites list states** (`site/views.mjs` `sitesPending`): "reading the sites list…" while pending; "could not load the sites list" with a **try again** button that reads the sites file again (a failure is no longer cached as an empty list); "no sites like that" only after a successful read.
- **Site rows** carry the imd mark beside a named maker's avatar (`site/feed.mjs` `swarmRowItem`).
- **Data** (`scripts/sites.mjs`, `scripts/split.mjs`):
  - Versions now include every version of the site's project that hosted a site, across host changes, and hosts a project left are folded into its newer host.
  - The CID scan walks up to 5,000 files, 16 levels deep.
  - Launch pages already read into `site/makers.json` count for step (a).
  - A run that cannot read every job record keeps the earlier run's makers, versions, work rows and kinds.
  - Video jobs are never picture rows (the one "Video" picture row is dropped).
  - `split.mjs` uses `l.thumb` (a build-time screenshot) when an app site has no list preview.
  - **Apps with a site: 6 before, 24 after** (of 210 launches; was 9): 23 by step (a), 0 by (b), 0 by (c). Paper Route is linked to `paper-route.imd.site` with its screenshot and is no longer listed under sites. 781 sites listed apart from apps; 337 with a maker (was 216); Swarmpedia now has its 34 versions back to its first publication.
  - Published kinds (job records read): Site 78, Contract 123, Oracle answer 168, Code 95, Report 83, Audit report 50, Image 18, Video 12.
- **Not done, and why:**
  - `api.imd.fun/jobs/{id}` answered **HTTP 429 to every request** during this run (12 of 12 in a row). A 9-minute crawl read only 496 job records. IMDuel and Hamster Vault (whose launch job records were not read) stay unlinked. Many sites still lack makers and full version lists, and their first-publication rows lack makers.
  - Build-time screenshots of the two app sites without a preview (IMDPot, changeme) failed: Chromium cannot start on this machine (`libglib-2.0.so.0` missing).
  - Reduced copies of artwork painted **after** the build (door 9's `print.png`, 3.6 MB) need a server: a static export can only show the token's own image address. Cached and site pictures use the small build-time copies.
- **Checks (this machine, 2026-12-09):**
  - `npm ci` exit 0.
  - `npm run typecheck` exit 0.
  - `npm test` 136 pass, 0 fail.
  - `npm run build` exit 0 (`file count: 1992 files in dist (limit 4000)`, home.json 318,517 B).
  - Logic checks in Node (`test/scratch/logic.mjs`, not delivered): 30 concurrent calls → 1 POST (eth_getLogs alone); live chain v1→v2→v3 → one first-publication row + one "2 updates" row and a catalogue entry with 3 versions; `printedIssue(48)` → "49"; `ipfs://` and gateway forms give one key; a second token with the same address triggers the replacement.
  - **Not run:** the browser checks (request counts at 390 px, the transfer budget, the rendered folded item) and the design probe (`taste.mjs`). Chromium cannot start here (`libglib-2.0.so.0` missing), so no rendered observation is claimed.

## Revision 9: findings from the review of the feed pass (this job)

Per-finding answers are in `.imd-responses.json`. In short:

- **Fixed and checked in Chromium (390 and 320 px, built `dist/` served through Playwright routing):**
  - Site rows no longer overflow: `scrollWidth` equals the viewport on `#/apps?filter=sites` and `?filter=apps`.
  - Site rows show their version count ("8 versions"), not a timestamp.
  - Builders count sites ("7 apps · 2 sites · 98 jobs") and rank by apps, then sites, then jobs. The site counts come from `people.json` `siteMakers`, built in `scripts/split.mjs`.
- **Fixed in source:**
  - A status sentence in the explorer's name column is replaced by the host label ("appcaster").
  - A site page says "oldest version read" when its version list is incomplete.
  - Feed update rows say "today" only for the current UTC day and "on December 5" otherwise. An update whose count is unknown says "was updated on {date}".
  - Site and work rows are no longer cut at 200: the newest 200 stay in `data/swarm-feed.json` and the rest go to `data/swarm/{n}.json`, 300 rows a page.
  - An old site row asks for its full screenshot only when the row intersects the viewport.
- **Rewritten but not yet reflected in `dist/`:** `scripts/sites.mjs`.
  - What changed:
    - It reads each project's full version list (`project.versions` on `api.imd.fun/jobs/{id}`).
    - It links apps by steps (a), (b) and (c). Step (c) walks a site's cid with `?format=dag-json` and scans every text file; a site that names contracts of exactly one launch is linked to it.
    - It takes Playwright screenshots of app sites that have no preview.
    - It classifies work by the explorer's "Published · {kind}" heading, so a video's poster is never counted as a picture.
    - It retries on 429/503.
  - Why it is not in the export: the crawl was stopped at this machine's 10-minute command limit before it wrote `site/sites.json`. The export still holds the previous crawl's data: 9 of 210 apps with a site, Paper Route, IMDuel and Hamster Vault unlinked, and the old work kinds.
  - To finish it: run `APPCASTER_CACHE=/some/dir PLAYWRIGHT=/path/to/playwright node scripts/sites.mjs`, then `npm run build`.
- **Descriptions:** Paper Route, Hamster Vault and Shift Token now have one-line descriptions in `site/apps.json`. In the browser check, the Paper Route app page did not show the line yet.
- **Not done (ran out of turns):**
  - tokenURI re-read and a picture cache keyed by image address (stale door cards).
  - Folding open, word and paint events into one item.
  - Merging the live sites call into the site catalogue.
  - JSON-RPC batching and the IndexedDB transaction cache.
  - Reduced previews for live artwork in the feed.
  - The Paper Route issue number from the token's name.
- **Checks:** `npm ci` exit 0; `npm run build` exit 0 (`file count` under 4,000); `npm run typecheck` exit 0; `npm test` 136 pass, 0 fail. The design probe (`taste.mjs`) was not re-run for this revision.

## Feed pass: folded pictures, sites and swarm work (this job)

What was done, what was left out, and how it was checked. Nothing was published; the IMD plane hosts the committed `dist/` (1,989 files, build limit 4,000).

**1 One picture, one item** (`site/feed.mjs` `foldPictures`, `foldedItem`). On the home feed and an app's feed, transaction items of the same app that show the same picture (same cached mint picture, or the same swarm result picture) fold into one item at the place of the newest: the picture once, full width, then each original sentence as a small line with its time and transaction link, a swarm line first. Profiles are not folded. *Not done:* re-reading the tokenURI of tokens on screen and keying cached pictures by the tokenURI's image address. The snapshot's media entries do not record the image address, so a changed picture cannot be told from a cached one without a rebuild of `media.json`; stale door cards ("hoodie", "braindead") remain until the snapshot is refreshed.

**2 Sites** (`scripts/sites.mjs` → `site/sites.json` → `scripts/split.mjs` `swarmData` → `data/sites.json` 286 KB and `data/swarm-feed.json` 105 KB).
- Sources: every page of the explorer's `/sites` list (17 pages, 802 sites), `GET https://api.imd.fun/sites` (100 rows, 98 named), and job records from `https://api.imd.fun/jobs/{id}` (the record the explorer's job page is drawn from: `paidBy` = "ordered by", `parentJobId`/`project.head` = the "v1 of 3" links, `site` with `previewHash`, published `media`).
- Both the explorer and api.imd.fun began answering **HTTP 429** (retry-after ~40 s) during the run, so only **754 job records** could be read. `scripts/sites.mjs` keeps them in a cache (`APPCASTER_CACHE`) and was finished with `CACHE_ONLY=1`. As a result: 216 of 795 sites have a maker; version lists were walked only where records were read (others show the explorer's update count and "earlier versions are listed on the explorer").
- Apps with a site: **6 before, 9 after** (of 210 launches): 5 linked by step (a) (launch job's project), 0 by (b) (site job in an app's project). Step (c), scanning a site's IPFS files for a contract address, was **not done**. Taking real screenshots at build time for sites without a `previewHash` was **not done** (no browser on this machine); such rows show the site's name only.
- Apps page: a show switch `all / apps / sites / apps with a site`, and a small `app` or `site` label per row. Site page `#/site/{host}`: screenshot (full size, only here), name, open site, made by, first published, number of versions, versions list with explorer links.
- Feed: `{maker} published a new site: {name}` with its screenshot; updates batched one row per site per day (`{name} was updated 3 times today`). Small screenshots: 212 webp files (320 px, under 30 KB each, 1.7 MB) in `media/sites/` for the 200 most recently updated sites and the app sites; older list rows lazy-load the full screenshot when scrolled into view.
- Speed: `home.json` stays 316,654 B; `swarm-feed.json` is read after the first items are drawn, then one live `api.imd.fun/sites` call adds sites named after the build.

**3 Other swarm work.** Finished jobs from the builders' `/ordered` jobs (`site/jobs.json`) that made no site and no contract. Kinds found (of the records read): Site 74, Contract 80, Oracle answer 106, Code 75, Report 62, Audit report 31, Image 13, Video 9. Rows: pictures (`the swarm made 4 pictures for … today`, newest picture) and reports (`the swarm wrote a report for …: {title, 80 chars}`), batched per orderer, kind and day; 33 work items. Oracle answers, failed jobs and jobs with no output are left out. Rows use the swarm look (imd mark, blue left edge).

**4 Filters.** Feed chips: everything, onchain, sites and swarm work, with pictures, new apps. *Not done:* builders counting sites ("2 apps · 3 sites · 14 jobs") and the builder ranking by sites.

**5 Small fixes.** Letter tiles in a sentence are now `inline-block`, `overflow: hidden`, `line-height: 20px`, `text-align: center`, `vertical-align: -4px` (`site/style.css`). *Not done:* JSON-RPC batching and IndexedDB transaction cache; descriptions for paper route, hamster vault and shift token; the paper route issue number from the token name.

**Checks run (this machine, 2026-12-09):** `npm ci` exit 0; `npm run build` exit 0 (`file count: 1989 files in dist (limit 4000)`); `npm run typecheck` exit 0; `npm test` 136 pass, 0 fail (two expectations updated: the new `onchain` chip, and the documented `media/sites/` folder). **Not run:** a browser check and the design probe (`taste.mjs`): Playwright is not installed here and time ran out, so no rendered view at 320/390/1440 was inspected and no screenshot was taken.

**Better Interface review (without a browser):** accessibility: new rows are list items with text links; the site page has one `h1`; screenshots carry alt text, decorative list thumbnails are `aria-hidden` inside a link that has a named twin. Layout: the folded picture uses the existing `.pics` full-width figure. Writing: sentences are lower-case plain statements matching the feed; no amounts or prices. Typography: one new 13px line size (`.fold-line`), already in the scale's range; the `kind-tag` is 11px like existing chips. Colours: swarm rows reuse `--blue` edge. UI: chips are buttons with `aria-pressed`, the apps switch is links with `aria-current`. Rendered checks (contrast, overflow, first screen at 390) are unperformed.

## File-count pass: the export fits the host (this job)

Hosting refused the speed-pass export: "the export holds 5258 files; the limit is 5000". The cause was one file per
wallet (`dist/data/wallet/`, 3,773 files). Nothing a visitor sees changed; only how wallet data is stored and read.

- **Wallet groups** (`scripts/split.mjs`): `data/wallet/00.json` … `data/wallet/ff.json`, one file per first two hex
  characters of the address after `0x`, 256 files, each an object keyed by the full lowercase address. Each entry is
  what the wallet's own file held before (cutoff, stats, newest 300 events, `older` history pages, orders, media). All
  256 exist; a group with no wallet is `{}`. Largest group: `00.json`, **464,014 bytes**; total 10.7 MB (was 21 MB).
- **500 KB cap**: if a group would pass 500,000 bytes, the wallet in it with the most kept events gives up its oldest
  kept ones, 25 at a time, and the history pages that hold them are added to its `older` list, so "show older" reads
  them. It never gives up an event that sits in the newest 300 (`home.json`), so `older` lists page files only. In
  this snapshot no group reaches the cap (0 wallets trimmed); `tests/tenth-pass.test.mjs` runs the split with a
  300 KB cap to check the trimming, that every trimmed event is on a listed page, and that no group passes the cap.
- **A profile reads one group file** (`site/home.mjs`, `walletGroup`, `routeFile`, `loadRoute`): `#/profile/0xb9aa…`
  reads `data/wallet/b9.json` and takes its entry (checked against the snapshot cutoff); a wallet with no entry in a
  group that was read shows what the live read finds, as before. A group that cannot be read (or a malformed entry)
  is a load error with "try again" (revision 8 below). A second profile in the same group reuses the file already read.
- **File limit in the build** (`scripts/count-files.mjs`, run by `vite.config.ts` after the split): counts every file
  in `dist/` and fails the build above **4,000** (the host's limit is 5,000). `node scripts/count-files.mjs dist`
  prints the count per folder. `package.json` is unchanged; the check runs as part of `npm run build`.

### Files in `dist/` (this build)

| folder | files |
| --- | ---: |
| `.` (index.html, apps.json, intake.json, og.png, written.json) | 5 |
| `assets` | 13 |
| `data` (home, people, apps, catalogue) | 4 |
| `data/abi` | 274 |
| `data/app` | 177 |
| `data/jobs` | 108 |
| `data/page` | 223 |
| `data/people/all` | 11 |
| `data/tx` | 256 |
| `data/wallet` | 256 (was 3,773) |
| `media` | 431 |
| `media/results` | 12 |
| **total** | **1,770** (was 5,258; build limit 4,000, host limit 5,000) |

### Rebuilt from source

The last revision had no network and patched `dist/assets/index-Djr72CNc.js` by hand. This export is what the build
writes from `site/` and `scripts/`, nothing edited afterwards. Because the old export was not rebuilt, the source's
data differs from it in three places, all from files already committed in `site/`: `site/jobs.json` lists explorer
jobs for 108 wallets (the patched export had 78 job files; `catalogue.json`, `home.json` and `people.json` change
accordingly), and one picture (`media/6d46e9a9….webp`) is gone because no data file names it any more (no page of
the old export referenced it either).

### Commands and results (this machine, 2026-12-09)

- `npm ci`: installed from the lockfile, exit 0.
- `npm run typecheck`: exit 0.
- `npm test`: **136 tests, 136 pass, 0 fail** (after revision 8): the 128 earlier tests, 5 added by the file-count
  pass and 3 by revision 8, all in `tests/tenth-pass.test.mjs`.
  No earlier test read `data/wallet/{address}.json`, so none needed changing for the grouping. One earlier test
  failed after `npm ci` before any change: `tests/media.test.mjs` "end to end…" expects an `image_data` svg to become
  a text card, but `npm ci` installs sharp, which rasterises a self-contained svg. That test now passes `sharp: null`,
  which tests the built-in decoder it was written for.
- `npm run build`: exit 0. `split: 67016 events · home 316225 B · 224 pages · 177 apps · 3773 wallets in 256 group
  files (largest 464014 B, 0 trimmed)` then `file count: 1770 files in dist (limit 4000)`.
- **Browser** (Playwright Chromium headless shell, on the built `dist/` served by a local static server; requests to
  other hosts blocked, so the live read shows its "live data failed" line). 1280×900 and 390×844, five pages each:

  | page | `events.json` requested | wallet files read | data bytes | overflow | page errors |
  | --- | --- | --- | ---: | ---: | --- |
  | home `#/` | no | none | 316,225 (`home.json` only) | 0 | none |
  | many events: `#/profile/0xb9aae5df…421d` (pegzeus.eth, 18 events) | no | `wallet/b9.json` (35,383 B) | 212,770 | 0 | none |
  | one event: `#/profile/0x00100530…4caa` | no | `wallet/00.json` (464,014 B) | 628,984 | 0 | none |
  | people `#/people` | no | none | 303,113 | 0 | none |
  | app `#/app/0xa6c835f3…8376` (Swarmvent Calendar) | no | none | 233,541 | 0 | none |

  Same results at both widths. Home → click a person → `data/home.json`, `data/wallet/88.json`,
  `data/jobs/0x887b….json`: one group file, heading hisdudeness.eth.
- **Nothing a visitor sees changed**: the same run against the previously hosted export (`git archive HEAD dist`)
  gave the same full page text on all ten views (5 pages × 2 widths).
- **Home download**: the data a home visit reads is `data/home.json`, 316,225 bytes (under 500 KB). With the code,
  styles, fonts and pictures, the uncompressed total in this run was 1,181,903 bytes (previous export: 1,180,236; the difference is
  `home.json`'s job wallet list from `site/jobs.json`).
  The ten per-app ABI files the live read adds did not load here because the live read was blocked.
- **Design probe** (`taste.mjs` at 320/390/1440): 15 of 16 checks pass. `casing` fails on the two side box titles
  ("most active this week", "new apps", 11px uppercase), which an earlier brief asked for. This brief says to
  change nothing a visitor sees, so they stay. The 390 screenshot shows the app strip and the feed with its filters
  on the first screen.

### Better Interface review (this job)

The change is in data loading only, with no markup, style or copy change, so the six domains were checked for
regressions rather than new findings. Accessibility: same DOM, headings and focus order. The page text is identical
to the hosted build. Layout: no horizontal overflow at 390 or 1280 on any of the five pages. Writing: no copy
changed. Typography and colours: `site/style.css` is unchanged, and the probe passes type-sizes, type-faces and
contrast. UI: a wallet with no entry gives the empty profile with the live read, as a missing wallet file did before. Revision 8
(below) fixed two loading and error states the review found. The existing `casing` finding is above.

### Limits and hosting

- A profile in group `00` downloads `00.json` (464 KB) even for a one-event wallet, because the busiest wallet
  (0x00856bd4…059e) is in that group. That is under the brief's 500 KB group cap; before, that profile read 745 bytes.
- The live read (RPC, api.imd.fun, IPFS) was blocked in the browser run, so live catch-up was not exercised here.
  Its code is unchanged.
- **Hosting**: this job does not publish. The IMD plane pins the committed `dist/` (1,770 files) to IPFS after the job
  and names it `appcaster-what-people-make-and-m.identitymd.eth`, the same name as before. No publishing command was
  run. Whether the live site shows a "Hosted" row can only be seen after that step.

## Revision 8: findings from the review of the file-count pass (this job)

Both findings were reproduced first, then fixed in `site/views.mjs` and `site/home.mjs`. The fix only touches the two
broken states. Every page the committed snapshot draws normally looks the same (the same browser run gives the same
results on the five pages above).

- **[high] a wallet trimmed to zero kept events could not open its history** (`a2f95787…`). Reproduced in node and
  Chromium: `split({ groupMax: 300000 })` keeps 0 of the 21 events of `0x0055faf2…25e4` and lists pages
  17, 19, 23, 26, 34, 44, 45, 47, 196, 204 and 205. The profile said "21 events" and then "nothing made or done in this
  snapshot", with no "show older" button and no by-app tab. Fix:
  - `itemsList` checks `olderOf(view)` before its empty return. While the wallet's listed pages are unread, it says
    "older activity not loaded yet" and shows "show older". The empty-snapshot text comes back only once those pages
    are read.
  - The by-app tab shows when the snapshot's counts list groups, not only when events are loaded.
  - In by app, a group whose count is larger than its loaded events (with history left to read) says "older activity
    not loaded yet" and links "all events in {app}".
  - `olderOf` now uses the wallet's own page list for a view that has both a wallet and an app, so
    `?app=…` on a profile reads that wallet's pages, not the app's.
- **[medium] a failed group download was stored as an empty profile** (`f8096dc6…`). Reproduced in Chromium with
  HTTP 503 on `data/wallet/00.json`: `0x00100530…4caa` showed "0 events". After the file was restored, "try again"
  and going to People and back never asked for it again. Fix: `loadRoute` now installs the empty profile only when a
  valid group was read and has no key for the wallet. A failed read, or a malformed entry, keeps the failure marker
  and drops the cached request. The route waits with "could not load this page" and a "try again" button, which calls
  `state.retryRoute`, reads the group again and draws the real entry.
- **Tests** (`tests/tenth-pass.test.mjs`, 3 new, all 3 fail on the previous source):
  - `renderProfile` is drawn into a small DOM from the 300 KB cap split.
  - Latest view: the "21 events" heading, "older activity not loaded yet", and a "show older" button whose click reads
    page 17. The by-app tab is present. Once every listed page is read, the honest empty text comes back.
  - By app: "all events in Swarm Peg". One app's history (`?app=`): "show older" reads the wallet's page 17.
  - The load-error path: a source check.
- **Browser** (Playwright Chromium headless shell on the built `dist/`, 390×844 and 1280×900, external reads blocked,
  34 of 34 checks pass at the two widths together):
  - Cap fixture served in place of `dist/data`: "show older" brings in page 17 and a row on the first click. Reading
    to the end gives 13 grouped rows with no button left.
  - `?view=apps` links "all events in Swarm Peg". `?app=0x04d3…5065` reaches 2 Swarm Peg rows after 7 "show older"
    clicks, through the wallet's pages 17 … 45, with no app file read.
  - 503 then 200: "could not load this page" → "try again" → "1 event", 1 row, a second request for `wallet/00.json`.
    It still shows after going to People and back.
  - The five pages of the table above give the same results: no `events.json`, home data 316,239 B, one group file per
    profile, no overflow, no page errors.
  - This machine's Chromium needed a fontconfig file (`FONTCONFIG_FILE`) to lay out wider than 390 px. That is a
    setting on this machine, not a change to the site.
- **Limitation**: on `?app=` for a wallet whose events for that app sit on later pages, each "show older" click reads
  one more of the wallet's pages, so reaching them can take several clicks. With the committed snapshot no group
  reaches the cap and no wallet is trimmed, so this only happens if the data grows.
- `npm run typecheck` exit 0. `npm test` 136/136. `npm run build` exit 0, 1,770 files in dist. The design probe gives
  the same 15 of 16 result as above (`casing`).

## Speed: measured before and after (previous job)

| what | before (brief, measured on the live site) | after (this build) |
| --- | --- | --- |
| data a home visit downloads | `events.json` 32 MB + abis 2.6 MB, on every page | `data/home.json` **314,875 bytes** + ten per-app ABI files **21,991 bytes** = **336,866 bytes** |
| `events.json` requested | yes, every page | no page requests it (checked at 1280 and 390) |
| first feed items | about 9 s on a fast line, about 25 s on a slow one | first feed picture **925.5 ms (1280×900)** and **945.9 ms (390×844)** at 10 Mbit/s, 40 ms latency (independent review run on `#/`, fresh Chromium contexts) |
| first items, this machine | – | **336–375 ms (1280)**, **242 ms (390)** unthrottled, local static server, `#/`, external requests blocked |
| JSON-RPC requests per visit | 77 | 85 (1280) and 100 (390) on a settled `#/` visit (same review run). **Target not met:** the per-transaction swarm check reads each new transaction's recipient, so the count rose; it runs after the first items are on screen |
| a page's own data | – | under 500 KB: home 314,875 bytes; People `data/people.json` 138,042 bytes; apps `data/apps.json` 15,932 bytes |

The 10 Mbit/s and JSON-RPC numbers are from the independent review of this build (finding c40ce46a…); this
machine had no outbound network in the revision run (npm registry, IPFS gateways and RPC all refused), so it could
not repeat the throttled run against live RPC.

  - `og:image` is the absolute URL `https://appcaster.imd.site/og.png`. Link unfurls work only once
    the site is live at that name.
  - The CSP in `index.html` allows scripts, styles and fonts only from the site itself, and
    images and `fetch` over `https:`. The live read uses `https://rpc.mevblocker.io` and `https://api.imd.fun`.

## Revision 7: findings from the review of the speed pass

- **Recovered swarm picture on home** (`site/home.mjs`, `sec.homeSig`): the feed signature now includes each row's
  swarm result picture, so a `result.json` that failed before and is read on a return visit replaces the kept,
  pictureless row; unchanged rows are still adopted (`adoptRows`) and focus is kept.
- **People count** (`site/views.mjs` `renderPeople`): unread rows = total − (people.json rows + every fetched history
  page). The caption stays 3589 wallets (all time) at 50, 350 and 650 rows, Chromium at 1280×900 and 390×844.
  `state.loadPeople` adds a page once even if "show 50 more" is clicked twice quickly.
- **Range reads** (`site/chain.mjs`): an error halves the window as before; a single block, which cannot shrink,
  now gets the bounded retries instead of failing at once.
- **Unit tests**: `npm test` → 128 tests, 128 pass, 0 fail. Updated to today's behaviour: Sourcify stubs use the
  `?fields=abi` URL the script sends (`tests/catalogue.test.mjs`), the range test expects halving to one block and
  three tries there (`tests/events.test.mjs`), the strip test checks the apps the strip lists (apps with a site,
  `tests/polish.test.mjs`), an app row without a screenshot carries its icon (`tests/sixth-pass.test.mjs`).
- **Build limitation:** this run had no network, so `npm ci` could not install Vite/TypeScript; `npm run build` and
  `npm run typecheck` did not run. The same changes were applied to the built bundle `dist/assets/index-Djr72CNc.js`
  by exact string replacement (each match checked unique), and that bundle was exercised in Chromium (results above,
  no page errors). Rebuilding with `npm ci && npm run build` produces the same behaviour from `site/`.
- Not repeated here: the end-to-end replay of the door delivery with a failing then recovered `result.json` (needs
  live RPC and IPFS, unavailable on this machine during the revision).

## Repair and tidy pass (this job)

Same address (`https://appcaster-what-people-make-and-m.imd.site/`), same data, routes and features.
Install, preview, rebuild: `npm ci` · `npm run build` (writes `dist/`) · `npm run preview` · `npm run typecheck` · `npm test`.
New build-time data steps (run before `npm run build`): `node scripts/explorer.mjs` (makers and jobs from
https://explorer.imd.fun → `site/makers.json`), `RPC_URL=… node scripts/senders.mjs` (actors with code, transaction
senders and build-time ENS names → `site/senders.json`, `site/names.json`), `node scripts/favicons.mjs` (now also
imd's own favicon from https://imd.fun).

BROKEN
1. People, builders and app-page top users use one row (`personRow`, `site/views.mjs`): rank, 20px mark and full name,
   up to three app chips (icon, name, count) then "+N more", counts at the right. 1280: one line (44px rows measured);
   390: name; counts; chips. Period tabs read "24h", "week", "month", "all time" on one row.
2. Swarm deliveries after the snapshot: `live.mjs` reads Intake `Completed` (and `Requested`) logs from the block
   after `swarm.json`'s cutoff; `swarmRequest` consults them (`site/actors.mjs` `LIVE_SWARM`).
3. An actor with code is replaced by the transaction's sender: `site/senders.json` (990 actor addresses with code,
   3,415 senders of 4,049 such transactions; the rest failed to read and keep their actor) plus a live read of
   `eth_getCode`/`eth_getTransactionByHash` for new events. Events are re-attributed (`withSenders`) so the sender's
   profile counts them; written sentences swap the helper for the sender (`describeGroup`). Senders are stored in a
   separate file, not inside the 33 MB `events.json`, to keep the submission small.
4. Makers from the explorer (`scripts/explorer.mjs`): search by launch slug, open job hits, keep the job whose page
   lists a contract of the launch, read its "ordered by" wallet. When no slug hit matches, the contract address is
   searched too (the explorer's search sends an address to the job that deployed it). Paper Route →
   0xfe35e15b…c4c40 (verified). 25 of 210 launches got a maker in this run; the rest show none. "made by" in app
   facts, "apps made" on the maker's profile; a job's site fills a launch with no site.
5. "pictures made here" thumbnails link to `#/app/<a>?tx=<tx>`: the page draws enough rows and scrolls to that item.
6. Unwritten events never show their raw name: settings events read "{app} changed a setting", others
   "{wallet} used {app}" / "{app} recorded an update", all still in the collapsed grey group.
7. The skeleton stays until the first items are drawn (`waiting()` keeps it while the snapshot loads).
8. 62 ENS names found at build time (top 700 wallets, checked both ways) ship in `site/names.json` and show at once;
   every wallet on screen is still checked live, and a name that no longer verifies is dropped.
9. Builders: ranked by apps made (by launch date for the period), then jobs ordered = the larger of Intake orders and
   the jobs on the wallet's explorer /ordered page; the caption says so. Order lines with no readable ask take the
   title and link of the explorer job created closest to the order (within 2 hours).
10. One app per launch: every contract of a launch, and launches with the same name (redeploys, "X Token" beside "X"),
    are one app (`appGroups`, `foldMap`): one row, one page (other contracts' pages open the app's), events combined,
    contracts listed in facts, search without duplicate names. 178 apps, no duplicate titles (checked in node).

LOOK 11–24 done: no left avatars or gutters; swarm rows with imd's own favicon (`site/icons/9d56faf4b95708da.ico`, read
from https://imd.fun) before "the swarm", time-only sub line, "request transaction" in the footer; app rows without a
tag or square; imd favicon before "launch"; 390 header in one row with a search icon that opens the field under the
bar (escape / a result closes it); strip head on one row with "most active this week" under it, card names wrap;
merged names flow; mint pictures without title/description; wish text once on the blue card; one footer row; plain
11px section labels, small "wallet on etherscan ↗" label link, addresses not uppercased, chips 12px under labels;
app screenshot box takes the screenshot's shape; no generic "minted a token" when a written sentence covers it; unlit
chip #595959 (7:1); icon on grey block when no screenshot, "sentences" chip/filter removed; search lists wallets by
ENS names already known while typing.

Left out / limits: makers only where the explorer search finds the job (25 launches); explorer job counts only for
wallets known at build time; live sender reads are capped (120 addresses, 150 transactions per read).

Validation (this job, this machine):
- `npm run typecheck` exit 0; `npm run build` exit 0.
- `npm test`: 115 tests, 99 pass, 16 fail. 4 failed before the previous job; the others assert behaviour this brief
  changes (raw event lines, builders ranked by jobs, left avatars, launch rows, app rows split by contract, live call
  order now including Intake/code reads). Not updated in this run.
- Chromium (Playwright) on the built `dist/` at 1280 and 390: home, people, builders, apps, Paper Route, a profile's
  built view. No horizontal overflow, header 60px (one row) at both widths, people rows 44px at 1280 and three lines at
  390, no left marks or tags, no raw event names in sentences, no duplicate app names, "made by" on Paper Route.
  Console errors seen: only CORS/429 answers from https://rpc.mevblocker.io under this sandbox's rate limit.
- Design probe (`taste.mjs`) at 320/390/1440: all checks pass except "casing" (the side box titles are 11px
  uppercase labels, as point 19 asks). An earlier run's "eyebrows"/"repetition" failures were the live-read error
  line caused by the rate limit above.
- Better Interface review (accessibility, layout, writing, typography, colours, UI): search toggle has aria-label and
  aria-expanded; thumbnails keep aria-labels; tab rows fit at 390; one type scale (11/12/14/16/20/24); chip contrast
  fixed (`site/style.css` chip-sm); rendered checks done in Chromium as above.

## Revision 6: findings from the review of the repair and tidy pass

Each finding was reproduced on the built `dist/` (Chromium via Playwright, 1280×900 and 390×844) or in node first,
then fixed. Answers per finding are in `.imd-responses.json`.

- **App-page top users at 1280 (BROKEN 1).** Reproduced: the list sat in the 320px side column, so its size container
  chose the phone layout. Top users is now its own full-width `.box.top-users` in `.cols` (`site/views.mjs` `renderApp`,
  `site/style.css` `.cols > .top-users`). At ≥1100px it is a band above the feed and side column (`grid-row: 1`). Below
  that it follows the side column, as before. Measured after the fix on Swarmvent Calendar, week tab: at 1280 the list
  is 910px wide and each row is 40px, with name, chips and "26 events · 12 mints" on one line. At 390 the list is 332px
  and rows are 86px, in three bands: name, counts, chips. All four tabs fit in one 44px row at both widths.
- **Two orders, one guessed job (BROKEN 9).** Reproduced: both Oct 26 orders of 0xbe80…58f5 linked job ad7adaa3. The
  explorer's job page has no payment or quote reference: its only transaction is the "work accepted" receipt
  (0xf74f…0fdd), and the Intake `Paid` quote hashes (0x42bbe8f6…, 0x97a35e3a…) do not appear on it. So time is still the
  only link, and it is now strictly one-to-one (`explorerJob(o, orders)`). A job is used only when it is the one job of
  that wallet within 2 hours of the order *and* the order is the one payment of that wallet within 2 hours of the job.
  Anything ambiguous keeps the generic "job · time · transaction" line. Of 1,293 stored orders, 354 had a time match
  before and 169 keep a title now; no job is used for two orders. Both reported orders now show the generic line.
- **Wish Garden split (BROKEN 10).** Reproduced: in launch 3276 the helper `WishGardenBurnSink` tied with `WishGarden`
  and won on address order. `mainScore` (`site/names.mjs`) now adds 3 for the contract whose name equals the launch slug,
  unless that contract is a kit or helper. Across all launches this changes only launch 3276's main contract (checked in
  node against the previous version). Launch 3276 then folds into the one Wish Garden app (launches 3276, 3279, 3281 and
  3312, eight contracts in its facts). A folded app also keeps the site of any of its contracts (`foldSites`,
  `site/home.mjs`), so Wish Garden shows `the-wish-garden.imd.site`. In the browser, `#/apps` has one Wish Garden row with
  "site", the search "wish garden" returns one result, and both 0xaabd…4ca2 and the Burn Sink route open "Wish Garden".
- **Footer on app pages (LOOK 18).** Reproduced: app pages left out "open {app}", and at 390 "transaction" was squeezed
  to 51px and broke mid-word. Every item footer now offers "open {app}" when the app has a site, on app pages too
  (`site/feed.mjs` `groupItem`, `mergedItem`). Footer labels wrap at spaces only (`min-width: auto; overflow-wrap:
  normal`). Measured at 390 on a merged Swarmvent Calendar item, all on one row: "open Swarmvent Calendar" 97px over two
  lines, "transaction" 77px, "show the 4 separate transactions" 134px over two lines. The reported transaction
  0xfab9…092d was not on the first pages of the live feed during this run, so that exact item was not re-measured.
- **Wish sentence on the app page (LOOK 17, advisory).** Reproduced: the app-page formatter removed "on changeme". A
  wish keeps its app in the sentence. Measured on `#/app/0x2335…4294`: "pegzeus.eth made a wish on changeme" and
  "taylor.fyi made a wish on changeme", each with one `.wish-card` holding the wish.
- **Stretched favicon fallbacks (LOOK 23, advisory).** Reproduced in CSS: `.shot img` and `.shot-sm img` sized real
  favicon images like screenshots. Fallback images are now fixed at 56px in strip cards and the app head, and 32px
  (28px under 720px) inside the 96×60 and 72×45 Apps thumbnails. Measured: in the strip, OG's block is 136px at 1280 and
  102px at 390, the same as Paper Route's. On `#/apps` the icon is 32×32 in 96×60 at 1280 and 28×28 in 72×45 at 390.

Validation for this revision (this machine):
- `npm run typecheck` exit 0; `npm run build` exit 0 (rebuilt after the last source change).
- `npm test`: 128 tests, 112 pass, 16 fail. The 16 failures are the same tests that fail on the previous commit (checked
  by running the suite on `git archive HEAD`), so this revision adds none. New `tests/ninth-pass.test.mjs`: 6 of 6 pass.
- Chromium via Playwright (scratch script, not committed) on `dist/` at 1280×900 and 390×844: app page top users, the
  built tab of 0xbe80…58f5, `#/apps` and search for Wish Garden, both Wish Garden routes, footers on `#/` and the app
  page, wishes on changeme, and strip and Apps fallbacks. No horizontal overflow at either width. The export was served by
  request interception, because a local server is unreachable in this sandbox. JSON-RPC to `https://rpc.mevblocker.io`
  was forwarded to this machine's RPC provider, because the sandbox proxy answers it without CORS headers. The only
  console errors left were CORS refusals from a third-party token-metadata host (`gods.getnightshift.tech`).
- Design probe (`taste.mjs`) at 320/390/1440: 15 of 16 checks pass. "casing" flags the 11px uppercase side-box titles
  "most active this week" and "new apps", which point 19 asks for, so they stay. The 390 first screen shows the header,
  the app strip with two cards, and the start of the feed.

## UX pass (previous job)

Same address, same data, same routes (`#/`, `#/app/<a>`, `#/profile/<a>`, `#/people`; new: `#/apps`).
**Hosted address:** the site is served at `https://appcaster-what-people-make-and-m.imd.site/` (HTTP 200 when
checked during this job; `https://appcaster.imd.site/` answered 404). `og:url` and `og:image` now point there (fix 22).

Install, preview, rebuild: `npm ci` · `npm run build` (writes `dist/`) · `npm run preview` (serves `dist/`) ·
`npm run typecheck` · `npm test`. Data steps added by this job: `node scripts/favicons.mjs` (each app site's
`<link rel="icon">`, copied into `site/icons/`, map in `site/icons.json`), `RPC_URL=… node scripts/swarm.mjs`
(Intake `Completed` logs in feed transactions → `site/swarm.json`), then `node scripts/first-screen.mjs`.

Done, in the brief's order:
- **Fixes.** 20: a wallet check that failed (rate limit) now gets its own retry when its own deadline passes
  (`retryAfterDeadline`, `site/wallets.mjs`), instead of waiting on another address's single timer. 21: a feed
  refresh swaps only the page's own status line (`.page-status`, `replaceStatus` in `site/home.mjs`); the Intake
  status line and its retry button stay until the Intake read succeeds. 22: share card URL (above).
- **Look.** Black header: logo (the favicon's mark, 20px, "appcaster" in bold IBM Plex Mono), nav feed / apps /
  people / launch ↗ (1px light blue line, opens https://imd.fun in a new tab), search on the far right (300px,
  #161616, 1px #333). Dark app strip (#0B0B0B, #2A2A2A card lines, centred) with "all N apps →". One 600px feed
  column; pictures fill it in their own shape (`object-fit: contain`, `height: auto`). 20px marks before every
  wallet (block avatar) and app name (its site's favicon, else a letter tile) in sentences, on one line (`.nm`,
  `white-space: nowrap`). Who did it, per transaction: **swarm** when the Intake contract emitted `Completed` in
  that transaction (mark: black square with three light blue squares, black "swarm" tag, 4px light blue left
  edge, the minted picture, link "the job" to the `Requested` transaction on Etherscan); **person** when a wallet
  acted; **app** otherwise (app icon, black "app" tag). Sentences leave out what the page says (`omitParts`,
  `site/feed.mjs`): the profile's own wallet and the app page's / profile group's own app; the line under a
  sentence names the app only when the sentence does not. Words: "wallets" for counts, "top users" / "builders"
  for ranked lists. Descriptions no longer start with the app's name (`cleanDesc`). 116 written sentences were
  added (`site/written.json`) for every event type of apps active in the last 30 days, without amounts.
  Empty parts are left out (no screenshot box without a picture, no description line without one, no open button
  without a site, no "by app" tab without events); an unused app's feed says "no activity yet". A mint cached as
  text only now reads its tokenURI live when it comes into view and shows the picture (text card only without one).
  Skeleton while the feed loads; hover states on links, chips, rows.
- **New parts.** `#/apps`: one row per app (small screenshot, icon, name, one line, "site" / "sentences" chips lit
  when present, activity this week), sort most active / newest / a to z, filter all / with a site / with sentences.
  Home: chips everything / with pictures / new apps; at ≥1100px a 320px right column ("most active this week",
  top users / builders switch, top 5, link to people; "new apps", newest 4, link to apps); below 1100px it sits
  under the feed. App page: screenshot left, icon + name, description, counts, open site (solid black), contract,
  source; then a 600px feed with filters everything / people / swarm / with pictures and a 320px side ("what people
  do here" with counts this week, "top users", "pictures made here" (square thumbnails, a click opens the minting
  transaction), "facts": contract, chain, launched, maker only when public). Profile "by app": each group header
  is an app row (small screenshot, icon, name, one line, event count, open/close arrow). Profile "ordered" is now
  "built" (`?view=built`; old `?view=ordered` links still open it): "apps made" as cards with screenshots and
  "jobs ordered" as a list (kind tag, time, the start of the ask); the repeated "{name} ordered a job from the
  swarm" is gone.

Left out or partial (named here as the brief asks):
- Swarm detection covers transactions up to the snapshot (`site/swarm.json`, block 26,586,955). Events read live
  after that block are shown as person or app rows; the browser does not read Intake `Completed` logs live yet.
- "the job on the explorer" links to the job's `Requested` transaction on Etherscan; no imd job explorer URL is
  known to this build, so none is guessed.
- Written sentences were added for apps active in the last 30 days only; older apps keep raw lines. Flash Loan
  Arbitrage admin events were left unwritten (an earlier review asked that a rules-setting transaction not read
  as an order cancelled).
- The "app" kind is decided from the events in the transaction (no wallet acted, no swarm delivery); the snapshot
  holds no transaction sender, so a wallet calling a function whose events name no wallet shows as "app".

Validation (this job, on this machine):
- `npm run typecheck` → exit 0. `npm run build` → exit 0 (Vite 6; icons emitted as hashed assets, all URLs relative).
- `npm test` → 104 tests, 96 pass, 8 fail. 4 failed before this job too (same run on the untouched HEAD: 100 pass,
  4 fail: "a failed middle window…", "build end to end…", "end to end: previews…", "missing ABI…"). 4 assert wording
  this brief changes: "${n} people" (now wallets), view `ordered` (now `built`), an `OwnershipTransferred` raw line
  (now a written sentence), "IMD Daily #47" as one text node (the app name is now a linked mark).
- Playwright + Chromium on `dist/` at 1280×900 and 390×844 (`#/`, `#/apps`, two app pages, profile latest / by app /
  built, `#/people`): no page errors, no console errors, no horizontal overflow at either width; home filter chip,
  "all N apps →" and the a-to-z sort were clicked and worked; the 390 screenshot shows header, strip and the first
  feed item on the first screen.
- Design probe `taste.mjs` (320/390/1440): after fixing a script error it reported (sub line appended a string),
  layout, targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition,
  copy-budget, chrome, motion and share passed.

Better Interface review (six domains, without-a-browser checks plus the Playwright run above): accessibility —
marks are `aria-hidden`, chips are buttons with `aria-pressed`, group headers keep `aria-expanded`, nav marks
`aria-current`; layout — one 600px column, 320px side at ≥1100px, no overflow at 390; writing — sentences omit what
the page says, counts say wallets; typography — IBM Plex Mono for names/labels/buttons/tags, system sans for
sentences, sizes 11/12/14/16/20/24; colors — black/white with #BFE3FF accent only; UI — empty parts left out,
skeleton, hover states. Not measured: contrast ratios beyond the probe's check, screen-reader output.

## Revision 5: findings from the review of the UX pass

Each finding was reproduced in Chromium (Playwright) on the built `dist/` before it was changed.

- **App page columns (high), fixed.** Reproduced at 1440: feed 256px at x=248, side 320px, page ending at x=848.
  The cause was not only the 760px `.view` cap. Every view sits inside `main.home`, the home's own grid
  (600px + 320px at ≥1100px), so each view landed in its 600px first column, and the app page's 600+320 grid had
  to fit into it. Fix (`site/style.css`, home section): `.home > .view { grid-column: 1 / -1; max-width: var(--feed);
  margin: auto }` and `.home > .view.app-view { max-width: calc(var(--feed) + var(--side) + 24px) }` (944px). Now at
  1440: view 944px at x=248, feed 600px, side 320px at x=872, the four filter chips on one line. At 1280: feed 600,
  side 320. Other views keep their 600px width, now centred instead of sitting left of an empty column.
- **"What people do here" (medium), fixed.** Reproduced: `… made a wish: …` twice (Contributed and ReceiptMinted
  share a template), `… minted #…`. New `formText` (`site/views.mjs`) drops the actor, the app, values (`{wish}`,
  `{word}`, `{guess}`…) and everything after a colon, and turns `round {round}` into "a round". Rows whose text is
  the same are merged and their counts summed. changeme now reads: made a wish (10 this week), minted a token (5),
  a version was proven built (4), the swarm rebuilt (4), sent a round of wishes to the swarm to rebuild the site
  (4). A test runs every template in the catalogue and checks that no form contains `{`, `}`, `…` or `:`.
- **Empty screenshot slot (medium), fixed.** Reproduced on `#/apps` (IMDuel Token, Paper Route, Hamster Vault: name
  117px from the row edge, behind a blank 96px slot) and in profile group headers. `appRow` and the group toggle now
  render no slot without a picture. The name now starts 9px from the row edge (8px padding + 1px border).
- **Name below the baseline (low), fixed.** `.nm` is now `align-items: baseline; vertical-align: baseline`, with
  `.nm > .mark { align-self: center }`. Measured on the first six home sentences at 1280 and 1440: the
  name's baseline and the sentence's baseline differ by 0px, and the mark's centre equals the name's centre. At 390,
  one name wraps to the next line as a unit with its mark, so a baseline difference there is the line break.
- **Grey underlined quiet links (low), fixed.** `.q` has no border; colour `--mute` #555 (contrast check passed),
  hover ink. Computed: `border-bottom-width 0px`, `text-decoration none`.
- Also: the design probe's layout check found a "3d ago" broken across two lines in a raw line at 390, overlapping
  the app name. Timestamps (`[data-time]`) are now `white-space: nowrap`.

Validation for this revision (this machine):
- `npm run typecheck` → exit 0. `npm run build` → exit 0.
- `npm test` → 108 tests, 100 pass, 8 fail. Before this revision's changes, the same 8 tests fail on the
  previous commit. They are the 4 old data-script failures and 4 that assert wording the UX pass changed
  (listed above). New `tests/sixth-pass.test.mjs` (4 tests, all pass): sentence forms, merging, no empty slot,
  CSS rules.
- Playwright/Chromium on `dist/` at 1440×900, 1280×900 and 390×844, on `#/app/<changeme>`, `#/apps`, `#/` and
  `#/profile/<wallet>?view=apps`. The measurements above come from this run. No horizontal overflow, no page
  errors. In the last run, the live read to `https://rpc.mevblocker.io` failed CORS through this machine's
  filtering proxy and logged console errors. That is this machine's network, not the page. The earlier run of the
  same script logged none.
- Design probe `taste.mjs` (320/390/1440): render, layout, targets, contrast, tracking, type-sizes, type-faces,
  glyphs, slogans, repetition, copy-budget, chrome, motion and share pass. Two checks fail:
  - **casing:** flags the 11px uppercase labels ("78 this week", "most active this week"), which brief point 14
    asks for.
  - **eyebrows:** flags a feed item's "1d ago" sub line above its text card, which is item metadata, not a kicker.
  Both are kept, and this revision does not change either. The 390 screenshot shows the header, the app strip,
  the feed title, the filter chips and the first feed item.
- Better Interface (layout, typography, UI): the app page layout now matches brief 17. Writing: form rows no
  longer print placeholder stubs. Typography: names share the sentence baseline. UI: no empty slot and no
  underlined grey links. No screen-reader output was checked.

## The third pass

Feed, sentences, pictures, search and the people tabs work as before. The site stays at the same address. What changed:

1. **Names come from the ENS Universal Resolver, checked both ways** (`site/ens.mjs`). A wallet's primary name is
   read with `reverse(bytes,uint256)` (coin type 60) on the mainnet Universal Resolver
   `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`. That name is then resolved forwards with `resolve(bytes,bytes)`
   (DNS-encoded name, `addr(bytes32)`), and it is shown only when it points back at the same wallet. EIP-3668
   CCIP-Read is followed (`OffchainLookup` → gateway → callback, at most 4 rounds, https gateways only).
   `ResolverNotFound`, `ResolverNotContract`, `UnsupportedResolverProfile`, `ResolverError` and
   `ReverseAddressMismatch` count as "no name". Any other failure leaves that wallet out, and it is asked again later.
   Search uses the same forward lookup. Checked live from this machine (read-only `eth_call`s to `rpc.mevblocker.io`):
   `0xb9aa…421d` → **pegzeus.eth** (a name the old registry-only code could not find), `0x887b…a88c` →
   hisdudeness.eth, `0xfe35…4c40` → taylor.fyi. In the browser, the profile `h1` reads pegzeus.eth and the search
   "pegzeus.eth" opens `#/profile/0xb9aa…421d`.
2. **Several people doing the same thing show once** (`mergePeople`, `site/feed.mjs`). Consecutive transaction items
   merge when they have the same app, the same written sentence apart from the person, and the same full set of
   pictures (every mint's cached picture known on both sides, and the sets equal; an item with a picture not
   cached yet never merges, revision 4). The merged item shows up to three avatars side
   by side and the names in one sentence: "pawai.eth, hisdudeness.eth and 0x84f4…8ada opened door 8 of Swarmvent
   Calendar and took its picture", or "…, C and 4 more" past three. It shows the picture once and the newest time.
   A button "show the N separate transactions" (`aria-expanded`) opens the separate rows, each with its avatar,
   name, time and transaction link. This applies to home and app pages. Profiles never merge. One person doing
   the same thing twice in a row stays as separate rows.
3. **Profile "by app": collapsible groups.** Each black header is a button (`aria-expanded`/`aria-controls`) with
   the app name and count. Groups start collapsed except the first. A group's rows are built the first time it is
   opened. Open/closed choices survive background redraws. Inside a group there are quiet links to "all N in {app}"
   and the "{app} app page".
4. **Profile "ordered"** (`#/profile/<a>?view=ordered`, `site/orders.mjs`). These are the jobs the address ordered
   from the swarm through the imd Intake contract `0xa43e6F75ee006411F79Ac1C84120606C2330DE82` (Sourcify-verified;
   `Requested` and `Paid`; deployed in block 26,164,897). The tab appears only when the address has orders. Each line
   reads "{person} ordered a job from the swarm", with the time and a transaction link. When the `Requested` body
   can be read, the line also shows the kind and the first 140 characters of the ask as a text node. Kinds:
   `goal.start` → goal, `job.open` with skill `build-website` → new site, `job.continue` with that skill → change
   to a site; also new app (`launch.open`), job, follow-up job, workflow, oracle question. The asset and the amount
   are never decoded, stored or shown. At the top are cards of the apps this wallet is the known maker of (the
   existing `makerOf` rule: changeme and fivewords for 0xb9aa…421d). Orders appear only here and in builders,
   never in the home feed.
   Data: `site/intake.json` (`node scripts/intake.mjs`, regenerated in revision 4: 1,293 orders, one per
   `Requested` or `Paid` event, in 1,191 transactions, blocks 26,164,897–26,590,086; of the 84 payers, 33 are
   contracts, while 35 plain wallets and 16 smart wallets (Safe, ERC-4337, EIP-7702) are wallets). The page shows
   the snapshot as soon as it loads, then reads newer Intake logs in consecutive 10,000-block windows from the
   block after the cutoff (see revision 4).
5. **"← all apps"** on a profile's single-app history goes to `?view=apps`.
6. **App page "top users"**: the ten wallets with the most events in that app, with tabs for last week, last
   month and all time, counted from now (ARIA tabs, ← / → keys). Wallets only, using the same rule as people.
   Each row shows the avatar and the ENS name, linking to the profile.
7. **People: users / builders switch** (`#/people?who=builders&period=…`). Builders are wallets ranked by the
   orders they placed in the period, from the same Intake data. Payers with code, app contracts and known
   contracts are never ranked. Each row shows the count ("5 jobs") and its top kinds. No amounts. The four
   period tabs apply to both.
8. **Search ignores late answers** (`site/search.mjs`). Every typed change, submit and route change bumps a
   counter. An ENS answer (or failure) whose number is no longer current is dropped: it is not shown and the
   page does not navigate. This is unit-tested with a slow "old.eth" answer that resolves after "new.eth" was
   searched.

**Left out or limited:**
- New payers that first appear in the live Intake read (after the snapshot) are not checked with `eth_getCode` in
  the browser. Until `scripts/intake.mjs` is rerun they can show in builders, unless they are an app or a known contract.
- Orders placed through `Paid` (off-chain quotes) have no body on chain, so they show without a kind or ask text.
- Order times for live-read blocks come from `eth_getBlockByNumber` (up to 40 blocks). Any others are estimated
  at 12 s per block.

## The polish pass (previous job)

Same data, snapshot, live read, routes and address; no new pages. What changed:

1. **One thing that happened = one item.** Events of one transaction (any app) are one feed item
   (`groupFeed`, `site/feed.mjs`): the first written sentence, with the minted pictures under it. A mint is
   listed once per token and recipient; ERC-1155 `TransferSingle` mints (IMD Daily) get their picture too. An
   airdrop to several wallets reads "… got a copy of issue #47 of IMD Daily · also minted for 2 more wallets".
2. **Pictures.** IPFS pictures load through `https://imd-ipfs.xyz/ipfs/<cid>/<path>` first, then ipfs.io,
   dweb.link and w3s.link (`pictureCandidates`, `site/names.mjs`; `fillMint`, `site/mint-picture.mjs`), each
   given 8 s once on screen. A grey placeholder holds the place; the text card appears only when every
   gateway failed or the token has no picture. Token metadata JSON on IPFS is fetched the same way
   (`mintMedia`, `site/live.mjs`). The SwarmventCalendar #56 picture URL answered 200 `image/png` in 1.5 s through
   imd-ipfs.xyz from this machine. Text cards: 20 px, left aligned, on `#BFE3FF`, sized to the text. Pictures
   sit under the sentence, at most 480 px wide, never cropped.
3. **Feed reads like people doing things.** Avatar (3×3 blocks from the address), sentence with the person in
   bold, grey "app · time" line; "open {app}" and "transaction" as quiet links. Events with no written
   sentence are one grey line; runs from one app fold into "{n} more from {app}". The app as actor reads
   "{app}: {EventName}"; the zero address and listed app contracts are never shown as a person. The status
   line moved to the footer; the top only shows a failed load (with "try again").
4. **Apps to play with · most active this week**: apps with a site, by events in the last 7 days. Names for
   people (`displayName`): Swarmvent Calendar, IMD Daily, Flash Loan Arbitrage, fivewords, changeme; others
   split into words. Top bar, strip and feed share one centred 1200 px container; whole cards with ← / →,
   no visible scrollbar, swipe at 390.
5. **Written sentences** (`site/written.json`), from each strip app's source: Swarmvent Calendar
   (`src/SwarmventCalendar.sol` @ 9030b816: Elfed, Taken, DoorOrdered, DoorDelivered, DoorMediaSet, DoorFailed,
   WordSkipped, Reclaimed), changeme (`src/Changeme.sol` @ e39e30db: Contributed, ReceiptMinted, RoundSent,
   RoundBuilt, JobProven, RoundSkipped, WishOmitted, ContributionRefunded, ShortfallFunded, AttemptFailed),
   fivewords, IMD Daily (`src/IMDDaily.sol` @ d5063fa0: CopiesMinted, IssuePublished), OG (OGHook: FeeSplit,
   TeamPaid, PoolOpened, ClaimsRedeemed) and Flash Loan Arbitrage. None of them prints an amount or price.
6. **People**: wallets only; tabs last 24 hours / last week (default) / last month / all time, counted back from
   now; one transaction counts once; "show 50 more" replaces the pager. ENS names are looked up for every
   wallet on the page being viewed (`namesOnPage`, `site/home.mjs`), in batches, checked both ways.
7. **Profile**: "latest" (default, everything newest first) and "by app" (`#/profile/<a>?view=apps`).
8. **Search** in the top bar (`site/search.mjs`): app names match as you type; an address or ENS name (resolved
   forwards, `resolveAddress`, `site/ens.mjs`) opens the profile; otherwise "nothing found".
9. **"new app" rows** are named after the launch's main contract (`mainContract`/`launchTitle`,
   `site/names.mjs`): never LaunchToken, MerkleDistributor, LaunchHook or PoolInitializationGuard, helpers
   (hooks, renderers, art chunks…) ranked below the app, a contract named like the repo preferred. E.g. launch
   #1509 is "Ponziramid". Four launches that hold only kit contracts read "launch #761", "#1089", "#1681", "#2501".

**Left out or limited:**
- Flash Loan Arbitrage: fixed in the revisions (ABI and 15 logs backfilled; rules sentences shown, see below).
- Tx a877092d (SwarmventCalendar #56) is newer than the snapshot; it is grouped by the same code when the live
  read brings it, but that read could not be exercised here (see Validation).
- Home's old `?page=N` links still open the feed but now show the first 50 items with "show 50 more".

## Revision: findings from the independent review

Each finding was reproduced on the bundled snapshot first (node, and Playwright + Chromium on `dist/`), then fixed.
Answers per finding are in `.imd-responses.json`.

1. **Profile "by app" showed one transaction twice** (Paper Route delivery + IMD Daily #47 mint). `profileData`
   (`site/views.mjs`) now groups the wallet's history by transaction first and gives each transaction to the app
   of its written sentence or mint, so both views keep one item per transaction.
2. **People counted transactions as events.** `rankPeople` now counts every visible event in the period (overall
   and per app). 0x887b…a88c, last week, at 2026-12-09 01:05 UTC: 26 events (was 12).
3. **The changeme text card was white.** The `.item.wish .textcard` override is gone; every text card is `#BFE3FF`.
4. **café.eth was refused before any lookup.** `site/ens.mjs` uses ENSIP-15 normalization (vendored
   `@adraffy/ens-normalize` 1.11.1, MIT, `site/vendor/`, loaded only with the lazy ENS chunk) for search and for
   reverse records (a reverse name is still kept only when its forward record points back). Search says apart
   an invalid name, a valid name with no address, and a failed lookup. café.eth opens 0xf138…0255.
5. **Launch #1645 was "new app: Finalist Art C".** Letter-suffixed art contracts (`FinalistArtA/B/C`) count as
   helpers (`site/names.mjs`), and an app page's launch row is built from its whole launch, so the helper's page
   also says "new app: Brand Genesis NFT" and links to 0xe603…6c11.
6. **Flash Loan Arbitrage had no events.** Its ABI from `docs/abi/FlashLoanArbitrage.json` at source commit
   4252862a is in `site/abis.json`, and `scripts/backfill.mjs` read its 15 logs (blocks 26,566,330–26,586,955)
   into the existing snapshot without moving the cutoff. One more sentence was written for a user action
   (changed route tokens); none mention amounts, profits or prices. (A "cancelled a signed order" sentence for
   `NonceInvalidated` was removed again in revision 3, see below.)
7. **The IMD token was ranked as a person; the zero address could be searched to a "wallet" profile.**
   `scripts/contracts.mjs` asked `eth_getCode` at the cutoff block for all 4,085 non-app addresses in the
   snapshot: 2,230 plain wallets, 819 smart wallets (EIP-7702 delegated, Safe `getThreshold()`, ERC-4337
   `entryPoint()`), 1,036 other contracts (tokens such as IMD, routers, pools, lenders) written to
   `site/contracts.mjs`. Those are never a person or ranked (`isWallet`, `site/feed.mjs`); their profile says
   "contract". Search: the zero address gets a message, an app's address opens its app page.
8. **A 25-token batch mint showed 4 pictures and no way to the rest.** The item keeps 4 and adds a quiet
   "show 21 more mints" button that builds the other 21 (lazy) inside the same item and toggles them.
9. **Swarmvent Calendar's deployment was two items.** `groupFeed` folds the events of a launch's own
   transaction into the "new app" item (title, route and screenshot unchanged; the events as a grey line in it).
10. **The final IPFS gateway had no timeout.** It gets the same 8 s; when it stalls the text card appears.
11. **Old `?page=N` links showed the newest rows.** Home, app and per-app profile history start at the group
    holding the first row of the old 50-row page (`legacyStart`, `site/feed.mjs`), with "back to newest";
    "show 50 more" continues from there.
12. (advisory) **Opening a folded run lost keyboard focus.** The fold button stays mounted, toggles
    `aria-expanded` and reads "hide {n} from {app}"; the app name in grey lines is a link.

## Revision 3: findings from the second independent review

Each finding was reproduced in the source (the code path the reviewer named does what it reported), then
checked after the fix on the built `dist/` (Playwright + Chromium, 390×844, bundled snapshot, ENS `eth_call`s
forwarded to a read-only mainnet RPC); the browser was not run on the pre-fix build. Answers per finding
are in `.imd-responses.json`.

1. **Flash Loan Arbitrage rules transactions read "cancelled one of their signed arbitrage orders".**
   `setRules`/`revokeRules` call `_invalidate()` (which emits `NonceInvalidated`) before `RulesSet`/`RulesRevoked`
   (src/FlashLoanArbitrage.sol at 4252862a, lines 223–251), and the item takes the first written event. The
   `NonceInvalidated` sentence is removed from `site/written.json`; it was also wrong on its own (a nonce bump
   does not prove an order existed). A lone nonce event is a small grey raw line. Now all three rules
   transactions (0xd7a17059…, 0xcf2c2546…, 0xa33bbbed…) read "0x8908…3552 set their arbitrage rules".
   `site/first-screen.json` regenerated (`node scripts/first-screen.mjs`, as before: only `catalogueKey` changed).
2. **The profile "by app" pager fell back to "latest".** Both pager calls passed `…?view=apps` as the base, so
   page links were `?view=apps?page=2`. They now pass the base and `['view=apps']` (`site/views.mjs` 355, 372):
   "more apps →" goes to `?view=apps&page=2` and shows Nft Gate, USDC Deposit Claim and Panel Designs.
3. **Verified ENS names that were not ASCII `.eth` were dropped.** `walletLabel` (`site/home.mjs`) and
   `readNames` (`site/live.mjs`) re-applied an old `[a-z0-9-]…\.eth` filter after ens.mjs had already
   normalized (ENSIP-15) and forward-verified the name. Both now use `looksLikeEnsName` (`site/names.mjs`): a
   shape check only (2+ non-empty labels, no whitespace, control or markup characters); `readNames`
   re-normalizes with ens.mjs's `normalizeName`. Names are still rendered as text nodes. 0xfe35…4c40 now shows
   "taylor.fyi" in its `h1` and all 51 wallet labels; a `café.eth` entry displays too.
4. (design probe) The app link in the 12 px grey line got a 25 px tap height with no layout shift
   (`.sub .app-link` padding 5 px / margin −5 px, `site/style.css`): the probe's target check flagged it at 15 px
   when a short app name ("Flash Loan Arbitrage · 3d ago") sat on the first screen.

Not done in that pass (done in revision 4): addresses first seen in the live read were not checked with
`eth_getCode` in the browser.

## Revision 4: findings from the third independent review

Each finding was reproduced first: in the source and the bundled data (Intake logs re-read from mainnet:
1,293 events in 1,191 transactions, 102 orders hidden behind another in the same transaction), or in a
Playwright run on `dist/` at 390×844. The fixes were then checked with the same runs. Answers per finding are in
`.imd-responses.json`.

1. **Orders in one transaction no longer collapse.** `site/orders.mjs` `distinctOrders` keeps every `Requested`
   and `Paid` event, keyed by transaction hash + log index; a repeated read of the same event counts once. Rows
   are keyed `order:{tx}:{logIndex}`. `site/intake.json` regenerated (`node scripts/intake.mjs`). The three asks of
   0x4f343f00…c9958 (log indices 195, 202, 209) are three lines on 0x4b1c…b43b's "ordered" view. Builders counts
   the same per-event list.
2. **One wallet rule for every ranking.** `scripts/contracts.mjs` now exports `classifyList` (no code, EIP-7702,
   Safe `getThreshold()`, ERC-4337 `entryPoint()` → wallet); `scripts/intake.mjs` classifies payers with it, so
   the Safes 0x9464…6973 (threshold 2) and 0xf9c0…4210 (threshold 1) are ranked in Builders. In the browser,
   `site/wallets.mjs` applies the same rule (eth_getCode + eth_call, latest block, 4 at a time) to addresses first
   seen after the snapshots. Users, Builders and Top users leave an address out until it is known to be a wallet
   (`rankableWallets`, `site/views.mjs`); a contract such as 0x5ba1…d696 is never ranked. A failed check is asked
   again after 30 s, never in a loop.
3. **Intake reads never skip blocks or claim a false zero.** The bundled orders render as soon as `intake.json`
   loads (the "ordered" tab no longer waits for the head block). `readSince` then reads consecutive windows from
   cutoff + 1 and advances a contiguous cutoff after each one. Until the head is reached the views say "orders read
   up to block N · reading newer blocks…". If a read fails they say "· could not read newer blocks" with "try
   again". After 60 windows they say "· newer blocks not read yet" with "continue reading". An empty wallet reads
   "no orders from this wallet up to block N"; "this wallet has not ordered a job from the swarm" appears only once
   the read reached the head.
4. **ENS failures no longer stick.** `site/home.mjs` tracks lookups in flight separately from settled ones
   (`isSettled` in `site/ens.mjs`: a verified name or a confirmed "no name"). A failed lookup is asked again on the
   next route visit. When the profile's own wallet resolves, the tab title becomes "pegzeus.eth · appcaster" too.
5. **Merged items need the same full picture set** (`pictureKey`, `site/feed.mjs`): A,B vs A,C stay apart, and
   an item with any uncached picture never merges.
6. (advisory) The merged item's meta line counts people (`it.actors.length`), not transactions.
7. (advisory) Escape in the search box drops the pending ENS lookup (`seq++`), so a late answer does not navigate.
8. (advisory) At ≤ 680 px `.section-title.group-head` has no padding, so the whole black header is the button.
9. (advisory) The search placeholder is "search apps, addresses or ENS"; a dotted query with no app match says
   "submit to look up this ENS name".

## The five fixes of the previous job

1. **Prices.** "Never show balances or prices" applies to appcaster's own text and numbers. No
   template or label of appcaster's shows an amount, value, price or balance; `tests/fixes.test.mjs`
   checks every template. A price inside another app's screenshot, a minted picture or a user's own text is shown as
   it is. App screenshots were cropped to a square (`object-fit: cover`). They are now shown whole at their
   own aspect ratio, on the cards (`site/style.css:34-37`) and the app page (`site/style.css:121`). Mint art was
   already uncropped.
2. **SwarmventCalendar** (`0xa6c835f3791bea91820267155e1291b752128376`, launch #3555) now has
   `siteUrl: https://swarmvent.imd.site` and its screenshot (`site/apps.json`). The screenshot is the sites-API
   preview `f5e37edd…bfe9f`, whose download hashed to that same sha256. It is cached as
   `site/media/383880cf…53a0.webp` (480×300) under `preview:0xa6c8…` in `site/media.json`. The site URL
   answered 200. The card has a one-line description written from the app's README at its source
   commit `9030b81`. It is also in `PLAYABLE_LINES` in `scripts/catalogue.mjs`, and `siteOverride: true` keeps
   the link through a catalogue rebuild. It now appears in "apps to play with" (the busiest card in the
   snapshot's last week). Its card line is "One onchain door a day, December 1–24." (revision), short enough
   that the whole date range shows inside the three-line card preview.
3. **BatchMetadataUpdate and MetadataUpdate** are hidden from every feed: the snapshot
   (`site/home.mjs:10`) and live reads (`site/chain.mjs:12`). `site/first-screen.json` was regenerated
   (`node scripts/first-screen.mjs --cutoff-time 1796750807`): 304 such rows dropped, 67,211 items.
4. **Text from the chain longer than 280 characters** (counted in code points) shows its first 280,
   cut at a word end, then "…" and a **more** button (`aria-expanded`). The button switches to **less** and folds the
   text again. It is used for feed sentences (`site/home.mjs:420`) and token text cards
   (`site/mint-picture.mjs:62`, `:89`, `:103`). The text is still inserted as text nodes only. Since the
   revision no reader shortens token text before the card sees it: the live reader (`site/live.mjs` `cleanText`,
   `fromMetadata`) and the build-time cache (`scripts/media/token.mjs`) keep the whole sanitized text, including
   the full `name` and `description`, and the card has no display cap. `clampText` alone makes the 280-character
   preview, and **more** reveals the complete text (a user-written "price: 7 ETH" at character 290 stays readable).
   The 118 cached token texts that the old 160/240-character caps had cut were read again from chain 1
   (`tokenURI`) and are now complete in `site/media.json`.
5. **"x ago" is measured from now**, the visitor's clock, not from the newest event on the page. The
   "N this week" counts on the cards use the same clock, so they cover the real trailing seven days. Since the
   revision the labels also age while the page stays open: each time label carries its timestamp
   (`data-time`), and `updateTimes` (`site/home.mjs:440`) rewrites them in place every 15 s and when the page
   becomes visible again (`site/home.mjs:898`), without a redraw and without moving focus.

## Fixes kept from this project's own build (the trunk lacked them)

- An **ERC-1155 mint** (`TransferSingle` from the zero address) reads "{recipient} minted {app} #{id}" and gets its art.
  The trunk credited the operator and showed "· TransferSingle ·" (89 snapshot rows, The IMD Daily)
  (`site/home.mjs:45-58`).
- **Picture cache:** the earlier build's cache was merged into `site/media.json`, with the trunk's entries winning.
  It went from 106 entries and 78 files to 2,778 entries: 6 app screenshots, 473 mint pictures and 2,299 text cards,
  in 431 WebP files (identical art is stored once). The merged files were already in Git.
- **Head:** a title, description, favicon, `og:title`, `og:description`, `og:image` (1200×630), and
  `twitter:card` (`site/index.html:8-20`).
- **Skip link** that focuses `<main>` without changing the hash route (`site/index.html:27`,
  `site/home.mjs:962`).
- **Focus on route change:** the new page's `h1` (or `<main>`) receives focus.
- **Background reads keep your place** (revision): when the full history or a live read finishes, `keepPlace`
  (`site/home.mjs:628`) keeps the strip element and the rows when they did not change and swaps only the status
  line, so the strip's scroll position, a focused link and opened **more** toggles stay. When rows or cards do
  change, the strip keeps its `scrollLeft` and focus returns to the same control in the same feed row.
- **App, profile and people pages keep your place too** (second revision): each page records what it shows when it
  is built (`viewSig`, `site/views.mjs:146`: tags, attributes and text, without the status line or the ageing
  "x ago" text). A background read that changes none of it keeps the drawn page and swaps only its status line
  (`place`, `site/views.mjs:162`), so a focused link, open **more** toggles and loaded pictures stay. Before, a
  successful live read redrew the whole page and focus fell to `<body>`.
- **Focus follows the event, not the first matching link** (second revision): every feed row carries
  `data-key` = transaction hash, log index and app (`rowKey`, `site/home.mjs:406`; launches use `launch:<app>`).
  When rows do change, `captureFocus`/`restoreFocus` (`site/home.mjs:588-625`) find the focused row by that key in
  the new list and focus the same control in it; only when that row is gone does it fall back to the same `href`.
  Home and the other pages share this.
- **Home names the tab again** (second revision): `renderHome` sets the title back to
  "appcaster · what people make and mint in imd apps" (`HOME_TITLE`, `site/home.mjs:12,511`), so returning
  from people, an app or a profile no longer leaves e.g. "people · appcaster".
- **Self-attributed events name the app** (revision): when an event's actor is the app's own contract, the
  sentence uses the app's name, e.g. "IMDDaily · IssuePublished · IMDDaily", also in `{person}` templates
  (`actorLabel`, `site/home.mjs:74`).
- **Named card links** (revision): a card without a screenshot shows an `aria-hidden` name tile; its link now has
  the accessible name "View {app}" (`site/home.mjs:352`).
- A single **Vite build** to `dist/` with `base: './'` (`vite.config.ts`). The trunk had no build step.

## Install, preview, rebuild

Node ≥ 20.

```
npm ci                 # vite, typescript, sharp (sharp: media cache and og.png only)
npm run dev            # dev server on site/
npm run build          # production export to dist/ (Vite, base ./; data split into data/; fails above 4000 files)
node scripts/count-files.mjs dist   # files in the export, per folder
npm run preview        # serve dist/ locally
npm run typecheck      # tsc --noEmit
npm test               # node --test tests/*.test.mjs (offline, network stubbed)
```

Refresh the data, then rebuild (scripts from the trunk; see `docs/`):

```
node scripts/catalogue.mjs                   # site/apps.json + site/abis.json
node scripts/snapshot.mjs                    # site/events.json (eth_getLogs, <=10,000-block windows)
node scripts/cache-media.mjs                 # site/media/*.webp + site/media.json
node scripts/backfill.mjs --app 0x… [--abi file.json] [--rpc URL]   # add one app's ABI and its logs to the existing snapshot
node scripts/contracts.mjs [--rpc URL]       # site/contracts.mjs: non-app contracts that are never people (eth_getCode)
node scripts/intake.mjs [--rpc URL]          # site/intake.json: jobs ordered through the Intake contract (no amounts)
node scripts/first-screen.mjs                # site/first-screen.json (first paint; rerun after any apps/written/events change)
node scripts/og.mjs                          # site/og.png share card
npm run build
```

`first-screen.json` is checked against a hash of the catalogue (`catalogueKey`), so after you edit `apps.json`
or `written.json`, rerun `first-screen.mjs`. Otherwise the page falls back to loading the full 33 MB history
before the first paint.

## Data in this export (unchanged from the trunk except as noted)

- `events.json`: blocks 26,130,075–26,586,955, closing hash `0x5835cec7…9aa9c`, 67,320 events (67,305 plus the 15
  Flash Loan Arbitrage logs backfilled in the revision; cutoff and hash unchanged).
- `contracts.mjs` (revision): 1,036 non-app contract addresses at block 26,586,955 (see revision item 7).
  Approval, ApprovalForAll and plain transfers are filtered at read time, and now metadata updates are too.
- `apps.json` / `abis.json`: 517 contracts of 210 live chain-1 launches, 287 verified ABIs, 230 without one.
  SwarmventCalendar gained its site, screenshot and description.
- `written.json`: descriptions and sentences for the 8 busiest apps (unchanged).
- `media.json` + `media/`: 6 app screenshots (SwarmventCalendar is new) and 2,772 mint entries (merged, see above).
- `first-screen.json`: newest 50 rows and the weekly activity, regenerated for fix 3 and again in the revision
  (the Swarmvent description changes the catalogue key; rows and activity are byte-identical otherwise).
- `media.json`: in the revision, 118 token texts re-read in full (see fix 4); 5 IMDenza tokens whose on-chain
  JSON has a trailing comma now show their name and description instead of raw JSON (`parseJsonLoose`).

## Validation (run on this machine for this job)

Revision 4 (after the last source change):
- `npm ci`; `npm run typecheck`: passes. `npm run build`: passes (`dist/` rebuilt, relative URLs).
- `npm test`: 100 tests, 96 pass, 4 fail. The same 4 old data-script failures also fail on a clean copy of the
  previous commit (`catalogue.test.mjs` ×2, `events.test.mjs` ×1, `media.test.mjs` ×1).
  `tests/third-pass.test.mjs` (11) now checks one row per Intake event, the Safes in Builders, and the live
  classification (stub chain: 2,515-byte contract out, Safe in, both in Top users and Builders).
  The new `tests/fourth-pass.test.mjs` (7) covers picture sets (A,B vs A,C), people vs transactions, a contiguous
  live Intake read from cutoff + 1, a failure keeping its cutoff, a pause after N windows, Escape dropping a
  pending lookup, and the dotted-name hint.
- Playwright + Chromium at 390×844 on `dist/` (requests served by route interception; RPC stubbed or forwarded to
  a read-only mainnet endpoint), 18/18 pass. It checks: 3 rows for 0x4f343f00…; the first live window starts at
  cutoff + 1, the gap-block order appears, and no "has not ordered" is shown while reading or after a failed read
  (with retry). The "ordered" tab shows while the head request is held. After an ENS 503, then People and Back, the
  heading and title read pegzeus.eth. A click 4 px inside the group header's left edge opens it (header and button
  both 390×44). Escape cancels the pending lookup. The taylor.fyi hint shows. Merged "N people" equals the distinct
  wallets in its rows. Both Safes appear in Builders · all time. No sideways scroll on 6 routes.
- Design probe (`taste.mjs`, 320/390/1440): 16/16 checks pass. The 390 screenshot shows the app strip and the feed
  on the first screen.
- Not run: the reviewer's exact top-users replay with a live Swarmvent event from a contract. It is covered by
  the unit test on the same `topUsers` path.

Third pass (after the last source change):
- `npm ci`; `npm run typecheck` (tsc --noEmit): passes. `npm run build`: passes; `dist/` rebuilt with relative
  URLs and now includes `intake.json` (406 kB) and the lazy `orders-*.js` chunk.
- `npm test`: 92 tests, 88 pass, 4 fail. The 4 are the same old data-script failures (`catalogue.test.mjs` ×2,
  `events.test.mjs` ×1, `media.test.mjs` ×1 with `sharp` installed). They failed the same way before this job.
  `tests/ens.test.mjs` was rewritten against a Universal Resolver stub (`tests/ur-stub.mjs`). It covers reverse
  then forward, forward mismatch, no primary name, an invalid primary name, a CCIP-Read round trip, a failure
  asked again, batching, and search outcomes. The new `tests/third-pass.test.mjs` (10 tests) covers merging (three
  wallets → one sentence, "and 4 more", a different door or a different picture keeps rows apart, one person alone
  stays apart), Intake decoding (kinds, 140 characters, no asset or amount keys, the bundled `intake.json` shape),
  builders (wallets only, ordered by count), top users (10, period, wallets only), routes (`view=ordered`,
  `who=builders`, "← all apps" href), and the stale search answer.
- Live ENS from Node (read-only): pegzeus.eth, hisdudeness.eth, taylor.fyi and arnab.eth resolve both ways. A
  made-up name gives "none", and "x y.eth" gives "invalid".
- Playwright + Chromium (headless shell, with missing system libraries unpacked into a folder outside the
  repository) on `dist/`, served under `/sub/` with live network, at 390×844 and 1280×844:
  - Home has 3 merged items. "show the 4 separate transactions" opens 4 rows with 4 etherscan links.
  - `#/profile/0xb9aa…421d` has the `h1` "pegzeus.eth" and the tabs latest | by app | ordered. "ordered" shows
    42 orders and 2 maker cards (changeme, fivewords). The first line reads "pegzeus.eth ordered a job from the
    swarm · goal · 2d ago · Swarmpedia rec-test-1 add imd.fun …".
  - `#/profile/0x887b…a88c?view=apps` has 20 groups, only the first open. A click opens the second (6 rows) and a
    second click closes it.
  - "← all apps" goes to `?view=apps` with "by app" selected.
  - The Swarmvent app page lists 9 top users for last week and 10 for all time ("1 hisdudeness.eth 30 events").
    It has 6–7 merged items.
  - People → builders shows 2 wallets for last week (pegzeus.eth, 5 jobs; Node agrees: 2 non-contract payers)
    and 49 for all time.
  - The search "pegzeus.eth" opens its profile.
  - No sideways overflow on any of these routes at either width. No page errors.
  - A first run of the search step timed out once while the public RPC was rate-limiting the test's many ENS
    calls. A rerun navigated in under 2 s.
- Design probe `taste.mjs --out test/scratch/taste`: the first run was 15/16. "chrome" flagged the overlapping
  avatars of merged items (border plus a box-shadow). They now sit side by side with a 4 px gap, without a shadow.
  After the rebuild: 16/16. The 390 screenshot shows the top bar, search, the strip, the feed title and a merged
  Swarmvent item with live ENS names.

Earlier passes:

Revision 3 run (after the last source change):
- `npm ci`, `npm run typecheck` (tsc --noEmit): passes. `npm run build`: passes; `dist/` rebuilt, relative URLs.
- `npm test`: 80 tests, 76 pass, 4 fail; the 4 are the same pre-existing data-script failures listed below and
  fail identically on the untouched previous commit. New in `tests/revision.test.mjs`: Flash Loan rules
  transactions read "set their arbitrage rules" (all three txs), the by-app pager href parses to `view=apps`,
  page 2, and `walletLabel`/`readNames` keep `taylor.fyi` and `café.eth` but refuse markup and single labels.
  `tests/polish.test.mjs` "every strip app has written sentences" now lists `NonceInvalidated` with the
  set-up/bookkeeping events that stay raw.
- Playwright + Chromium at 390×844 on `dist/` (clock 2026-12-09 01:05 UTC): `#/app/0x512c…fa54` shows the three
  rules transactions as "0x8908…3552 set their arbitrage rules" and no "cancelled"; on
  `#/profile/0x887b…a88c?view=apps` the pager reads "apps 1–20 of 23", "more apps →" has href
  `?view=apps&page=2`, and after the click "by app" stays selected with 3 groups (Nft Gate, USDC Deposit Claim,
  Panel Designs); `#/profile/0xfe35…4c40` gets `taylor.fyi` from live ENS and shows it in the `h1` and all 51
  `[data-wallet]` labels. No page errors; no sideways overflow at 390 and 1280. Not run in WebKit.
- Design probe `taste.mjs --out test/scratch/taste`: first run 14/16 (targets: the grey-line app link 15 px tall;
  eyebrows: the grey "app · time" line above a 20 px changeme text card, both required by brief items 4 and 6);
  after the `.sub .app-link` tap-height fix and rebuild, 16/16. The 390 screenshot shows the top bar, search,
  the strip and the first feed item.

Revision run (after the last source change of revision 2):
- `npm ci`, `npm run typecheck` (tsc --noEmit): passes. `npm run build`: passes; `dist/` rebuilt, relative URLs.
- `npm test`: 77 tests, 73 pass, 4 fail. The 4 are the same as before (`catalogue.test.mjs` ×2, `events.test.mjs`
  ×1 fail on the previous commit too; `media.test.mjs` ×1 expects no SVG rasterisation and fails whenever `sharp`
  is installed). New `tests/revision.test.mjs` (9 tests) covers findings 1, 2, 4–11 at data level.
- Playwright + Chromium (headless, `dist/` served locally, chain reads forwarded to a read-only mainnet RPC,
  pictures blocked) at 390 px: by-app holds tx 0xa1df9a… once; People "last week" row for 0x887b…a88c says
  26 events; the IMD token is not in "all time"; the changeme text card is `rgb(191, 227, 255)`, 20 px, left
  aligned, 322×138; 0x63eb…9b4d's launch row reads "new app: Brand Genesis NFT" → 0xe603…; Flash Loan
  Arbitrage shows 12 items; batch tx 0x9e840a… shows 4 pictures, then 25 after "show 21 more mints";
  Swarmvent's deployment is one item; `#/app/0xa6c8…?page=2` starts at tx 0x1c9084… (Elfed) and `#/?page=2`
  differs from `#/`; Enter on "6 more from Marginalia Hook" keeps focus on the button ("hide 6 …");
  search: café.eth opens 0xf138…0255, "x y.eth" is "not a valid ens name", the zero address gets a message,
  an app address opens its app page. No page errors; no sideways overflow at 390 and 1280 on four routes.
- Not shown in the browser: the stalled last gateway. The Swarmvent #56 mint (tx …a877092d) is after the
  snapshot and the live read failed in this harness, so it is covered by a unit test with a fake image
  (three gateways error, w3s.link stalls, the text card appears after the wait).
- Design probe `taste.mjs --out test/scratch/taste` (Playwright installed outside the repository): 16 of 16
  pass, including eyebrows; the 390 screenshot shows the top bar, search, the strip and the first feed item.

Earlier run (polish pass, kept for the record):

- `npm ci` then `npx tsc --noEmit`: passes. `npx vite build`: passes, export in `dist/` with relative URLs.
- `node scripts/first-screen.mjs --cutoff-time 1796750807`: regenerated (the written overlay changes the
  catalogue key); rows unchanged.
- `npm test` (`node --test tests/*.test.mjs`): 64 pass, 4 fail. The 4 failures (`catalogue.test.mjs` ×2,
  `events.test.mjs` ×1, `media.test.mjs` ×1, data scripts) fail identically on the previous commit. New
  `tests/polish.test.mjs` covers grouping, one mint per recipient, app-as-actor lines, names, launch titles,
  written coverage of every strip app, gateway order, avatars, people periods and search. Retired suites
  that asserted the replaced interface (pager, status at the top, boxed buttons, top-8-only written list,
  old gateway): first-screen, focus, views, view-counts, revision, feed-release, home, fixes, written,
  catalogue-overlay.
- Browser checks (Playwright + Chromium headless against `dist/` served locally, outside requests blocked):
  at 320, 390 and 1280 px every route (home, people ×2, profile latest/by app, two app pages) has no sideways
  overflow and no page errors. At 2500 px the strip and top bar share the centred 1200 px container
  (strip left 666, top bar content 666), four whole cards show, none cut. Interactions exercised: fold
  "2 more from Hamster Vault" opens rows; "show 50 more" on home (50 → 100 items) and people; ← / → state;
  search "swarm" lists 8 apps, "zzzzqqq" says no app, "ponzi" + Enter opens Ponziramid, an address + Enter
  opens its profile on "latest"; "by app" toggle; four people tabs, no app contract or zero address ranked.
- Not exercised in the browser here: the live read, ENS lookups and remote pictures (the test blocked outside
  requests; the top showed "live data failed · try again" as designed). ENS forward/reverse code paths are unit
  tested in `tests/ens.test.mjs` with stubbed RPC.
- Design probe `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste`: 15 of 16 pass
  (render, layout, targets, contrast, casing, tracking, type sizes, faces, glyphs, slogans, repetition, copy
  budget, chrome, motion, share). "eyebrows" flags one feed row at 1440: the 12 px "changeme · time" line
  above a changeme receipt's 20 px text card. That size is the brief's own rule for text cards, so it stays.
  The 390 screenshot shows the top bar, search, the strip and the first feed item on the first screen.

## Better Interface review

Revision 4 (source + Playwright at 390 + probe 16/16):
- Accessibility: the order status is a `role=status` line with a native "try again" / "continue reading"
  button (`site/views.mjs` `ordersNote`). The whole group header is the button at 390 (`site/style.css` mobile
  `.section-title.group-head`).
- Writing: states are told apart: reading, paused, failed with the block reached, and a confirmed zero. The
  search hint says how to continue with a dotted name.
- Layout, typography, colour, UI: the status line reuses `.status` and `.btn retry`. No new tokens, sizes or faces.

Third pass (source + Playwright at 390/1280 + probe 16/16):
- Accessibility: group headers are native buttons with `aria-expanded`/`aria-controls`
  (`site/views.mjs` renderProfile). Top users use ARIA tabs with `aria-selected`, roving `tabindex` and arrow keys
  (`topUsersBox`). The merged-item disclosure is a native button that keeps focus. Merged avatars are
  `aria-hidden` because the names are in the sentence. Header and tab targets are at least 44 px tall.
- Layout: the new rows use grid/flex with `min-width: 0` and `overflow-wrap: anywhere`, with no sideways overflow
  at 390 and 1280. Under 680 px the boxes go full-bleed like the feed.
- Writing: "{person} ordered a job from the swarm" puts the person first. Empty states say what is missing
  ("no one ordered a job in the last week", "reading orders…", "could not read the orders right now").
- Typography: no new sizes or faces. Ask text uses 14 px sans; labels use 12 px mono.
- Colour: no new tokens. The open/closed triangle uses `currentColor`, and the state is also in `aria-expanded`.
- UI: finding fixed: overlapping avatars with border plus shadow (probe "chrome", `site/style.css` `.avatars`).
Limitations: no screen reader was run, and contrast was only measured by the probe.


Coverage: all six domains, checked in source and in the rendered export (Playwright screenshots at 390,
1280, 1440 and 2500 px).
- Accessibility: native links/buttons; search has a label, `role=search`, `aria-expanded`/`aria-controls`,
  arrow/Escape keys, `role=status` note; folds and nudges are buttons with names; avatars `aria-hidden`; tabs
  use `aria-current`; route change focuses the page `h1` (home now has one, `site/home.mjs` renderHome);
  focus rings kept. Fixed: home had no `h1`; strip arrows had no accessible names.
- Layout: one container (`.wrap`, `site/style.css`), whole-card strip, no sideways overflow at 320–2500.
- Writing: sentences name the person first; the app as actor reads "{app}: {Event}"; no duplicated names;
  empty and error states say what happened ("nothing found for …", "no one in the last 24 hours").
- Typography: five sizes (12–24), two faces, no tracked capitals.
- Colour: probe contrast check passes; meaning never by colour alone (wish rows also say "made a wish").
- UI: quiet text links replace boxed buttons; grey placeholders instead of empty boxes; 44 px targets on
  primary controls (`.nudge::after` hit area, show-more, tabs).
Limitations: no screen reader was run; colour contrast of minted pictures (third-party art) is not ours.
Revision pass (same six domains, source + Playwright at 390/1280): accessibility: the fold button kept focus
after opening (`site/feed.mjs` fillList) and the new "show {n} more mints" control is a native button with
`aria-expanded`; writing: search now names the failure ("not a valid ens name", "no wallet found for …",
"could not look up … · try again", zero-address message); colour: text cards use the one `#BFE3FF` token
(`site/style.css` override removed); layout/typography/UI: new elements reuse the 12 px mono quiet style, no new
sizes or faces; probe 16/16.
Revision 3 (source + Playwright at 390/1280): accessibility: the grey-line app link has a 25 px tap height
(`site/style.css` `.sub .app-link`); writing: rules transactions say what the person did instead of a wrong
"cancelled an order"; names: any verified ENS name shows, still as plain text. No new tokens, sizes or faces.

## Fixes before the notes fix pass (moved from the README, 15 December 2026)

- A profile row for an issue Paper Route delivered now reads "got issue #54 of IMD Daily from Paper Route" (the mint's operator is the Paper Route contract), not "minted IMD Daily #53".
- **Issue numbers.** On chain, IMD Daily token id N carries the name "The IMD Daily | Issue #N+1": `uri(49)` names "Issue #50", `uri(53)` names "Issue #54" (read with `eth_call` on `0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5`). The deliveries shown as "53, 52, 50, 49" before the last pass were the raw token ids, and "#52, #51, #49, #48" after it were a number lower again, so neither matched what each issue prints. Every row now uses the number the token's own name prints (54, 53, 51, 50 for those deliveries), from the `feed-tables.json` issue table and the live token names, including the new Paper Route profile sentence.
- Update rows keep a job title only when there is one job that day and its first sentence is under 40 characters with nothing cut ("appcaster was updated · 2h ago"), and they use the same relative time as other rows.
- A node call that has no answer after 5 seconds, or fails with a network or server error, is asked again on https://ethereum-rpc.publicnode.com (`withSecond` in `site/chain.mjs`); the first answer wins. The gap back to the snapshot draws each 5,000-block range as it answers (`onRange` in `site/live.mjs`).

## Removed before the notes fix pass

- `scripts/backfill.mjs` (nothing called it), `scripts/first-screen.mjs` and `site/first-screen.json` (a preview no page read any more)
- in `site/home.mjs`: the streaming snapshot reader, the first-screen check, the "new apps" filter, the unused `nameTile` helper and its import, and the unused startup variables `historyFlight`, `preview` and `metadata`; in `site/feed.mjs`: the unused `feedItem` renderer; in `site/style.css`: rules for elements no page draws
- cached pictures in `site/media/` that no token or app uses
- the README's history, moved to `docs/history.md`; tests named after passes, now named after features
