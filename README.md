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

## The five fixes of this job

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

| check | command | result |
|---|---|---|
| production build | `npm run build` | passed (Vite 6.4; JS 58 kB + 2.7 kB, CSS 8 kB) |
| typecheck | `npm run typecheck` | passed, exit 0. It covers `vite.config.ts` only: the trunk's site is plain ES modules (`.mjs`, not type-checked). The tests and the browser run below cover those modules |
| unit tests (second revision) | `npm test` | **152 tests, 148 pass, the same 4 inherited failures.** New `tests/focus.test.mjs` (5 tests, all pass): an unchanged app view keeps the same focused **open** element through a live update and changes only the status text; the same for people and profile; a changed app view and a home feed with a new row above put focus back on the same row's **app** button (by `data-key`); Home restores its title after people |
| typecheck / build (second revision) | `npm run typecheck`, `npm run build` | both exit 0; JS 62 kB (`index-C47Y3Upy.js`) + 2.7 kB, CSS 8 kB unchanged |
| browser check (second revision) | Playwright 1.65 / headless Chromium shell 1255, `dist/` served at `/sub/` by request routing, `api.imd.fun/launches` held then released with `[]`, RPC stubbed, every other external request 503. Run on the **previous** committed `dist/` and on the new one | **Previous dist: 6 of 6 failed, i.e. every finding reproduced.** **New dist: 6 of 6 passed.** (1) `#/app/0xa6c8…8376` at 390×844: with SwarmventCalendar's **open** link focused once the full history showed, releasing launches with latest block = cutoff 26586955 turned the status "live" with 50 rows still drawn; before, `activeElement` became `BODY`, now it is the same element (marked beforehand, still connected). Same result for a profile (`0x887b…a88c`, 62 rows, a row's **app** button) and `#/people` (50 rows, first name link). (2) Home: focused the **app** button of the row with tx `0x33ae…b8`, scrolled to y=4318, released launches with latest = 26586956 and one `Elfed` log (day 8, slot 2, `0x887b…a88c`, tokenId 51, "hoodie", log index 0, tx `0x11…11`) in that block. The new row was drawn first; before, focus moved to the new row's **app** button, now it stays on tx `0x33ae…b8`'s, scrollY 4318. (3) At 390 and 1280: home → people → home; before the title stayed "people · appcaster", now it returns to "appcaster · what people make and mint in imd apps". No page errors in any run |
| unit tests (revision) | `npm test` | **147 tests, 143 pass, the same 4 inherited failures** (below). New `tests/revision.test.mjs` (5 tests, all pass) covers the review findings: a 293-character token text keeps " price: 7 ETH" behind **more** (live reader, metadata fields and build cache), a zero-change background render keeps the same strip and row elements, labels age from "just now" to "5m ago" in place, the "View {app}" link name, and self-attributed sentences |
| browser check (revision) | Playwright / headless Chromium, 390×844, `dist/` served by request routing, RPC and launches API stubbed | Changeme's **open** link focused and the strip at `scrollLeft` 570: after `events.json` was released (history ready, 50 rows) and after a successful zero-event live read, `scrollLeft` stayed 570 and focus stayed on the same link. With the clock 30 s after the newest row, the first label read "just now" and, after advancing the clock 300 s without navigating, "5m ago". On `#/app/0xbe2b…42ca` with token 9's `tokenURI` stubbed to 280 "a" + " price: 7 ETH", its card had one **more** button and showed "a price: 7 ETH" after it. OGHook's tile link is named "View OGHook". Swarmvent's card line is not clipped. No page errors, no horizontal overflow at 390 |
| unit tests (first round) | `npm test` | **142 tests, 138 pass, 4 fail.** Run here with `sharp` installed, the unmodified trunk fails the **same 4**: `catalogue.test.mjs:132`, `catalogue.test.mjs:155`, `events.test.mjs:172` (all three listed in the trunk README), and `media.test.mjs:141`, which expects an `image_data` SVG to stay unrasterised but sharp rasterises it. The new `tests/fixes.test.mjs` (6 tests, all pass) covers fixes 1–5 and the ERC-1155 mint. Two first-screen tests now give the page a fixed clock (`win.Date.now`), because fix 5 changes what "now" means |
| interaction test | Playwright 1 / headless Chromium against `dist/` served at `/sub/`, all external requests answered 503, clock fixed at 2026-12-10 15:13:23 UTC, 390×844 and 1280×900 | **all 36 checks passed at both widths.** **open** on the first card is on the first screen (bottom y=412 at 390, 379 at 1280). SwarmventCalendar's card links to `https://swarmvent.imd.site`, and its 480×300 screenshot renders at the same 0.625 ratio. All 5 loaded card screenshots and the app-page screenshot render uncropped. The newest row reads "2d ago" (measured from the clock, fix 5). No "MetadataUpdate" text on home or on the SwarmventCalendar page. A 527-character MarginaliaHook note shows 277 characters + **more** → 527 + **less** (`aria-expanded` true); Enter folds it again. A failed live read keeps the 50 snapshot rows and shows **try again**; clicking it makes a new request. No horizontal overflow on `#/`, `#/people` or an app page. The skip link focuses `main` and keeps `#/people`. Clicking a person moves focus to the profile `h1`. No console errors besides the stubbed 503s |
| design probe | `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` (320/390/1440) | second revision: **16/16** on the rebuilt export. In this run Chromium's missing system libraries were unpacked into a temporary directory outside the repository and the browser had no system fonts, so the screenshots show boxes and images but no glyphs. The 390 shot shows the bar, the strip with SwarmventCalendar's screenshot and its **open** button on the first screen, the same layout as before (no CSS changed). First revision: **16/16**; the 390 screenshot shows the bar, the strip, SwarmventCalendar's screenshot, its whole line "One onchain door a day, December 1–24." and **open** on the first screen. First round: **16/16** after two fixes (first run 14/16: muted `#666` on wish rows was 4.28:1, and token text cards were set in monospace). The 390 screenshot shows the bar, "apps to play with", SwarmventCalendar's whole screenshot, its line, "78 this week" and **open** on the first screen |

