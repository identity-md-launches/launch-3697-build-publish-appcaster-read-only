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
  **HTTP 404** when checked during this job (2026-12-08). This job does not publish. The imd plane pins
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
   snapshot's last week).
3. **BatchMetadataUpdate and MetadataUpdate** are hidden from every feed: the snapshot
   (`site/home.mjs:10`) and live reads (`site/chain.mjs:12`). `site/first-screen.json` was regenerated
   (`node scripts/first-screen.mjs --cutoff-time 1796750807`): 304 such rows dropped, 67,211 items.
4. **Text from the chain longer than 280 characters** (counted in code points) shows its first 280,
   cut at a word end, then "…" and a **more** button (`aria-expanded`). The button switches to **less** and folds the
   text again. It is used for feed sentences (`site/home.mjs:420`) and token text cards
   (`site/mint-picture.mjs:62`, `:89`, `:103`). The text is still inserted as text nodes only. The card text
   limit went from 600 to 4,000 characters, so **more** shows all of it.
5. **"x ago" is measured from now**, the visitor's clock, not from the newest event on the page
   (`site/home.mjs:598`, `:621`, `:630`). The "N this week" counts on the cards use the same clock, so they
   cover the real trailing seven days.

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
  `site/home.mjs:819`).
- **Focus on route change:** the new page's `h1` (or `<main>`) receives focus. Live redraws never move focus (`site/home.mjs:805`).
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
- `first-screen.json`: newest 50 rows and the weekly activity, regenerated for fix 3.

## Validation (run on this machine for this job)

| check | command | result |
|---|---|---|
| production build | `npm run build` | passed (Vite 6.4; JS 58 kB + 2.7 kB, CSS 8 kB) |
| typecheck | `npm run typecheck` | passed, exit 0. It covers `vite.config.ts` only: the trunk's site is plain ES modules (`.mjs`, not type-checked). The tests and the browser run below cover those modules |
| unit tests | `npm test` | **142 tests, 138 pass, 4 fail.** Run here with `sharp` installed, the unmodified trunk fails the **same 4**: `catalogue.test.mjs:132`, `catalogue.test.mjs:155`, `events.test.mjs:172` (all three listed in the trunk README), and `media.test.mjs:141`, which expects an `image_data` SVG to stay unrasterised but sharp rasterises it. The new `tests/fixes.test.mjs` (6 tests, all pass) covers fixes 1–5 and the ERC-1155 mint. Two first-screen tests now give the page a fixed clock (`win.Date.now`), because fix 5 changes what "now" means |
| interaction test | Playwright 1 / headless Chromium against `dist/` served at `/sub/`, all external requests answered 503, clock fixed at 2026-12-10 15:13:23 UTC, 390×844 and 1280×900 | **all 36 checks passed at both widths.** **open** on the first card is on the first screen (bottom y=412 at 390, 379 at 1280). SwarmventCalendar's card links to `https://swarmvent.imd.site`, and its 480×300 screenshot renders at the same 0.625 ratio. All 5 loaded card screenshots and the app-page screenshot render uncropped. The newest row reads "2d ago" (measured from the clock, fix 5). No "MetadataUpdate" text on home or on the SwarmventCalendar page. A 527-character MarginaliaHook note shows 277 characters + **more** → 527 + **less** (`aria-expanded` true); Enter folds it again. A failed live read keeps the 50 snapshot rows and shows **try again**; clicking it makes a new request. No horizontal overflow on `#/`, `#/people` or an app page. The skip link focuses `main` and keeps `#/people`. Clicking a person moves focus to the profile `h1`. No console errors besides the stubbed 503s |
| design probe | `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` (320/390/1440) | **16/16** after two fixes (first run 14/16: muted `#666` on wish rows was 4.28:1, and token text cards were set in monospace). The 390 screenshot shows the bar, "apps to play with", SwarmventCalendar's whole screenshot, its line, "78 this week" and **open** on the first screen |

Not performed: a live read against the real RPC in the browser (the test stubs the network), screen-reader
testing, and browsers other than headless Chromium.

## Better Interface review

The pinned guide (`.imd/reads/skills/better-interface/REFERENCE.md`) was applied to this job's changes and
the result was reviewed against its six domains. For the rendered checks, I used the probe's screenshots and the interaction script above.

- **Accessibility:** skip link (`site/index.html:27`); route changes focus the new heading
  (`site/home.mjs:805`); `:focus-visible` ring `#0047c2`, light blue on black (`site/style.css:96-97`); the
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
  and no focus move on route change (`site/home.mjs:805,819`).

## Still open

- The site is **not live yet**: `https://appcaster.imd.site` returned 404 during this job. Hosting happens when the
  plane pins and names `dist/`.
- `events.json` is 33 MB. Phones load it in the background after the first screen; a host that gzips JSON
  shrinks it to about 3 MB on the wire.
- 230 contracts have no verified ABI, so their events cannot be shown.
- Events whose person is a contract (for example Ponziramid's own events) show the shortened contract address in the
  feed and on `#/people`.
- Most apps still use the generic sentence `{person} · {Event} · {app}`, for example SwarmventCalendar's `Elfed`.
- The 4 failing offline tests are inherited from the trunk (see Validation).
- Of 2,854 distinct mints, 473 have a cached picture and 2,299 have a text card only. The remaining 82 have no cache entry and look up their art when they scroll into view.
