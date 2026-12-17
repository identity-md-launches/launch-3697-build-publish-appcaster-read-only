# appcaster

A feed of what people make and mint in Ethereum imd apps, with public notes and the apps you can open and play with. Live at https://appcaster.imd.site. No balances or prices in its own text and no connect button. The one wallet moment is posting a sidenote (below).

Snapshot in this build: <!-- snapshot -->block 26652919, 2026-12-17 22:01 UTC<!-- /snapshot -->. The build rewrites this line.

Sites read: <!-- sites -->2026-12-17 22:19 UTC, block 26653008<!-- /sites -->. The build rewrites this line too: the real time of the site read and the newest chain block when it finished.

## Commands

```
npm ci              install
npm run data        read everything again, every step in order; stops at the first failure
npm run build       read the chain up to its newest finalized block, then write dist/
npm run preview     serve dist/ on this machine
npm run dev         the page from source (needs a dist/data/ from a build)
npm run typecheck
npm test
node scripts/hidelists.mjs   only the hide-list step: check the pinned script, read the lists into site/notes.json
node scripts/delivery-titles.mjs   the titles of swarm delivery jobs (api.imd.fun, one read a second) into site/delivery-titles.json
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

Public notes are events on the Sidenotes contract `0x6225e2eacdf209fa4c28c14e645135176b805898` (Ethereum, launch 3737, https://sidenotes.imd.site). `site/notes.mjs` follows the contract's own index: `lastGlobal()` names the block of the newest note and each note names the block before it, so every read asks for one block. Each block's notes are drawn as it answers, and the index is read again every minute. Encoding and decoding follow sidenotes.js 1.1; appcaster draws its own rows and threads.

- **Targets** (lowercase): an app `eip155:1:<lead contract>`; a token `eip155:1:<contract>/<id>`; a site `https://name.imd.site`; a swarm job `imd:job:<id>`. "add a note" on a row writes to the minted token when the row has one, to the job on a swarm work row and on a delivery ("the swarm painted door 13 of …"), to the site on a site row, else to the app. appcaster never writes a note about a transaction: `writeTarget()` turns one into the job it delivered, the token it carries or its app, for new notes and replies, and `sendPost()` refuses anything that is not an app, token, site or job. A transaction appcaster has no row for gets no post box. A like or a hide carries the target of the note it names, as sidenotes.js does, so every reader finds it beside that note.
- **Threads** include everything under the subject (`parentsOf`/`inScope`): an app holds its contracts' tokens, its sites, its swarm jobs and transactions; a site holds the jobs of all its versions; a token holds every transaction that carries it; a job holds its delivery. This comes from `data/owners.json` (every app, site version, job and delivery the build knows, `ownersData` in `scripts/split.mjs`) and the live rows, not from which feed rows are loaded; a transaction outside the loaded rows is read from its history page. A reply stays with the note it answers. A note not about the subject itself has a label ("on door 14", "on issue #54", "on a swarm job: …", "on the site: x.imd.site", "on a transaction: …"); pressing it shows that thing's own thread in place.
- **Feed**: a note is a row ("{author} left a note on {thing} of {app}", a reply "{author} replied to {author} on …"), text as plain text under it, then replies · 2, all 3 notes on {thing}, like · 2 (hide on the visitor's own notes). Likes and hides are never rows. Every other row shows "3 notes" or a quiet "add a note" at the right of its bottom line; it opens the thread in place with a post box at its end. "notes" is a fifth filter.
- **App and site pages**: tabs "activity"/"versions" and "notes · 12"; the notes tab has the post box first, then "everything · 12" / "just the app · 4" (or "just the site"), then the thread newest first with replies indented. The Sidenotes app's activity is its notes, and its events count is its Note logs.
- **Posting**: "post note", "reply", "like" and "hide" ask `window.ethereum` for accounts, the chain (a switch to Ethereum only when another chain is selected) and then one `eth_sendTransaction` to the Sidenotes contract calling `post`, value 0. No connect button, no approvals, no signing, no wallet library. After the receipt the note shows at once with "posted · view transaction". `eth_accounts` is read silently, only to show "hide" on your own notes. One action at a time for each box or note: the button stays off until the wallet or the receipt answers. The text can be edited meanwhile, and an edited draft stays in its box. An incoming note leaves a text box's focus, selection and place on the screen as they were.
- **Cost line**: "recent notes cost 5 to 19 cents · public forever" from the receipts of the newest 8 note transactions (gas used × effective gas price) and the Chainlink ETH/USD feed `0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419`; under 3 receipts, "posting costs gas · public forever". This is the only dollar figure appcaster shows.
- **What shows**: `noteShows()` in `site/notes.mjs` is the one function: a note (kind 0) shows when its own author did not hide it (kind 2), the hide lists answered "show" for it (see Hide lists below) and no note above it is hidden by a list. Likes count once per author. Text is limited to 4,000 bytes, counted as typed.

## The notes fix pass

1. **A note's thread is its replies.** On a note row "replies · 2" (or "reply") opens only that note's replies, with "reply to {author}" under them. Next to it "all 3 notes on {thing}" opens the thing's thread, whenever the thing has more than this one note. Replies count: only that thread has the box for a new note on the thing. Rows about a door, an app, a site or a job are as before. A site row is about its site, also when the site belongs to an app.
2. **A note's author is a person.** Notes, replies, likes and hides count for the wallet that wrote them: on its profile and in the Sidenotes app's wallet count and "top users".
3. **Footer and description** say what the wallet is for.
4. **Sidenotes' screenshot** is taken from its site (`scripts/site-icons.mjs`). `SHOT_HOSTS=sidenotes.imd.site PLAYWRIGHT=<its package> node scripts/site-icons.mjs` takes screenshots only and changes no site name or icon.
5. **First rows.** A snapshot under 3 hours old draws its rows at once (`FRESH_SNAPSHOT` in `site/home.mjs`).
6. **Tabs** have the height and look of the filter buttons (36 px, label centred) on every page.
7. **The last review's findings.** An issue's publication belongs to the issue's thread. When a node refuses a block range, each half's rows are drawn as that half answers, whether it named a range limit (`site/chain.mjs`) or only "invalid argument" (`readEventsChunked` in `site/live.mjs`). A hidden note leaves "posted · view transaction" in the panel it was hidden in, the replies panel too. The "notes" filter is there even in an empty feed, and says whether notes are being read, could not be read, or there are none. Times are filled in after the notes. Focus stays on a notes control when a redraw changes its count (`data-focus`, `restoreFocus` in `site/home.mjs`).

Not done here: the "Hosted" row and the live address come from the publisher (see the limits).

## Review round (15 dec, revision)

Eight high and three advisory findings from the last review, each reproduced on the export before it was fixed:

- **A reply inside a thread** changes only its own note: the bubble's state, then that note's replies and reply box below it (`retail` in `noteItem`, `site/notes.mjs`). The list, the notes above and the bubble itself stay where they are.
- **The build's notes are in `data/home.json`**, the feed's first file. They are drawn with the first rows. The notes code is part of the first bundle, and the 1.5 s hold (`NOTES_HOLD_MS`) is gone.
- **Live notes wait behind "N new · show"**, in open replies panels and counts too. The feed sets the accepted block with `setCut()`; "show" moves it. Notes the visitor posts show at once.
- **"1 new · show" for a launch with no events** moves the cut past that launch's block (`showNew` in `site/home.mjs`).
- **Nested replies** are drawn under their parent's replies panel key, so closing it drops their messages and closes their boxes. The Hide button in a replies panel has its own status line.
- **The note bar stays on one 32 px line at 390 px.** "all 3 notes on {thing}" sits 14 px after the heart and scrolls inside the middle space when it is long (`.all-notes-wrap`).
- **An update row with a thumbnail** starts its bar 76 px in, under the sentence (`.has-line-thumb`).
- **A launch picture's corner button** opens the catalogue's original screenshot (`data-full`), not the cached copy.
- **Escape on a note row's bubble** checks only the open panel's box for a draft.

## Review round 2 (15 dec, revision)

Six high and one advisory finding. Each was reproduced on the previous export, then fixed:

- **Closing the last thread at the bottom of the page** no longer moves the row. `local()` measures the row before the repaint (`keepRow` in `site/notes.mjs`). If the shorter page would pull the scroll up, it adds an empty `#keep-room` block at the end of the page and puts the row back. The block shrinks as the reader scrolls back up and goes on a page change.
- **The build's notes from `data/home.json`** are taken whenever that file arrives, even when an app page already asked for `data/notes.json` (`NOTES.built`). The first feed after an app page has them in place.
- **"N new · show" accepts notes by id, not by block.** The build's notes, the notes counted when "show" is pressed, and the visitor's own notes are accepted (`accepted` / `acceptNotes` in `site/notes.mjs`). A reply read later from a lower block still waits for the next press, in rows, open replies panels and counts.
- **An empty notes filter** shows "3 new · show" above "no notes yet" when notes are waiting (`renderHome`, `site/home.mjs`).
- **Each replies panel keeps its own messages.** A status is stored under its panel and its key (`fkey`), so two panels showing the same reply keep their own "not sent" lines. Closing one panel leaves the other's.
- **A deep reply's bar stays on one 32 px line at 390 px.** Note bars do not wrap from 360 px up. At phone widths, replies past the second level are not indented further (`site/style.css`, end of file).
- **Escape on a bubble** checks only the reply box drawn in that bubble's own panel (`boxEmpty`). A draft in another panel for the same note no longer keeps it open.

## Polish pass (15 dec)

Only what the brief lists. No new features.

**A. One row skeleton.** Every row on every page is: sentence, time line, optional body, bar. The bubble's left edge is at the card's left content edge and the right button ends at the card's right content edge (measured on 194 feed rows and 100 app-page rows at 1280 and 390: 0 px off on every row).
- Update rows (`swarmRowItem`, `site/feed.mjs`): the sentence on the first line, the time on its own line under it, and a 64 px square screenshot at the right of the sentence block, the same place and size as a door row's `.pic-thumb`. The bar starts at the card's edge; the old 76 px inset is gone.
- Upkeep rows ("OG · 1 upkeep transaction today"): white, the same padding as every row (the 4 px extra and the grey are gone), the same wording, and a time line with the fold's day ("today").
- Swarm and site rows keep their 3 px blue left edge, taken out of their padding, so their content starts where every other row's does.
- On an app's own page rows have no "app ↗"; "tx ↗" goes to the right edge (`data-out` on the button, `.app-view` in `site/style.css`).

**B. The top.** A 1 px `#2A2A2A` line under the header at every width. The strip's label row ("apps to play with · most active this week", "all 156 apps →") is 12 px under that line and 12 px above the cards. The filter is now "sites & swarm" (feed and app pages). The filters fit on one line at 1280; at 390 they are one line that scrolls sideways. "2 new · show" is 32 px tall, the cards' width, 13 px mono.

**C. Small things.**
- Side boxes have the cards' 1 px ink line.
- Under 600 px a row's sentence line height is 1.6 (1.9 wider).
- A picture's box has its final size before it loads: its stored size, or with none a square that stays square (the picture is contained in it); the 240 px grey loading box is gone. Pictures fade in over 150 ms (`fadeIn` in `site/home.mjs`, `fillMint` in `site/mint-picture.mjs`; no fade with reduced motion).
- Icons are read at build: `scripts/favicons.mjs` (apps) and `scripts/site-icons.mjs` (sites) read the page's `<link rel="icon">`, resolve relative addresses against the page, take svg, png or ico as served (checked by their bytes, so an html "not found" page is never an icon), then try `/favicon.ico`, else the letter tile stays. Sites without an icon are asked again on each run. Sidenotes now shows its own `favicon.svg` (`site/icons/306bd4799a02d99c.svg`). Run `node scripts/favicons.mjs` and `BUDGET=100 node scripts/site-icons.mjs`; this run added icons for christmastree.imd.site and og.sites.imd.fun and kept the page titles as they were.
- One focus style: a 2 px ink outline, 2 px out, on links, buttons and chips. On the black header and strip that line is white, because ink cannot be seen on black.

**D. The last review's findings.**
- `site/notes.mjs:551`: closing a nested reply box measures its bubble before the repaint and puts it back with `keepRow` (adding room at the page's end when needed). Measured at the page's end: 0 px at 1280 and 390.
- `site/home.mjs:1515`: "show" now accepts the items read so far by id (`cut.ids`, `feedId`); the cut's block and time stay the build's. A batch read later, including the gap's lower blocks, waits behind the line for the next press.
- `site/home.mjs:645`: when the cached copy stays, the live tokenURI read gives the corner button the token's own image address (`data-full`). An on-chain `data:` original opens as a `blob:` address of the same bytes.
- `site/home.mjs:811`: likes and hides read after the first draw count in "N new · show" (`pendingActs`), also when they are the only update.
- `site/notes.mjs:487`: each reply box has its own key per panel (`replyKey(note, panel)`), so its draft and status are its own, and each drawn box has its own id, so its label focuses its own text area.

Not done or not checked in a browser here: the two-boxes case (487) and the late batch (1515) were not set up in a browser, because they need two panels on one note and live arrivals. They are covered by code reading and `tests/polish-two.test.mjs`. The IMD Daily button (645) depends on the live tokenURI read and was not clicked in a browser. (Superseded in review round 3: the converted 40 px WebP icons are gone, and every icon is the site's own file.) The "Hosted" row and appcaster.imd.site are done by the publisher from the committed dist/; this job did not publish.

## Review round 3 (15 dec, revision)

Six findings from the independent review, each reproduced in code first, then fixed. Answers are in `.imd-responses.json`.

- **Slow pictures** (`site/mint-picture.mjs` `hideIfSlow`): a figure holding an `<img>` (its request is in flight) or a sized placeholder is never hidden by the 5 s timer. Its reserved box stays until the request answers: the image fades in, or a failure gives the text card (`fillMint`) or removes the figure (`sizedFigure`'s error handler).
- **Chip focus outline** (`site/style.css`, end of file): the feed and app filter strips have 4 px of padding inside their scrollport (12 px at the sides under 680 px), offset by negative margins so the strip does not move. The 2 px outline at 2 px offset fits inside.
- **IMD Daily's original picture** (`scripts/originals.mjs`, a new `digest` step): every cached mint picture without a recorded original gets its token's metadata image address as `img` in `site/media.json`. This run recorded 202 (issue #54 → `…/files/f73f617ff08e…5321111.png`). 259 have no https or ipfs image (on-chain `data:` pictures and similar) and 1 could not be read. `fillMint` sets the button's `data-full` from it at first draw. A copy without one is `data-full-pending` and its button opens nothing until the live read answers (`recheckMint` clears it).
- **Late site activity** (`site/home.mjs` `swarmView`): site rows are no longer compared by time with a cut that mixes the chain and site snapshots. The feed keeps the version of each row the visitor accepted (`state.swarmShown`). A row only the live sites read made (`live: 1`, `site/sites-store.mjs`), or a job folded into a day's row since it was accepted (its `lj` changed), waits behind "N new · show". Meanwhile the accepted version stays in its place. Each press accepts the rows read so far.
- **Site icons** (`scripts/site-icons.mjs`, `scripts/favicons.mjs`, `vite.config.ts`): the build now runs icon discovery for apps and sites before bundling. Every site's page is read again. Its declared `rel="icon"` links are tried in order (then apple-touch-icon), and only then `/favicon.ico`. The bytes are stored unchanged if they are svg, png or ico; otherwise the letter tile is used. The 40 px WebP conversion is gone, and converted entries from older runs are dropped. A site that cannot be reached keeps its last own file. Wheelmates now uses its `img/wheel-0.png` (1,439 bytes, sha256 `e4190999121523f0906045ad58099351509b5998bb885246c6e893550303b12c`), and Sidenotes uses `favicon.svg`. This build: 700 read, 104 without one.
- **Slow first rows on app pages** (`site/views.mjs` `viewSig`): the signature is collected in one traversal and joined once. A synthetic 300-row page took 280 ms before and 4.6 ms after, with identical text (`tests/review-three.test.mjs` checks 2,000 rows under 500 ms).
- Advisory, also done: update-row thumbnails use the shared `img` helper (150 ms fade, lazy, empty alt, 64 × 64). A grouped row's "show each" list is drawn before the bar.

### Checks run (this round)

- `npx vite build` (with `RPC_URL` set to a mainnet node): passed. Snapshot to block 26637798; icon discovery ran; 2744 files in dist.
- `npx tsc --noEmit`: passed, no errors.
- `npm test`: the 208 earlier tests passed before the new file was added. `tests/review-three.test.mjs` (4 tests) passed: site-row acceptance, linear signature, the in-flight box, and the original's address.
- **Not run: browser checks and the design probe.** Playwright's Chromium could not start on this machine (`libglib-2.0.so.0` is missing, and system libraries cannot be installed here). So nothing was rendered or measured this round at 1280 or 390, with or without a wallet: first-row times on cold app links, the focus ring on screen, the 7 s delayed picture, the popup address of the corner button, and `taste.mjs`. These findings are covered by code reading and the unit tests above.
- Better Interface review this round covered only the changed areas: accessibility (focus visibility on chips), UI (loading states, picture boxes) and layout (row body order). No new findings beyond the reviewer's.

## Review round 4 (15 dec, revision)

Two high findings and one advisory. All three were reproduced in Chromium on the previous export, fixed, and checked again on this one. Numbers are in [docs/validation.md](docs/validation.md).

- **Slow pictures** (`fillMint`, `site/mint-picture.mjs`): the 8 s wait now only moves on to the next source. The last source (a cached picture has only one) keeps its request and its frame until it answers, and the picture fades in there. When every source failed, the mint's text stands in the same frame at the same size (`.pic.failed`). A picture that was replaced can no longer restyle the figure with a late load, error or timer (`fig.mintImg`).
- **First rows on an app link** (`start`, `site/home.mjs`; `rowSig`, `site/feed.mjs`; `viewSig`, `site/views.mjs`): a row's signature is collected once and joined once, and the page's signature reuses it. The catalogue, the app's file, the page code and the kept live read are asked for together. The first draw holds the first 8 rows (`FIRST_ROWS`); the rest of the list and "top users" follow in the next frame.
- **Opened wallet lists** ("3 more wallets") sit above the bar, as "show each" already did (`groupItem0`, `site/feed.mjs`).

Checks run: `npm run build` (2,744 files), `npm run typecheck`, `npm test` (218 pass), browser checks at 1280 and 390 px with and without a stub wallet, and the design probe (15 of 16; `casing` fails on the upper-case side box titles, as before). Round 3 could not start a browser; this round could.

Limit: an app link that uses a helper contract's address opens the right app, but the browser console shows one 404 for that address's file. Links inside appcaster use the app's own address.

## Known limits

- The snapshot ends at the newest finalized block, about 15 minutes behind the head. The browser reads the rest.
- The explorer's job pages do not allow reads from another site, so the browser reads the same order text from https://api.imd.fun/jobs/{id}. It reads at most 12 job records and the files of 6 sites a visit: a site's `index.html`, its first two scripts and up to two JSON files they name (such as `imd-deployment.json`), read as text for contract addresses and never run. A site past that is linked by the next build.
- api.imd.fun answers about 60 reads a minute. `npm run data` waits, and gives the site files and other swarm work 40 seconds each (`SCAN_SECS`, `WORK_SECS`) and the icons and titles 60 (`BUDGET`). What is left is read by the next run. In this run 180 of 804 sites have their page title; the others keep the explorer's name.
- A contract launched after the build shows its launch, but its events wait for the next build, because its ABI is not here yet.
- A delivery may add 8 MB to the repository, so this build keeps 2 MB of new cached pictures, the newest first. Other new pictures load from their own address, and a row loses its empty box after 5 seconds.
- Under 360 px wide a note bar with Hide and a long thread link may still wrap to a second line. The brief checks 390 and 1280.
- "N new · show" accepts notes by id. Newer activity rows (events) are still accepted by block, because the live read takes them in order from the build's block up.
- The build snapshots notes up to its own block (`scripts/notes-snapshot.mjs` → `site/notes.json`). `scripts/split.mjs` puts them into `data/home.json` too, so the feed draws them with its first rows, with no separate request and no hold. A visit that starts on an app page, profile or people page reads them from `data/notes.json` beside its own file, so there a built note can appear a moment after the rows. Newer notes come from the browser's walk of the contract's index, one block per read, once a minute. On the feed they wait behind "N new · show", and that includes replies and counts inside rows already on screen. On other pages they are added when read.
- A swarm delivery newer than the build has no notes control until its job is read from its result (its receipt, then IPFS or api.imd.fun). `site/deliveries.json` holds the job of all 264 built deliveries; `scripts/swarm.mjs` reads the new ones with every build.
- A site row writes notes to its site (its swarm job is in the site's thread); a swarm work row writes to its job.
- Hosting (the explorer job's "Hosted" row, appcaster.imd.site) is done by the publisher from the committed dist/; this job did not publish.
- "Back" keeps your place while the page stays open. A reload starts at the top.
- An app is left off the lists when every contract of its launch is named as a token or a pool hook and it has no site.

## Hide lists (16 dec)

Notes that a public hide list marks as hidden are not shown. Nothing changes onchain and no note is deleted; appcaster has no way to reveal a hidden note.

- **Pinned script.** `npm run build` downloads https://hidelists.imd.site/hidelists.js and keeps it as `site/hidelists.js` (copied to `dist/hidelists.js`) only when its sha-256 is `2fadb02b047446ebe428879491d3c6fbd58869b74afd5212a8874b0d48329531` (34,290 bytes); `scripts/hidelists.mjs` `checkPinned()`. Any other file stops the build with that message and nothing is shipped; the build first writes what it fetched (its sha-256 and size) into the next sentence of this README (`recordPin()`). If the download fails, the kept copy is used only when it has the same hash. The file fetched for this build matched the pin. `dist/index.html` loads it with the one tag `<script src="./hidelists.js" data-lists="b9c08bf8-…,88b52f3c-…" data-show="all" data-fallback="show">`: the first list is "general", the second "trial". No script is loaded from another site.
- **At build.** The same pinned script runs in a Node sandbox (`sandbox()`, `readHidden()`) and reads both lists. The note ids they hide go into `site/notes.json` as `hidden` (`{read, lists, ids: {noteId: reason}}`). That file travels inside `data/home.json` and `data/notes.json`, so the first draw already leaves those notes out. This build: general had no entries, trial hid one note (`0x7a6427f3…0ff9`, spam).
- **In the browser.** Every note (kind 0, top-level or reply) is asked `hidelists.check("eip155:1:0x6225…5898/<note id>", author, block)`, starting 1 s after the first rows. A note is drawn only on `{action: "show"}`. A note with no answer yet (newer than the build) waits for its answer. The rule is applied in `noteShows()`, so it covers feed rows, the "notes" filter, threads under a row, replies, an app's or site's notes tab ("everything" and "just the app"), profile rows and the "all N notes" list. A hidden note has no row, text, author or placeholder. Its replies are not shown, and likes on it are not counted (`countable()`). Counts follow what is shown: the bubble, "notes · N", "all N notes", and profile and people counts.
- **The line.** Under a thread, a replies panel or a notes tab that has hidden notes, the script's own `hidelists.line(answers)` is shown (for example "1 note hidden: spam"). The feed shows no such line.
- **Still.** If an answer from the script hides a note that is already drawn, or shows it again, the change waits (`settleLater()`). Rows the visitor is looking at do not disappear or move. A panel the visitor opens or switches (a thread under a row, a replies panel, a note's own replies, an app's or site's notes tab, "everything" / "just the app") is drawn with the newest answers known at that moment, with its counts ("all N notes", the bubble, "notes · N") and its line (`markFresh()`, `freshly()`). An answer that comes after that waits for the panel's next explicit draw. Everything takes effect on the next page change. A note the visitor has just posted shows at once.
- **Refresh.** The pinned script keeps its lists for ten minutes. After that, in an open tab, a fresh copy of the same file (`./hidelists.js`, the same tag settings) reads both lists again in the background, checked every minute and on each page change (`refreshLists()`). Every note is asked again, and changed answers wait as above.
- **Depth.** A reply at any depth under a hidden note is left out, and so are likes on it. The walk follows the whole parent chain and stops if a chain loops (`ancestors()`).
- **Fallback.** If a list cannot be read, notes are shown (`data-fallback="show"`) and the footer adds "· hide lists could not be read". If `./hidelists.js` itself cannot load, every note shows, including one the build's lists hid, and there is no hide line. The footer warning is set from the build's own read (`hidden.read`) and again after every read in the visit.
- **Footer.** "notes filtered by hide lists: general, trial ↗". The arrow links to https://hidelists.imd.site in a new tab, and the list names are plain text.
- **New outside calls.** The script reads `api.imd.fun` and `raw.githubusercontent.com`. With `data-show="all"` it never reads its RPC hosts and never asks for a wallet. (`ethereum-rpc.publicnode.com`, also seen in the browser, is appcaster's own second node in `site/chain.mjs`, not new.)
- **Last review's findings.** `site/mint-picture.mjs`: a picture box is never hidden while it waits (`hideIfSlow` keeps it). An uncached picture keeps its square through the metadata and image loads. A box that was waiting loads its image eagerly as soon as its source is set, and a failed source keeps its frame. A metadata read that fails (an HTTP error or no answer) also keeps the frame (`mintMedia`'s `onFail`, `failMint`); only metadata read without a picture gives the text card. `site/style.css`: the "all N notes" scroll area (`.bar .all-notes-wrap`) and the app and site page tabs (`.tabs.view-tabs`) have the feed filters' 4 px focus room, with negative margins so the bar stays one 32 px line. From 360 px up the "all N notes" box takes its label's width (`flex: 0 1 auto`) so its right-hand focus room is not cut by the spacer.

Checks for this pass are in [docs/validation.md](docs/validation.md#hide-lists-pass-16-dec), and for the review round after it in [docs/validation.md](docs/validation.md#hide-lists-review-round-16-dec).

Not done here: the job page's "Hosted" row and the live address at appcaster.imd.site come from the publisher after this job. Nothing was published from this machine.

## Hide lists review round 2 (16 dec)

- **Feed filter change** (`NOTES.leave`, `site/notes.mjs`): a change of filter or page on the same route (`#/?filter=notes`) is an explicit redraw. Settled answers apply before the list is drawn again, so a newly hidden note no longer comes back. Rows on screen still stay while answers arrive.
- **Failed refresh** (`refreshLists()` → `unreadable()`): when the fresh copy of `./hidelists.js` cannot load, the lists count as unreadable. The footer says "hide lists could not be read", and every hidden note is queued to show from the next explicit draw (`data-fallback="show"`). Notes that arrive meanwhile show. The retry runs a minute later.
- **Refresh age** (`checkAll()`): the ten-minute age is set once, when a checker instance finishes its first list read. Checking newer notes with the same instance no longer pushes the refresh back.
- **Reply threads** (`noteItem` `tail()`): an open reply thread has its own `hidelists.line()` line for its hidden replies, between its replies and its reply box. It closes with the thread.
- **Malformed metadata** (`mintMedia`, `site/live.mjs`): a response marked as JSON that cannot be parsed is a failed read, so the picture keeps its square (`failMint`). Valid metadata without a picture is still a text card.

Checks run: `npm run typecheck`, `npm test` (235 pass), `npm run build` (2,745 files, pinned script ok), Chromium at 390 and 1280 px, and the design probe (15 of 16; `casing` as before). Details are in [docs/validation.md](docs/validation.md#hide-lists-review-round-2-16-dec).

## Note box review round (16 dec, revision)

Eleven findings from the review of the note box, posts and the "about" chooser. Each was reproduced first and then fixed. The answers are in `.imd-responses.json`.

- **Site search on a fresh feed** (`aboutSearch.load`, `aboutControl` in `site/notes.mjs`): opening "about…" reads `data/sites.json` if no page has read it yet. When it arrives, the same words are searched again ("reading the sites list…" shows while it loads). Results are deduplicated by target, so an app and its own site are both offered ("Forecast Bounty" finds the app and `forecast-bounty-make-your-number.sites.imd.fun`).
- **The sent row** (`SENT`, `composeBox`): the wallet's hash puts the note at the top of the feed at once, marked "sent · view transaction". Its reply and like buttons stay off until the block gives it an id. If the feed filter would leave notes out ("onchain", "sites & swarm", "with pictures"), it switches to "notes". The receipt turns the row into the posted note, "posted · view transaction". If the receipt fails, the row is removed and the text goes back into the box.
- **While the wallet is asked**, "about…" and × are disabled, so the line always shows what the wallet was asked to post.
- **Escape** closes the empty top box from any of its controls. The chooser's list takes the first Escape, the second one closes the box, and focus goes back to "write a note".
- **Sidenotes notes → Activity by Escape** (`site/views.mjs`): Escape and the Activity tab now go through the same transition (`toTab`). It applies the settled hide answers, closes the notes panel and redraws.
- **Bare wallet targets** (`walletOf`): a target written as a bare `0x…` address counts as a wallet, just like `eip155:1:0x…`. A note aimed at another wallet is hidden either way, and a bare address equal to its author is that author's post.
- **A post under a later hide**: the exception for one's own post applies only until a list answers. A "hide" answer, including the first one, waits and then applies on the next draw, as it does for any other note.
- **Swarm rows about an app's site** (`rowChoices`): the order is token, then app, then site. "IMD Christmas Tree V3 was updated" writes to the app it names, and "the swarm job that made it" stays as the second option.
- **Long picks at 390** (`.compose-box` gets a `minmax(0, 1fr)` track, and the destination wraps): the textarea, × and "post" stay inside the box. The box keeps all four 1 px ink borders at 390 px.
- **"{author} posted"** on the author's own profile too.
- **Delivery job titles** (`scripts/delivery-titles.mjs` → `site/delivery-titles.json` → `data/owners.json`): the label reads "add a note on this swarm job: Swarmvent Calendar, door 15 of 24". The title is the heading of the job's public objective. All 265 delivery jobs have one.

Data: the build read the chain again, but only the header block number changed and no events were added. The previous data files were kept, so `dist/data/` differs only in `owners.json`, which gains 86 job titles and nothing else. The README snapshot line stays at block 26639521 to match.

Checks run (final export): `npm run typecheck` (clean), `npm test` (245 pass, 0 fail), `npm run build` (2,745 files, pinned `hidelists.js` sha-256 2fadb02b…9531 unchanged). Chromium headless shell, with Playwright installed outside the repository, ran 35 checks at 1280 and 390 px, with and without a stub wallet, and all passed. The design probe passed 15 of 16 checks: **casing** fails on the existing 1440 px side boxes, as before. Details are in [docs/validation.md](docs/validation.md#note-box-review-round-16-dec).

Not checked in a browser: the 11-minute hide-list refresh behind the Escape and own-post findings. These are covered by unit tests and by the shared code path. Nothing was published from this machine; the "Hosted" row and the live address come from the publisher.

## Fix pass (16 dec): phone pick, button label, row draft, picture modes, first draw

Six points, nothing else changed (no layout, wording or data rules beyond these).

1. **A pick in the top box is kept on a phone.** `aboutControl` (site/notes.mjs) has one click listener on the list that reads the tapped option's `data-target` (event delegation). `fill()` leaves the buttons alone when the answers are the same targets in the same order, and only updates their words if those changed. A phone's blur, which commits the keyboard's pending word and fires `input`, no longer replaces the button before its click arrives. The search field has `autocorrect="off" autocapitalize="off" spellcheck="false"` and is 16 px under 720 px wide, so iOS does not zoom (`.about-q` in site/style.css). The row chooser uses the same control and gets the same fix.
2. **The top button shows the pick.** After a pick it reads "about: {name} ▾". A long name ends in "…" inside the button (at most 26ch wide), and the full name stays in "posting on {name} ×". It goes back to "about… ▾" when cleared.
3. **Switching a row's target keeps the draft.** The typed words move to the newly chosen target's box, and focus goes into that text box. This also closes the last review's finding at site/notes.mjs:1086, where a keyboard pick dropped focus to the page.
4. **Picture modes stay put.** `placePictures` (site/feed.mjs) gives the large picture only to a row that really draws it (`drawsPicture`). When the swarm's row draws none, the newest row about the picture keeps it large. The feed keeps a per-visit memo of which row showed each picture large, so a filter, "show more" or a live read never moves it. Cause found in Chromium: the swarm's result picture for door 15 is read live after the first draw. On the next redraw the swarm's row "won" the picture, while the row that had drawn it large dropped to a 64 px thumbnail.
5. **A reload shows the newest rows at once.** Rows known at the first draw, and rows read in the first 3 s, are accepted straight into the feed in time order, with no bar. The window closes early at the first wheel, touch move, scroll key, press, click or page change; scroll events are not counted, because a reload's scroll restore fires them. Known rows are merged before the first paint. Rows read later in the window are merged in one redraw, and the row under the pointer is put back at its place on screen. After the window, "N new · show" works as before. (Since 17 dec the window is the first catch-up, not 3 s: see "Fix pass after the profile pass".)
6. **Kept.** The note box, posts, both choosers and the hide lists are unchanged. `./hidelists.js` was not downloaded again; dist/hidelists.js and site/hidelists.js both have sha-256 2fadb02b047446ebe428879491d3c6fbd58869b74afd5212a8874b0d48329531. The wallet rules are unchanged: it is asked only on post, reply, like or hide, for a transaction to the sidenotes contract with no ether. There is no connect button, no approval and no message signing.

### Checks run (16 dec, after the last source change)

- `npm run build`: passed in 3 m 34 s. It read the chain to block 26646062 (2026-12-16 23:05 UTC); split gave 67,247 events and 3,784 wallets in 256 group files; 2,745 files in dist (limit 4,000).
- `npm run typecheck` (`tsc --noEmit`): passed, no errors.
- `npm test`: 253 passed, 0 failed. This includes the new tests/fix-seven.test.mjs: picture modes across a redraw that learns the swarm result; a swarm row that draws no picture; saved rows 23 h old plus 10 newer rows known at first draw (all 60 join, the newest of the 10 is first, nothing waits behind the bar); and source checks for points 1–3.
- `tests/browser/fix-seven.check.mjs` on the served `dist/`, in Chromium headless shell (Playwright installed under `$TMPDIR`, missing system libraries unpacked there), 1280×900 and 390×900, no wallet: 19 of 19 passed. It covers: no "N new · show" at 0, 1 and 2.5 s; door 15 picture modes the same before and after "with pictures" → "everything"; field attributes, and 16 px at 390; an `input` event dispatched between `pointerdown` and `click` on "IMD Christmas Tree V3" still picks it ("posting on IMD Christmas Tree V3", button "about: IMD Christmas Tree V3"); the button stays inside the page; × restores "about…"; on "the swarm painted door 15", switching from the swarm job to door 15 keeps "kept words" with focus in the box; no page errors.
- Design probe `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste`: render, layout, targets, contrast, tracking, eyebrows, type-sizes (6), type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion and share all pass. Casing fails on the side boxes' uppercase headings ("most active this week", "new apps", "new sites"). Those were there before this pass and are left as they are, because this brief allows no layout changes.

### Not done or not checked

- WebKit was not run: Playwright's WebKit build needs GTK 4 and other system libraries this machine lacks. The iPhone case is checked by dispatching the same event order in Chromium, not on a real iPhone.
- With a stub wallet (`window.ethereum`, no real transaction), `tests/browser/review-six.check.mjs` passed 14 of 14 at 1280 and 390. These steps of `tests/browser/note-box.check.mjs` failed on this export: "a site can be found by name", "after choosing the job, the label names it", "after the chooser changed, it writes to the job", "box is the cards' width" (390, 366 vs 366), and console errors from the browser's direct reads of rpc.mevblocker.io (CORS). The same steps fail in the same way on the previous export (HEAD's dist, run the same way), so they are not caused by this pass. The check's fixed rows and site names no longer match the current data, and the RPC errors depend on this machine. Its other 55 steps passed, including "the wallet is asked only for posts (no signing, no approvals)".
- Hosting is done by the publisher after this job; this job does not publish, so the "Hosted" row and the live site at appcaster.imd.site could not be checked here.

## Review round of the fix pass (17 dec)

Four findings from the review were reproduced or checked, then fixed. Nothing else changed.

- **A late sites result lost a pressed About option** (high, reproduced). The reviewer blamed `fill()` replacing the buttons. That was part of it: `fill()` now keeps every option by `data-target`, removes only answers that are gone, inserts new ones in place, and waits while an option is pressed (pointerdown until its click, or 700 ms after pointerup). After that fix the pick was still lost in Chromium. A MutationObserver showed the real cause: the sites result also redraws the home feed, and that swap moved the whole note box (`div.compose`) into the new feed section, so the pressed button never got its click. `start()` in site/home.mjs now holds a redraw while the note box or a chooser is pressed, and runs it just after the click, or 500 ms after a release with no click.
- **Pictures changed size between filters** (high, reproduced in the old logic). `placePictures` (site/feed.mjs) now picks each picture's owner from the unfiltered feed, remembers it for the visit by picture key and row key, and carries it into every filtered or paginated view. In a view without the owner, every row about that picture is a thumbnail. The owner is picked again only if it leaves the feed or stops drawing that picture. If the swarm's row draws no picture, the newest row about it owns it.
- **Tab ended the 3 s window** (high). Tab only moves focus, so it was removed from the keys that end the window. Scroll keys, Space, Enter, wheel, touch move, pointerdown, click and page change still end it.
- **A stale hovered row was used at an early merge** (medium). The remembered row is cleared on `pointerout` to outside a row and on `pointerleave` from the feed. Right before the merge, the row must still match `:hover`.

### Checks run (17 dec, after the last source change)

- `npm run build`: passed. It read the chain to block 26646222 (2026-12-16 23:37 UTC); 2,745 files in dist (limit 4,000).
- `npm run typecheck`: passed.
- `npm test`: 259 passed, 0 failed. New: `tests/review-seven.test.mjs` covers picture owners across filtered views, a late older row, an unfiltered first page, and source checks for the chooser, the Tab key, the hover reset and the redraw hold.
- `tests/browser/review-seven.check.mjs` ran in Chromium headless shell on the served `dist/` at 1280×900 and 390×900, with no wallet: 26 of 26 passed.
  - Picture modes of every row with a picture were the same in "everything", "with pictures", "sites & swarm" and back.
  - With `./data/sites.json` held, "IMD Christmas Tree V3" was pressed and the sites result was released during the press. Then the mouse was released. The pressed button stayed connected, the line read "posting on IMD Christmas Tree V3" and the button read "about: IMD Christmas Tree V3".
  - Changed answers kept the button already drawn.
  - With the live reader's RPC held, then released, there was no "N new · show" with no input, and none after a focus-only Tab (scrollY 0). After the pointer moved from the first row to the header, the merge did not scroll the page (0 → 0).
- `tests/browser/fix-seven.check.mjs` (the fix pass's own check): 19 of 19 passed at 1280 and 390.
- `tests/browser/review-six.check.mjs` with a stub wallet: 14 of 14 passed.
- Design probe `taste.mjs --out test/scratch/taste`: 15 of 16 pass. `casing` fails on the same uppercase side-box headings as before, which this brief does not allow changing. The 390 screenshot shows the app strip, "write a note", the filters and the first rows.

### Not done or not checked

- WebKit was not run, for the same missing system libraries as before.
- The Tab and hover checks release the real chain's answers. Whether a newer row actually arrived inside the 3 s window depends on the chain at that moment. The feed did change in every run, but no hand-made door 17 event was injected.
- Hosting is done by the publisher after this job, so the "Hosted" row and the live site were not checked here.

## Profiles: collected, activity strip, start box (17 dec), and its review round

What a profile shows (site/views-profile.mjs, site/collected.mjs; the build writes each wallet's `collected` and `activity` into `data/wallet/{xx}.json` in scripts/split.mjs):

- **Tabs**: latest, collected · N, by app, built · N (apps made, no number at 0), all four on every profile that has anything on it. A tab with no rows shows its own empty words. Under 680 px the tabs are one line that scrolls sideways.
- **Collected**: every mint that appcaster already indexes (Transfer or TransferSingle from the zero address) that went to this wallet, or that appcaster attributes to it as minter (the event's `person`), deduplicated by transaction, log and contract. There are no contract calls, no balances and no values. One card per app, newest piece first (block, then log index, then address). The count uses the app's words: "16 doors of 24" (Swarmvent Calendar's fixed set of 24 comes from the app, not from one piece's metadata), "2 issues", "3 pieces". The noun follows the app: IMD Daily always counts issues, even when a token's title prints no issue number (that tile keeps its own title). A grid shows 5 across at 1280 and 3 at 390. Copies of one piece show "×N", and a notes bubble shows its count. More than 30 pieces gives "show all N". One grey line closes the tab.
- **Tiles**: a tile shows the picture the build cached (event media). A piece without one is a text tile whose token's current picture is read after the tab is drawn (see the fix pass below). Names stored by the build are shown in full and wrap. A tile opens the thread of its newest copy's token, which is the same subject the feed's mint row for that copy opens. The thread is placed right after the tile's grid row (`aria-controls` names it). When the column count changes while it is open (a window resized, a phone turned), it moves to the end of that row again, keeping its contents and focus.
- **Summary strip**: 30 UTC days, ink or `#E4E4E1`, with "active on N of the last 30 days". Days and "since" come from events, collected mints, the launches of apps the wallet made, its sidenotes, and the dated requests its "built" tab lists (Intake orders and explorer jobs). The event totals do not count orders.
- **Start box**: shown only on an empty wallet, and only once both first reads have answered: the app events up to the newest block, and the Sidenotes index down to the build's notes (or the contract's first note, when the build's file did not load). Until then the header shows with one line, "reading…". If a read fails, the page names it ("app events could not be read.", "notes could not be read.") with a "retry" button; the notes walk is also retried on its own. A profile with anything on it renders at once. "open today's door" appears only inside Swarmvent Calendar's one season (1–24 December 2026 UTC, per its own chain.mjs). At any other time the first row is the most active app this week.

Review round (9 findings and 3 advisories, all reproduced on the previous export; answers in `.imd-responses.json`): a minter-attributed mint is now collected; door tiles open the newest copy's token, as the feed row does; tiles make no tokenURI/uri calls; the start box waits for note data; the door is tied to the calendar's real season; app launches count in the strip and "since"; all four tabs are shown; the set of 24 comes from the app; same-block cards are ordered by log index; the thread sits under the tile's row; names wrap instead of being cut; a failed picture falls back to the named plain tile.

### Checks run (17 dec, after the last source change)

- `npm run build`: passed. It read the chain to block 26646730 (2026-12-17 01:20 UTC). Split gave 67,254 events and 3,787 wallets in 256 group files; there are 2,745 files in dist (limit 4,000).
- `npm run typecheck`: passed.
- `npm test`: 274 passed, 0 failed. `tests/collected.test.mjs` adds tests for the minter attribution with dedup, same-block card order, the fixed set of 24 without metadata, the 2026-only season and full piece names.
- `tests/browser/collected.check.mjs` ran in Chromium headless shell on `dist/` at 1280×900 and 390×844, with off-machine requests refused: 46 of 46 passed.
- A scratch replay of every finding ran at 390 and 1280 on the final export:
  - 0x4337… shows a Registry card with "Sworn #8" and four tabs, and 0xbe80… shows four tabs and "made 1 app · 0 events · since 11 nov". With the clock at 2026-11-12 its strip has 2026-11-11 on.
  - The door 15 tile and the feed's door 15 row both open `…a6c8…8376/106`.
  - Tiles made 0 tokenURI/uri calls on 0x22af….
  - 0x78fe… reads "1 door of 24".
  - With the clock at 2027-12-17 the first start row is not the door. At 2026-12-17 it is "door 17 is open now".
  - When door 13's picture returns 404, its tile becomes the plain "door 13" tile.
  - With the note fixture in both note files and both delayed 2.2 s, there was no start box and no "nothing yet" before the note. When both sources failed, the page showed "notes could not be read" with a retry button and no start box.
  - Card names wrap with no overflow.
- Design probe `taste.mjs --out test/scratch/taste`: 15 of 16 checks pass. `casing` fails on the same uppercase side-box headings as before, which the brief keeps as they are. The 390 screenshot shows the app strip, "write a note", the filters and the first rows.

### Review round 2 (17 dec, revision)

Three findings and one advisory, all four reproduced first. Answers are in `.imd-responses.json`.

- **Start box flash for a wallet whose only note is newer than the build.** Reproduced on the previous export (`DIST=<previous dist> node tests/browser/revision-collected.check.mjs`). It showed "nothing yet" and the start box at 174 ms, and the note at 2,355 ms. Cause: `NOTES.resolved()` accepted the build's notes file alone. Fix (`site/notes.mjs`): resolved means the first index walk finished (`store.state === 'live'`), and a failed walk sets `walk.failed`, which shows "notes could not be read" and "try again".
- **IMD Daily card said "2 pieces".** Reproduced on 0xe085…7f4e, whose titles carry dates and no issue numbers. Fix: `collectedGroups` takes `kindOf(app)` (`site/collected.mjs`), and `site/views-profile.mjs` gives "issue" for IMD Daily and "door" for Swarmvent Calendar. Numbered and unnumbered issues together also count as issues.
- **Orders missing from the strip.** Reproduced on 0x0085…059e: "0 events", no "since", 0 of 30. Fix: `activityOf` also takes the times of `ordersOf` and `jobsOf`. The page now reads "0 events · since 11 oct" and "active on 30 of the last 30 days".
- **Advisory: the open thread kept its 3-column place after a resize to 1280.** Reproduced. Fix: a `ResizeObserver` on the grid moves the thread when the column count changes. Contents and focus are kept.

Checks run after the last source change:

- `npm run build`: passed (2,745 files in dist). `npm run typecheck`: passed. `npm test`: 277 passed, 0 failed (`tests/revision-collected.test.mjs` adds the walk state, the IMD Daily noun and order days).
- `tests/browser/revision-collected.check.mjs` stubs the chain RPC. It ran in Chromium headless shell at 390×844 and 1280×900 and passed all of its checks: no start box at any point while a newer note is read, "reading notes…" while checking, a failed walk with retry, then the start box when nothing is newer, "2 issues", ink order days with "since 11 oct", and the thread at child index 5 after 390 → 1280 with focus kept. On the previous export it fails the start-box checks.
- `tests/browser/collected.check.mjs`: 46 of 46 passed. It now answers `lastGlobal()` with 0 ("nothing newer") instead of refusing it. With every chain read refused, an empty wallet now says "notes could not be read", as intended.
- Design probe: 15 of 16, the same `casing` result as before.
- The browser needed user-level copies of missing system libraries (libatk and others, unpacked from Ubuntu .debs into a temp folder through `LD_LIBRARY_PATH`). Nothing was installed system-wide.

### Not done or not checked

- Offline, or with every RPC refusing, an empty wallet never shows the start box. It shows "notes could not be read" and a retry, because the brief forbids the start box on a profile that has a note, and that cannot be ruled out without reading the index.
- WebKit and a real phone were not run. Hosting is done by the publisher after this job, so the "Hosted" row and the live site were not checked here.

## Fix pass after the profile pass (17 dec)

Four points, all done. Nothing else changed.

1. **The job count is back.** The summary reads "made 3 apps · 142 jobs · 40 events · 15 mints · in 5 apps · since 19 nov". The number is `builtJobs()`, the one the built tab shows above "jobs ordered" (`renderProfile`, `site/views-profile.mjs`). Orders made since the build are now read on every profile tab, so both places agree. A part whose number is 0 is left out, "0 events" too. The tab reads "built · 3", or "built" at 0. The header no longer repeats the summary at any width.
2. **Collected tiles** (`tileOf`, `putPicture`, `site/views-profile.mjs`; `pieceName`, `site/collected.mjs`).
   - A piece with no stored picture is drawn as a text tile. When it comes near the screen, its token's current tokenURI is read with the feed's own loader. The app's own image then replaces the text once it has loaded. The tile keeps its size: its contract's stored picture size, else a square.
   - The label is the token's own name. If there is none, or it is only the app's name, the label is "#" and the id. A name read live stays on one line, so nothing moves.
   - A wish tile shows the wish's first 60 characters as plain text, with "#" and the id under it. The wish comes from the app's own event (`wishOf`), else from the token's description.
3. **The start box waits for both reads.** See "Start box" above. The live read reports as soon as every app event is read (`onEvents`, `site/live.mjs`), before pictures and deliveries. Orders made since the build are waited for too, so a wallet that just ordered a job does not see the box flash; a failed read of orders does not hold it back.
4. **The "N new" bar is only for new rows.** `catchUp()` (`site/home.mjs`) replaces the 3-second rule. Until the chain, the notes' index and the live sites have each answered once, rows go straight into place in time order. It ends early when the visitor scrolls, opens something or types, and 15 seconds after the page opened (`CATCHUP_MS`) at the latest. A row the pointer is on still keeps its place.

### Checks run (17 dec, on the final export)

- `npm run build`: passed in 3 m 49 s. It read the chain to block 26651325 (2026-12-17 16:41 UTC); 2,745 files in dist (limit 4,000). `hidelists.js` was not downloaded again and has the pinned sha-256.
- `npm run typecheck`: passed. `npm test`: 282 passed, 0 failed. `tests/profile-fix.test.mjs` is new and has the requested case: a source that answers at 8 seconds with two older rows puts them in place with no bar.
- In Chromium headless shell at 1280 and 390 px, no wallet:
  - `tests/browser/profile-fix.check.mjs` (new; chain, sites and pictures are answered by the script): 51 of 51. It times the 8-second case, the 15-second limit, a scroll and typing on the real page, compares every tile's box before and after a picture arrives, and records every state an empty-looking profile goes through.
  - `collected` 46 of 46, `revision-collected` 22 of 22, `fix-seven` 19 of 19, `review-six` 14 of 14, `review-eight` 22 of 22.
  - `review-seven`: 24 of 24 in five of six runs on this export. One 390 px run failed one check (a row's picture mode changed after a filter), because the check sampled the feed after a fixed 3.5 s while rows could still join. It now waits for the catch-up first; the last two of those runs use that version.
- Against the real chain, pegzeus.eth's collected tab showed the pictures of door 16 and of issues #57 and #55 (minted after the last picture read), in place. One earlier run at 1280 px had no answer for the two issues within about 13 seconds and kept their text tiles. Six later loads all showed them, the four timed ones within 2 seconds.
- Design probe `taste.mjs`: 15 of 16. `casing` fails on the side boxes' uppercase headings, as before; this brief allows no layout changes.

### Not done or not checked

- `tests/browser/note-box.check.mjs` fails 12 steps here (the sites list, the job choice and the 390 px box widths among them). The previous export fails 13 in the same environment, where that check's direct reads were refused. The note box was not changed.
- A picture read that fails is not asked again until the next visit, as in the feed.
- WebKit and a real phone were not run.
- The "Hosted" row and the live address come from the publisher after this job, so they were not checked.

## 17 dec pass: live sites, live apps, the "N new" bar, the loading tile

All four points were done; the live-app activity was added in this pass's review round (below). Nothing else changed.

3. **The "N new" bar.** The first catch-up ends only on real scrolling (scrollY changed, not counting the page's own scrolling), opening a thread or typing (`settleWatch`, `opensThread`, `catchUp` in `site/home.mjs`). Clicking the already-chosen "everything" chip or wheeling up at the top leaves it open. The bar counts only rows that will be added (`splitFresh`, `newRowCount`): an event that folds into a row already on the page updates that row in place and never counts, and when "show" would add nothing there is no bar. Tests: `tests/live-pass.test.mjs`.
4. **The loading tile.** While a collected piece's picture and name load, its tile is empty at the right size with no label; then the name. The raw id is shown only for a piece whose read ended with no name (`tileOf`, `site/views-profile.mjs`).
1. **New sites, live.** Every build reads the sites again (`scripts/sites-step.mjs`, run by `vite.config.ts` after the chain read). It writes the read's real time (`readAt`) and the chain's newest block when the read finished (`readBlock`, `eth_blockNumber`) into `site/sites.json` and the "Sites read" line at the top of this file. The build stops when the read is older than the chain snapshot, by time or by block. In the browser the `https://api.imd.fun/sites` call that feeds the update rows also feeds "new sites", the sites list and a site's page (`site/sites-store.mjs`), newest first. A new site's picture is imd's own screenshot (`https://api.imd.fun/artifacts/{previewHash}`), else its favicon, else a letter tile. An app's site is still not listed a second time.
2. **New apps, live** (`site/live-apps.mjs`). After the first rows, one read of `https://api.imd.fun/launches?limit=50`. Launches newer than the build's newest, of the build's kinds, on chain 1 and with status "live" (at most 20, newest first) appear in "new apps", the apps list, their own page (name, contract, source, launch number, date) and as one feed row "new app: {name}". They have no description and no maker. A failed read is skipped and tried again on the next visit. The footer says "apps and sites found since the last build: N".
   - **Activity** (`readLiveActivity`, `activityRows`, `contractEvents`; rows drawn by `liveActItem` in `site/feed.mjs`). For each live-found app, its event format comes from `https://sourcify.dev/server/v2/contract/1/{address}?fields=abi`. Only the address is sent. The answer is kept in IndexedDB (`appcaster-abi` / `abi`, events only). A 404 is kept for a day, and a failed read is not kept. Then the node is asked for the apps' logs from their launch block (at most about a week, in 5,000-block ranges) and for the sender of each transaction (at most 60).
   - **With a format:** "{who} · ornament hung · {app}", built from the event's own name split into lowercase words. The who is the transaction's sender, by ens name or short address. The row has "tx ↗" and "app ↗" (the app's page here; a live launch has no site address). The same event by the same wallet on the same UTC day folds into one row with "×3". No event argument is ever shown, so no amounts, prices or balances.
   - **Without a format (404):** one quiet row per day, "{app} · 4 transactions today". It counts the transactions that logged something on the contract.
   - The rows join the site rows (ids `la:…`), so a fold that grows updates its row in place and never counts in "N new". They show in the feed (on-chain, not under "sites") and on the app's page, above its launch row. An app the build knows is never live-found, so a later build replaces all of this with its normal rows. Tests: `tests/live-activity.test.mjs`.

### Review round of the 17 dec pass (revision)

- **Live-app activity** was missing; it is the "Activity" part above.
- **hidelists.imd.site** was folded into sidenotestest.imd.site, because the explorer lists both under one project. Now a host whose newest row in `GET /sites` is replaced by nothing stays a site of its own. It keeps the versions up to its own publication, and the newer site keeps only the later ones (`foldProjects`, `scripts/site-fold.mjs`). Versions kept from an earlier `site/sites.json` are not added back to a site this run filed elsewhere. hidelists.imd.site now has its 4 versions and sidenotestest.imd.site has its 1. Test: `tests/site-fold.test.mjs`.
- **The site read's block** is now the chain head when the read finished, not the chain snapshot's block, so the block check can fail. The README has the "Sites read" line the build writes.