Not performed: a live read against the real RPC in the browser (the test stubs the network), screen-reader
testing, and browsers other than headless Chromium.

## Better Interface review

The pinned guide (`.imd/reads/skills/better-interface/REFERENCE.md`) was applied to this job's changes and
the result was reviewed against its six domains. For the rendered checks, I used the probe's screenshots and the interaction script above.

- **Second revision (accessibility):** the review's three findings were checked against the guide's focus rules
  ("don't move or drop focus the user did not ask to move"). Fixed: live updates dropped focus on app, profile and
  people pages (`site/views.mjs:162`); a new row moved focus to a different event (`site/home.mjs:588-625`); Home
  kept the previous page's title (`site/home.mjs:511`). Writing, layout, typography, colors and UI are unchanged:
  this revision changed no CSS and no visible text.
- **Accessibility:** skip link (`site/index.html:27`); route changes focus the new heading
  (`site/home.mjs:946-951`); `:focus-visible` ring `#0047c2`, light blue on black (`site/style.css:96-97`); the
  **more** toggle is a real `<button>` with `aria-expanded`; status uses `role="status"`. Nav links and the brand
  are 44 px targets (`site/style.css:24,26`); `.btn` grew to 32 px (`site/style.css:49`). Screenshots have alt
  text "screenshot of {name}". Transitions run only with `prefers-reduced-motion: no-preference`.
- **Layout:** one 640 px feed column. On phones the strip scrolls sideways with the next card peeking. No page-level
  overflow at 320/390/1280/1440. Uncropped screenshots keep their 16:10 shape, and name tiles use the same ratio.
- **Writing:** lowercase labels ("apps to play with", "open", "try again", "more", "less"); the error states say what
  failed and what is still shown.
- **Typography:** IBM Plex Mono 400/600 for labels and names, system sans for sentences and token text. Five
  sizes (12/14/16/18/22). Tracking on the brand and the strip title was removed, and there are no all-caps.
- **Colors:** black bar and strip, `#eee` page, white rows, `#BFE3FF` wishes. `--mute` was darkened to `#555`, so meta
  text passes on white, grey and wish backgrounds.
- **UI:** square corners, 1 px rules, no shadows, no nested cards.
- Findings fixed in this job: cropped screenshots (`site/style.css:34-37,121`); 4.28:1 meta text on wish rows
  (`site/style.css:14`); monospace token text (`site/style.css:77`); 7 type sizes reduced to 5 (`site/style.css`, 13 and 15 px
  folded into 14); tracked lowercase strip title (`site/style.css:30`); nav targets under 44 px (`site/style.css:26`); no skip link
  and no focus move on route change (`site/home.mjs:946-951,962`).

## Still open

- The site is **not live yet**: `https://appcaster.imd.site` returned 404 during this job and again on 2026-12-09. Hosting happens when the
  plane pins and names `dist/`.
- `events.json` is 33 MB. Phones load it in the background after the first screen; a host that gzips JSON
  shrinks it to about 3 MB on the wire.
- 230 contracts have no verified ABI, so their events cannot be shown.
- Events whose person is another contract (not the app itself) still show the shortened contract address in the
  feed, and `#/people` lists contracts by address. Self-attributed events now name the app.
- Most apps still use the generic sentence `{person} · {Event} · {app}`, for example SwarmventCalendar's `Elfed`.
- The 4 failing offline tests are inherited from the trunk (see Validation).
- The 5 IMDenza mints (`0xd7fb…76ce`) have readable text now but still no cached picture: their art is an inline
  SVG in malformed JSON that the cache had skipped. A rerun of `node scripts/cache-media.mjs` would cache it.
- Of 2,854 distinct mints, 473 have a cached picture and 2,299 have a text card only. The remaining 82 have no cache entry and look up their art when they scroll into view.
