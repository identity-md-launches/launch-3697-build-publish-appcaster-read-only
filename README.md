# appcaster

A read-only static feed of what people make and mint in Ethereum (chain 1) IMD apps. It has no backend, contract,
wallet connection, paid order or transaction. The published site is the committed static export in `dist/`
(`dist/index.html` plus relative assets). It uses hash routes and `base: './'`, so it works from an IPFS gateway subpath or an ENS name.

## Pages

| route | what it shows |
|---|---|
| `#/` | **apps to play with**: apps with a verified site, ranked by visible events in the trailing 7 days, counted in the browser at render time from timestamped snapshot events plus deduplicated live events, busiest first; the card shows the same count. Each card has a screenshot, name, one line and **open**. Below that is the pictured feed, newest first, one sentence per item, with links to the app, its site and the transaction where known. |
| `#/app/<address>` | screenshot or name tile, one line, maker credit (changeme and fivewords only), **open** / **contract** / **source** links, and the app's own feed |
| `#/apps` | every launch (one quiet row per launch, every contract that has events), by event count |
| `#/people` | the top 300 wallets ranked by feed event count, with their top apps |
| `#/p/<address>` | one wallet's events, grouped by app; each group shows 20 rows and a **show more** button for the rest |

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
node scripts/cache-media.mjs --rpc <url>       # site/media/*.webp + site/media.json (every mint, 5 MB budget)
node scripts/digest.mjs                       # site/digest.json (first screen) + site/abi-events.json (live reads)
node scripts/og.mjs                           # site/og.png share card
npm run build
```

## Data in this export

| file | content |
|---|---|
| `apps.json` | 517 contracts of 210 live chain-1 launches (custom_token excluded), keyed by lowercase contract address. Fields include `name`, `launchNumber`, `siteUrl` (verified site only), `sourceRepoUrl`, `description` (one line), `templates` (sentences for main events) and `maker` |
| `abis.json` | 287 verified ABIs from Sourcify (`files/any/1/<address>`) |
| `events.json` | snapshot of **every decodable event that passes the feed filters** for the 273 apps with event ABIs (the eth_getLogs filter carries all 517 app addresses; see coverage), from block **26,130,075** to block **26,586,892** (block hash `0x996a01eec3d2feded0476b55d911dc90b9964553974dd31bffe92bb7a4f425e1`): **67,305 events**. File SHA-256 `9554bd69b0809a68f7975a88a62dc8a613f1bf6d07207aa40aac42be1ad06fc1`. It uses a compact table form (`format: "appcaster-events/2"`, see `site/lib/snapfile.mjs`): 9.9 MB instead of 33 MB, and every field of every event is kept |
| `digest.json` | first-screen data: the newest 240 events, per-app totals, the timestamps of each app's events in the 7 days before the cutoff (`weekTimes`, so the page can age them out), the top 300 people, and the forward-verified ENS names |
| `abi-events.json` | event-only ABIs that the browser uses to decode blocks newer than the snapshot |
| `media/`, `media.json` | small WebP copies (5.2 MB, within a 5 MB-per-run budget) of 5 app previews (≤480 px) and of the art of 473 mints (≤320 px; older reused copies ≤480 px). `media.json` has an entry for 2,772 of the 2,854 distinct mints: a picture, or the token's name for a text card |

Loading order: the page shows the snapshot first (`digest.json`). It then reads newer blocks from `https://rpc.mevblocker.io` using `eth_getLogs` with all 517 app addresses in one filter, in windows of at most 10,000 blocks, and merges them, deduplicated by `tx:logIndex`. Each RPC request is aborted after 10 s (one retry) and the whole read after 60 s; progress is committed every 50,000 blocks so a retry resumes. If that read fails or stalls, the snapshot stays on screen and the status line shows a **try again** button. A read that finds nothing new changes only the status line; one that finds events re-renders while keeping the focused control, the strip's scroll and the page scroll. The full `events.json` loads only when it is needed: older feed pages, app pages and profiles.

## Feed rules (as implemented)

