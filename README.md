# appcaster

A read-only static feed of what people make and mint in Ethereum (chain 1) IMD apps. It has no backend, contract,
wallet connection, paid order or transaction. The published site is the committed static export in `dist/`
(`dist/index.html` plus relative assets). It uses hash routes and `base: './'`, so it works from an IPFS gateway subpath or an ENS name.

## Pages

| route | what it shows |
|---|---|
| `#/` | **apps to play with**: apps with a verified site, ranked by visible events in the 7 days before the snapshot cutoff (plus live events), busiest first. Each card has a screenshot, name, one line and **open**. Below that is the pictured feed, newest first, one sentence per item, with links to the app, its site and the transaction where known. |
| `#/app/<address>` | screenshot or name tile, one line, maker credit (changeme and fivewords only), **open** / **contract** / **source** links, and the app's own feed |
| `#/apps` | every launch (one quiet row per launch, every contract that has events), by event count |
| `#/people` | the top 300 wallets ranked by feed event count, with their top apps |
| `#/p/<address>` | one wallet's events, grouped by app |

## Install, preview, rebuild

```
npm ci                      # vite, typescript, sharp (sharp is used by the media cache only)
npm run dev                 # dev server on site/
npm run build               # production export to dist/ (Vite, base ./, data copied byte-for-byte)
npm run preview             # serve dist/
npm run typecheck           # tsc --noEmit
npm test                    # node --test tests/*.test.mjs (offline, stubbed network)
```

Refresh the data, then rebuild:

```
node scripts/catalogue.mjs --abi-budget=150   # site/apps.json + site/abis.json (launches API, sites API, Sourcify)
node scripts/apply-reviewed.mjs               # data/reviewed.json -> one-liners and sentences in apps.json
node scripts/snapshot.mjs                     # site/events.json (eth_getLogs, all app addresses, <=10,000-block windows)
node scripts/cache-media.mjs --max-mints 160  # site/media/*.webp + site/media.json
node scripts/digest.mjs                       # site/digest.json (first screen) + site/abi-events.json (live reads)
node scripts/og.mjs                           # site/og.png share card
npm run build
```

## Data in this export

| file | content |
|---|---|
| `apps.json` | 517 contracts of 210 live chain-1 launches (custom_token excluded), keyed by lowercase contract address. Fields include `name`, `launchNumber`, `siteUrl` (verified site only), `sourceRepoUrl`, `description` (one line), `templates` (sentences for main events) and `maker` |
| `abis.json` | 287 verified ABIs from Sourcify (`files/any/1/<address>`) |
| `events.json` | snapshot of **every decodable event that passes the feed filters** for the 273 apps with event ABIs, from block **26,130,075** to block **26,586,892** (block hash `0x996a01eec3d2feded0476b55d911dc90b9964553974dd31bffe92bb7a4f425e1`): **67,305 events**. File SHA-256 `9554bd69b0809a68f7975a88a62dc8a613f1bf6d07207aa40aac42be1ad06fc1`. It uses a compact table form (`format: "appcaster-events/2"`, see `site/lib/snapfile.mjs`): 9.9 MB instead of 33 MB, and every field of every event is kept |
| `digest.json` | first-screen data: the newest 240 events, per-app totals and 7-day counts, the top 300 people, and the forward-verified ENS names |
| `abi-events.json` | event-only ABIs that the browser uses to decode blocks newer than the snapshot |
| `media/`, `media.json` | 67 small WebP copies (≤480 px, about 1.2 MB in total) of 5 app previews and of the art of the newest 160 mints |

Loading order: the page shows the snapshot first (`digest.json`). It then reads newer blocks from `https://rpc.mevblocker.io` using `eth_getLogs` for all app addresses at once, in windows of at most 10,000 blocks, and merges them, deduplicated by `tx:logIndex`. If that read fails, the snapshot stays on screen and the status line shows a **try again** button. The full `events.json` loads only when it is needed: older feed pages, app pages and profiles.

## Feed rules (as implemented)

- One `new app: {name}` item per launch, using the contract with a site or the most events.
- Person = the first `address` field of the event, else the app itself (then the sentence says the app name).
- `Approval` and `ApprovalForAll` are hidden. `Transfer` is hidden except for mints from the zero address, which read `{person} minted {app} #{id}`.
  Reviewed templates come next, for example changeme `Contributed`: `{contributor} made a wish: {wish}`, shown on `#BFE3FF`. Everything else uses `{person} · {EventName} · {app}`.
- The one-liners and sentences for the eight most active apps (Ponziramid, OGHook, HamsterHour, MarginaliaHook, KeelNotes, Pepeolithic, BMCHook, IMDuelHook) were written from each app's `sourceRepoUrl` README at its `sourceCommit` and from its ABI (`data/reviewed.json`). The four apps with sites also have one-liners. Other apps get a generic line such as "Uniswap v4 hook from IMD launch #N."
- `0xb9aae5df8205c0393e58782cd437bdeb94f1421d` is credited only on changeme and fivewords.
- Wallets show a reverse ENS name only when it resolves forward to the same wallet. This is checked at build time through the ENS ReverseRecords contract, and names must be lowercase ASCII `*.eth`. All other wallets show as `0x1234…abcd`. Wallets are never linked to real names or accounts. Amounts, balances and prices never appear in a sentence.
- All chain text (wishes, notes, token text) is inserted with text nodes only. Links pass `safeUrl` (http/https only).
- Pictures: mint art comes from `tokenURI` and is shown large and uncropped (`object-fit: contain`). Real SVG art is rasterized at build time by sharp. Missing art gets a square text card with the token name and text. App screenshots come from `https://api.imd.fun/artifacts/<previewHash>`, or a name tile when there is none. Pictures after the first four are lazy-loaded. No art is generated.

