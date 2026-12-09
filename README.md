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
  - The export is **42 MB**, mostly `events.json` (**33 MB**, the trunk's full snapshot of 67,305 events), plus
    `assets/abis-*.json` (2.7 MB) and `media/` (431 WebP files). The first screen does not wait for
    `events.json`: it paints from `first-screen.json` (24 kB) and loads the full history in the background.
  - `og:image` is the absolute URL `https://appcaster.imd.site/og.png`. Link unfurls work only once
    the site is live at that name.
  - The CSP in `index.html` allows scripts, styles and fonts only from the site itself, and
    images and `fetch` over `https:`. The live read uses `https://rpc.mevblocker.io` and `https://api.imd.fun`.

## The polish pass (this job)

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
- Flash Loan Arbitrage has no verified ABI in `site/abis.json`, so its events are not decoded and its written
  sentences cannot show yet (the card still links to its site).
- Tx a877092d (SwarmventCalendar #56) is newer than the snapshot; it is grouped by the same code when the live
  read brings it, but that read could not be exercised here (see Validation).
- Home's old `?page=N` links still open the feed but now show the first 50 items with "show 50 more".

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
npm run build          # production export to dist/ (Vite, base ./; data files copied byte-for-byte)
npm run preview        # serve dist/ locally
npm run typecheck      # tsc --noEmit
npm test               # node --test tests/*.test.mjs (offline, network stubbed)
```

Refresh the data, then rebuild (scripts from the trunk; see `docs/`):

```
node scripts/catalogue.mjs                   # site/apps.json + site/abis.json
node scripts/snapshot.mjs                    # site/events.json (eth_getLogs, <=10,000-block windows)
node scripts/cache-media.mjs                 # site/media/*.webp + site/media.json
node scripts/first-screen.mjs                # site/first-screen.json (first paint; rerun after any apps/written/events change)
node scripts/og.mjs                          # site/og.png share card
npm run build
```

`first-screen.json` is checked against a hash of the catalogue (`catalogueKey`), so after you edit `apps.json`
or `written.json`, rerun `first-screen.mjs`. Otherwise the page falls back to loading the full 33 MB history
before the first paint.

## Data in this export (unchanged from the trunk except as noted)

- `events.json`: blocks 26,130,075–26,586,955, closing hash `0x5835cec7…9aa9c`, 67,305 events.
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