- One `new app: {name}` item per launch, using the contract with a site or the most events.
- Person = the first `address` field of the event, else the app itself (then the sentence says the app name).
- `Approval` and `ApprovalForAll` are hidden. `Transfer` is hidden except for mints from the zero address, which read `{person} minted {app} #{id}`. ERC-1155 `TransferSingle` from the zero address is a mint too: the person is the recipient (`to`) and the id is `id`, with the same sentence and the same large art. Snapshots that stored the operator are corrected on read (`withMintPerson` in `site/home.mjs`).
  Reviewed templates come next, for example changeme `Contributed`: `{contributor} made a wish: {wish}`, shown on `#BFE3FF`. Everything else uses `{person} · {EventName} · {app}`.
- The one-liners and sentences for the eight most active apps (Ponziramid, OGHook, HamsterHour, MarginaliaHook, KeelNotes, Pepeolithic, BMCHook, IMDuelHook) were written from each app's `sourceRepoUrl` README at its `sourceCommit` and from its ABI (`data/reviewed.json`). The four apps with sites also have one-liners. Other apps get a generic line such as "Uniswap v4 hook from IMD launch #N."
- `0xb9aae5df8205c0393e58782cd437bdeb94f1421d` is credited only on changeme and fivewords.
- Wallets show a reverse ENS name only when it resolves forward to the same wallet. This is checked at build time through the ENS ReverseRecords contract, and names must be lowercase ASCII `*.eth`. All other wallets show as `0x1234…abcd`. Wallets are never linked to real names or accounts. Amounts, balances and prices never appear in a sentence.
- All chain text (wishes, notes, token text) is inserted with text nodes only. Links pass `safeUrl` (http/https only).
- Pictures: mint art comes from `tokenURI` and is shown large and uncropped (`object-fit: contain`). Real SVG art is rasterized at build time by sharp. Missing art gets a square text card with the token name and text. App screenshots come from `https://api.imd.fun/artifacts/<previewHash>`, or a name tile when there is none. Pictures after the first four are lazy-loaded. No art is generated.

## Coverage and omissions