## Coverage and omissions

- Sites: `/sites` returns only the newest 100 of 1,439 sites. 4 launches join unambiguously: FlashLoanArbitrage, Changeme, FiveWords and IMDDaily (+IMDDailyVault). Launch #3528 (imdpicks vs imd-picks) is ambiguous and left unjoined. See `docs/catalogue.md`.
- ABIs: 230 of 517 contracts have no verified Sourcify source. They are listed on `#/apps` without events. 55 of these were not re-checked in this run (the time budget ran out); the previous run had found them missing (404).
- Mint art: of the newest 160 mints, 63 have cached art and 32 have a text card only. The rest failed: `gods.getnightshift.tech` metadata returned HTTP 522, so those items show the text card fallback. Older mints show a text card.
- Live reads add events for apps with ABIs only. ENS names for wallets first seen in live blocks are not resolved (they show shortened).
- The RPC endpoint is the public one the brief names. The build machine's own RPC proxy answered every call with "You've reached the usage limit for your current plan", so all reads used `https://rpc.mevblocker.io` directly. `site/chain.mjs` also splits a window on HTTP 504 (the public RPC timed out on one 5,000-block window).
- 7-day ranking counts are taken relative to the snapshot cutoff (2026-12-08), plus any live events.

## Validation (run on this machine)

| check | command | result |
|---|---|---|
| production build | `npm run build` | passed (Vite 6.4.6; JS 32 kB, CSS 9 kB) |
| typecheck | `npx tsc --noEmit` | passed, exit 0 |
| unit tests | `npm test` | 37/37 pass. Snapshot and media tests were updated for the compact `events.json` and the WebP cache |
| interaction test | Playwright/Chromium script against `dist/` served at a `/sub/` path, 390×844 and 1280×844 | all checks passed: strip is first; **open** is on the first screen (y=395 at 390); 30 feed items; live read reached the latest block; **show more** gives 90, then 270 items with the full snapshot loaded; people page, profile grouped by app, app page links, changeme wish on `rgb(191,227,255)`, maker credit, apps list (293 rows); no horizontal overflow; no console errors. With the RPC blocked, the snapshot stays and **try again** recovers after unblocking. The only console errors in that run were the blocked requests |
| design probe | `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` (320/390/1440) | **16/16** after the fixes. The first run failed `eyebrows`: the header nav sat within 40 px of the strip heading. Fixed by giving the strip 40 px of top padding |

Not performed: screen-reader testing, a measured contrast audit beyond the probe's contrast check (passed), and devices other than headless Chromium.

## Better Interface review

The pinned guide (`.imd/reads/skills/better-interface/REFERENCE.md`) was applied while building. All six domains were reviewed against the export with the probe's screenshots at 390 and 1440, plus the interaction script.

- **Accessibility**: skip link (`site/index.html:20`); visible focus rings (`site/style.css:28-29`); route changes move focus to the page heading (`site/main.ts:412`); `aria-current` on the nav (`site/main.ts:408`); the live status uses `role="status"` (`site/main.ts:228`); load failures use `role="alert"`. Buttons and nav links are at least 44 px tall (`site/style.css:41,71`). Feed chips are 28 px tall with gaps. Pictures have alt text ("Screenshot of X", "App #id: token text"). Transitions run only under `prefers-reduced-motion: no-preference` (`site/style.css:148`).
- **Layout**: one 720 px reading column. The strip scrolls sideways on phones (snap, the next card peeks) and becomes a 4-column grid at ≥900 px. No page-level horizontal overflow at 320/390/1280/1440.
- **Writing**: lowercase labels as requested ("apps to play with", "open", "try again", "show more"); sentences are plain. The empty, loading and error states each say what happened.
- **Typography**: IBM Plex Mono (400/600) for labels, names and buttons; system sans for sentences. Five sizes (`site/style.css:16`); no tracking, no all-caps.
- **Colors**: black bar and strip, light grey feed `#f0f0f0`, 1 px `#d0d0d0` lines, wishes on `#BFE3FF`. Muted text `#555` on white and `#b8b8b8` on black pass the probe's contrast check.
- **UI**: square corners, no shadows, and no cards nested inside cards.
- Finding, fixed: name tiles in 64 px thumbnails broke names mid-word and inherited link underlines. They now show initials (`site/main.ts:163`, `site/style.css:94`).
- Finding, fixed: events whose person is the app showed a shortened contract address. They now show the app name (`site/main.ts:178`).
- Remaining limitation: the feed can show the same transaction twice when an app emits both a custom mint event and the ERC-721 mint (for example KeelNotes `NoteMinted` plus `Transfer`). Both pass the feed filters, so both are kept.