- Sites: `/sites` returns only the newest 100 of 1,439 sites. 4 launches join unambiguously: FlashLoanArbitrage, Changeme, FiveWords and IMDDaily (+IMDDailyVault). Launch #3528 (imdpicks vs imd-picks) is ambiguous and left unjoined. See `docs/catalogue.md`.
- ABIs: 230 of 517 contracts have no verified Sourcify source. They are listed on `#/apps` without events. 55 of these were not re-checked in this run (the time budget ran out); the previous run had found them missing (404).
- Mint art: `cache-media.mjs` looked up `tokenURI` for **all 2,854 distinct mints** in the snapshot (2,912 mint events), then cached pictures within the byte budget, taking apps in turn (newest mint of each app first) so no single collection uses up the budget. Identical art is stored once. Result: 473 mints have a cached picture (every mint of Registry, DareTrophy, FiveWords, PulseDrone, IMDDaily, NightWatchers, GoblinNFT, OGPass, Swarmlers and the single-mint apps; 78 InkPortraits, 50 Pepeolithic, 41 SeedClock, 40 KeelNotes, 40 BrokerPass, 39 NightFrogs including #500, 24 SwarmventCalendar). 2,299 show a square text card with the token's name. Why the rest have no picture, from the online run: the 5 MB budget (2,073 in that run, 189 more dropped from earlier runs to fit), 82 `gods.getnightshift.tech` metadata requests answered HTTP 522 (GodsOfIMDInhabitants, no entry), 27 IPFS images answered HTTP 429 at `dweb.link`, and 10 tokens have metadata without an image (Changeme, IMDenza). Real SVG art (including `image_data`) is rasterised by sharp; nothing is generated.
- Bundle size: the remaining ~2,000 pictures would add roughly 20 MB to the export, which is over the submission limit, so they are text cards. Raising `--budget-mb` and re-running the script caches more; it reuses what is cached.
- Live reads add events for apps with ABIs only. ENS names for wallets first seen in live blocks are not resolved (they show shortened).
- The RPC endpoint is the public one the brief names. In the first round the build machine's own RPC proxy refused every call (usage limit), so the snapshot used `https://rpc.mevblocker.io` directly. In this revision that proxy served the `tokenURI` reads, the digest's cutoff time and ENS checks. It limits `eth_getLogs` to 10-block ranges, so log reads went to `https://rpc.mevblocker.io`, which accepted all 517 addresses in a 10,000-block window. `site/chain.mjs` also splits a window on HTTP 504 (the public RPC timed out on one 5,000-block window).
- `events.json` was not rescanned in this revision. The snapshot was originally read with a filter limited to the 273 ABI apps. Logs of the other 244 addresses cannot be decoded, so they could never enter the file. As a check, the snapshot's last 10,000-block window (26,576,893–26,586,892) was read again with all 517 addresses on `https://rpc.mevblocker.io`. It returned the same 50 events as the snapshot, with none missing and none extra.

## Validation (run on this machine, revision 2)

| check | command | result |
|---|---|---|
| production build | `npm run build` | passed (Vite 6.4.6; JS 35 kB, CSS 9 kB) |
| typecheck | `npx tsc --noEmit` | passed, exit 0 |
| unit tests | `npm test` | 40/40 pass. New: the address filter carries every app address, including the ABI-less one; a stalled request is aborted by its timeout and by the caller's signal; an ERC-1155 `TransferSingle` mint names the recipient and id, also for older snapshot rows; `image_data` SVG is rasterised |
| full-address log read | read of blocks 26,576,893–26,586,892 with all 517 addresses on `https://rpc.mevblocker.io` | 50 events, identical to the snapshot's 50 in that window |
| interaction test | Playwright 1 / Chromium against `dist/` served at `/sub/`, RPC stubbed, 390×844 and 1280×844 | all passed. Clock at 2026-12-16 17:13:59 UTC with head = cutoff: every card reads "quiet for 7 days". Clock 1 h after cutoff: IMDDaily "42 in 7 days", Changeme "27 in 7 days", and the order matches. First eth_getLogs POST has 517 addresses. **open** on the first screen (bottom at y=463 at 390). "0xa4ad…5717 minted IMDDaily #47" shows cached art (330 px wide at 390). "0x9b8d…e089 minted NightFrogs #500" shows its rasterised SVG (natural width 320). The launch sentence is 16 px system sans, weight 400. No horizontal overflow and no console errors. The skip link on `#/people` keeps the hash and h1 and focuses `main`. Profile group: 20 rows → **show more** → 80, focus on row 21, "Showing the newest 80 of 516." Held RPC with focus on Changeme **open** and strip scrollLeft 292: after "0 new", focus and 292 px are kept. Never-answering RPC: **try again** after 20.5 s with the 30 snapshot rows kept. `/events.json` returning 503: rows 90 → 150 → 210 → 242 with the strip kept and the alert "Older events could not be loaded."; retry fetched `events.json` again and showed 270 rows |
| design probe | `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` (320/390/1440) | **16/16**. The 390 screenshot shows the strip, IMDDaily's screenshot and **open** on the first screen (the probe's sandbox cannot reach the RPC, so its status line shows **try again**) |

Not performed: a stubbed *new* live event that changes a strip count in the browser (the count path is the same `weekCount` function used above, fed by `S.live`), screen-reader testing, and browsers other than headless Chromium.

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
- Finding (revision 2), fixed: "Skip to content" followed `#main`, which the hash router read as home. It now focuses `main` in place (`site/main.ts`, skip handler near the end).
- Finding (revision 2), fixed: a live read that found nothing rebuilt the page, so focus moved to BODY and the strip's scroll reset. Now nothing is rebuilt then, and a rebuild keeps focus and scroll (`rerender` in `site/main.ts`). "show more" moves focus to the first new row.
- Finding (revision 2), fixed: launch rows set their sentence in mono. The `.item-launch .sentence` rule is gone (`site/style.css`).
- Remaining limitation: the feed can show the same transaction twice when an app emits both a custom mint event and the ERC-721 mint (for example KeelNotes `NoteMinted` plus `Transfer`). Both pass the feed filters, so both are kept.
