# Validation, 14 December 2026

Run on the build whose block is in the README.

| check | result |
| --- | --- |
| `npm run build` | passes; reads the chain first; 2,743 files in dist (limit 4,000) |
| `npm run typecheck` | passes |
| `npm test` | 164 tests, all pass |
| Chromium at 1280 and 390 px, live data | no script errors, no sideways scroll |
| design probe (`taste.mjs`) | 15 of 16 pass (`casing` fails); see below |

Measured in the browser against the live chain:

- first draw shows 5 placeholder rows; the newest day replaced them after 0.6 s; "up to date just now" after 0.9 s
- feed pictures are 420 px wide at 1280 and at most 560 px tall
- scroll to 3,000 px, open an app, go back: the same row at the same offset
- "2 more wallets" opens two lines; no row has both that button and "show each"
- a picture click opens the dialog; Escape closes it
- Swarmvent Calendar reads 124 this week on the strip and on the apps page; hisdudeness.eth reads 27 events on home and on the people page
- at 390 px no link or button is under 32 px on home, apps, people and an app page
- the IMD Christmas Tree V3 app has the site's updates; "christmastree" is gone from the sites list
- Sidenotes, a site that names its contract only in its own `imd-deployment.json`: at 390 and 1280 the page reads `index.html`, `assets/index-BDJL6gUD.js` and `imd-deployment.json` from the site's CID. Its row reads "Sidenotes was updated today", no "a new site was published: Sidenotes" row is left, and the "new sites" box no longer lists it. No script errors and no sideways scroll at either width

Not run in a browser: a gap of several days between the snapshot and the head. The snapshot was 20 minutes old, so the first call covered it. The gap read is covered by `tests/live.test.mjs` only. Offline and failed-node states were not opened in a browser either.

`npm run data` was not run in one go. Its steps were run one after another through `scripts/digest.mjs --only`, because the site reads wait on a rate limit.

## Probe

- `layout` passes in this run.
- `casing` fails on three uppercase box titles, such as "new apps", and on the site name "IMD PICKS", which is that site's own title as written. The titles are the existing look and stay.
- 12 text boxes over pictures were not measured for contrast.

## Better Interface review

All six domains were read against the changed screens. Names below are functions, or selectors in `site/style.css`.

- accessibility: letters in site marks were read as text, fixed in `site/views.mjs` `siteIcon` and `site/feed.mjs` `siteName`; pictures could not be opened by keyboard, fixed in `site/home.mjs` `setupPictures`; every "open ↗" has the app's name as its label, in `site/home.mjs` `appCard`
- layout: the strip was a box inside the page, fixed in `.strip`; pictures ran 55 px past the screen at 390, fixed in `.item .pics`; side boxes had a double gap, fixed in `.side > .box`
- writing: block numbers in the footer became plain words, in `site/home.mjs` `updateStatus`
- typography: four sizes in use per width; names keep their own line in `.card .name.nm`
- colors: measured text meets 4.5:1
- UI: one solid button per card; lists show a count only when there is one

Left as they are: at 390 px the strip's line wraps to two lines, and most links are under the 44 px comfortable size (32 px was asked for). Screen reader software was not used; names and roles were read from the page only.


## Sidenotes pass (2026-12-15)

Commands and results, on this machine:

- `npm run typecheck`: passed (no output).
- `npm test`: 168 tests, 168 pass. New: `tests/notes.test.mjs` (post() calldata equals sidenotes.js 1.1 `encodePost`; a note log decodes; a hide by someone else does nothing, a hide by the author stops the note showing; likes count once per author; the cost line's range and its under-3 fallback; a call unanswered after the wait goes to the second node, a range-limit error does not). Two update-row tests changed to the new title rule.
- `npm run build`: read the chain, then wrote dist/ (2,745 files, under the 4,000 limit).
- Taste probe (`node .imd/reads/skills/design-critic/scripts/taste.mjs`, Playwright 1.66 installed outside the repository): 15 of 16 checks pass (render, layout, targets, contrast, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share). **casing** fails at 1440 on the side boxes' uppercase titles ("most active this week", "new apps", "new sites") and one site name written in capitals: these were there before this pass, and the brief keeps the look, so they stay.
- Browser check (Playwright Chromium against `dist/` served locally, at 390×844 and 1280×900, with no wallet and with a stub `window.ethereum`): the "notes" filter shows 2 note rows ("pegzeus.eth left a note on Sidenotes", actions "reply · like · thread · 2 notes"); 46 rows carry "add a note"/"N notes"; pressing one opens the thread in place with the post box; the byte counter reads "19 / 4,000 bytes" for a 19-byte note; "post note" asked the stub wallet for `eth_accounts` (silent, at load), `eth_requestAccounts`, `eth_chainId` and one `eth_sendTransaction` to `0x6225…5898`, value `0x0`, selector `0xa117a895` (post); a rejection shows "you declined in your wallet; nothing was sent". The Sidenotes app page shows tabs "activity" / "notes · 2", its activity lists the note rows, its facts read "5 events"; the notes tab starts with the post box, then "everything · 2" / "just the app · 2", then 2 notes. No horizontal overflow and no page errors at either width. The 390 screenshot shows the app strip and the feed on the first screen. A real post with a funded wallet was not made.

Better Interface review of the new parts (accessibility, layout, writing, typography, colors, UI):

- Accessibility: every control is a `<button>` or labelled `<textarea>` (`<label for>`), toggles carry `aria-expanded`/`aria-pressed`, results are in `role="status"` lines, focus rings are 2px `--focus`; targets are at least 32px tall (probe "targets" passed).
- Layout: the thread opens in place under its row; replies indent; at 390 nothing overflows (measured 0px).
- Writing: lowercase plain words as the rest of the site ("add a note", "post note", "posted · view transaction"); errors say what happened and that nothing was sent.
- Typography: the existing mono/sans pair and sizes only (probe type-sizes and type-faces passed).
- Colors: existing tokens; the error red #a3261b is the one sidenotes.js uses (probe contrast passed).
- UI: no connect button, the wallet is asked only on post/reply/like/hide; hide appears only on the visitor's own notes.
- Finding fixed: the cost line was read before the notes had loaded and stayed on "posting costs gas" (`site/notes.mjs` readCost); it now waits for the first read.
- Limits: screen-reader output was not listened to; contrast of the new grey on #fafafa was checked by the probe only.

## Sidenotes revision (2026-12-15)

Run on the final build. The browser checks used Playwright Chromium on `dist/` served locally at 390×844 and 1280×844. Node answers, the `Note` logs and `window.ethereum` were stubs; the events were the shipped ones. No real note was posted and no real wallet was used.

- `npm run typecheck`: passes. `npm test`: 175 tests, all pass; seven are new, in `tests/notes-threads.test.mjs`. `npm run build`: passes, 2,746 files in dist.
- Interaction script: 40 of 40 checks pass (20 at each width).
  - A note on transaction `0x69ba…d1d7` is counted in the app and shown in token 103's thread. Its label is "on a transaction: hisdudeness.eth opened door 14 of Swarmvent Calendar and took its picture". A transaction that is only in the history pages (door 3) gets its sentence too.
  - From that label, "post note" and "reply" sent one `post` call each, with the target `…/103`.
  - "the swarm painted door 13 of Swarmvent Calendar" opens the thread of `imd:job:8342fefe-…` and posts to it.
  - A note on `https://sidenotes.imd.site` shows in the Sidenotes app's notes as "on the site: sidenotes.imd.site".
  - A note that arrived while typing left the text box focused, the caret at 2 and the box where it was.
  - With the wallet request held open, editing the draft and submitting again sent no second request. After the receipt the note showed at once and the edited draft was still in the box.
  - With no wallet, two tries in a row both ended with the no-wallet message.
  - No page errors and no sideways scroll.
- Probe (`taste.mjs`): 15 of 16 checks pass. `casing` fails on the same four boxes as before, at 1440: the uppercase titles "most active this week", "new apps" and "new sites", and the site name "IMD PICKS". The brief keeps the look, so they stay. 10 text boxes over pictures were not measured for contrast.
- `site/deliveries.json`: all 264 swarm deliveries in the snapshot have their job.

Better Interface review of the changed parts:

- accessibility: focus was lost from the text box on a redraw, fixed in `site/home.mjs` `restoreFocus`; a retried error now reaches the `role="status"` line, fixed in `site/notes.mjs` `act`
- writing: "Swarmvent Calendar #103 of Swarmvent Calendar" named the app twice, fixed in `thingWords` and `noteRow`; a box opened on a transaction now names what the note goes to
- UI: an action still with the wallet could be sent twice, fixed with `BUSY` in `postBox` and `actButton`; buttons that are off look off (`.q-btn:disabled`)
- layout, typography, colors: no new sizes, colors or spacing

Not checked: a real post with a funded wallet, and a screen reader. The read of a job for a delivery newer than the build has a unit test with stubbed answers, and the same function read the 264 built ones; it was not seen in a browser, because no delivery was newer than the build.

## Notes fix pass, revision (2026-12-15)

Run on the final build (its block is in the README). `npm run typecheck`: passes. `npm test`: 194 tests, all pass. `npm run build`: passes, 2,747 files in dist (limit 4,000).

Seven reported findings were reproduced on the previous export or source first, then checked on this one. Playwright Chromium opened `dist/` at 390×844 and 1280×900. The node's answers, the `Note` logs and the wallet were stubs. No real note was posted.

| finding | previous | now |
| --- | --- | --- |
| a note with 2 replies and no other note on the thing | no link to the thing's thread | "all 3 notes on Sidenotes" beside "replies · 2"; opens 3 notes and "add a note on Sidenotes" |
| a range refused as "-32602 invalid argument 0", one half held | no rows until both answered | the other half's rows are drawn, whichever half is slow (unit tests, and in the page) |
| the Christmas Tree update row, a note on its site | "add a note" on the swarm job | "1 note", the site's note, "add a note on the site: christmastree.imd.site"; a swarm work row still opens its job |
| hide a reply in the replies panel | reply and receipt both gone | "you hid this note", "posted · view transaction"; the count goes to "reply" |
| empty feed; failed note read | no filter buttons; "no notes yet" | "notes" is offered; "notes could not be read just now"; "reading notes…" while held |
| count changes 1.7 s after the key press (tab, switch) | focus on the page body | focus stays on the same tab or switch |
| site names against the export before this pass | 7 of 763 changed | 0 changed; the Sidenotes screenshot is kept (320 px wide) |

- 42 of 42 finding checks and 36 of 36 page checks pass. The page checks open home, apps, sites, people, builders, the Sidenotes app, a site and a profile, at both widths, with and without a wallet: no script error, no sideways scroll, and the wallet is asked only `eth_accounts` on load.
- Probe (`taste.mjs`): 15 of 16 checks pass. `casing` fails at 1440 as before, on the titles "most active this week", "new apps", "new sites" and the site name "IMD PICKS"; the brief keeps the look. 10 text boxes over pictures were not measured for contrast.

Better Interface review of the changed parts:

- accessibility: focus was lost when a label's count changed, fixed in `site/home.mjs` `captureFocus` / `restoreFocus`; the timed focus loop in `site/feed.mjs` is gone
- layout: on a note row the two thread links pushed "like" into the middle of the line, fixed in `site/style.css` `.note-acts .notes-btn` and the order in `site/notes.mjs` `noteRow`
- writing: a failed read said "no notes yet", fixed in `site/notes.mjs` `emptyWords`
- UI: the replies panel keeps the receipt of a hide, `site/notes.mjs` `repliesInPlace`
- typography, colors: no new size or color

Not checked: a real post with a funded wallet, a screen reader, and the hosted page.

## Review round, revision (2026-12-15)

Run on the final build (block in the README). `npm run typecheck`: passes. `npm test`: 206 tests, all pass (new: `tests/review-round.test.mjs`). `npm run build`: passes, 2,747 files in dist (limit 4,000).

Browser checks: Playwright 1.66 Chromium, installed outside the repository, on `dist/` served locally at 1280×860 and 390×860. The node's answers and the wallet were stubs, and no real note was posted. Each finding was reproduced on the previous export first, then checked on this one. 28 of 28 checks pass:

| finding | now (both widths) |
| --- | --- |
| inner note's bubble in "all 3 notes" | thread `<ol>` and all its `<li>` are kept; the inner note's y is unchanged; scrollY unchanged (727 / 399); reply box opens and closes in place |
| `data/notes.json` delayed 2.5 s | 4 note rows on the first draw (rows at 136–174 ms), still 4 after 3 s; `notes.json` is not requested on `#/` |
| live reply plus 2 notes after the cut, replies panel open | "3 new · show"; bubble count, "all 3 notes on Sidenotes" and panel unchanged; "show" takes the list from 4 to 7 rows |
| new launch with no logs, cut +1 | "1 new · show"; pressing it moves the cut to the launch block and the launch row shows |
| child "not sent" plus its open reply box, parent panel closed and reopened | no status text, no child reply box |
| note bar at 390, with and without a wallet | 32 px tall; every child has the same top |
| update row with a thumbnail | bubble x = sentence x (263 / 103); the right button ends at the card's content edge |
| Flash Loan Arbitrage launch picture | `data-full` is the catalogue's original (api.imd.fun artifact), not the cached webp |
| Hide in the replies panel, wallet refuses after 650 ms | "confirm in your wallet", then "not posted: simulated wallet refusal"; gone after the panel closes and reopens |
| Escape on the bubble, a draft only in the closed "all notes" box | the empty reply box closes (`aria-expanded=false`) |

- Probe (`taste.mjs`): 15 of 16 checks pass. `casing` fails at 1440 as before, on the side box titles and the site name "IMD PICKS"; this pass does not change them. The 390 screenshot shows the header, the app strip with "open ↗", the filters and the first rows on the first screen.

Better Interface review of the changed parts:

- layout: the thread link on mobile wrapped to a second line. Fixed in `site/style.css` (`.all-notes-wrap`). The update row's bar started under the thumbnail. Fixed in `site/style.css` (`.has-line-thumb`).
- accessibility: the inner reply toggle no longer replaces the focused bubble. Escape returns focus to the bubble (`noteItem`, `site/notes.mjs`). Escape checks only the open panel's box (`escClose`).
- writing: the replies panel's Hide now shows its progress and errors (`repliesInPlace`).
- UI: newer notes no longer change rows already on screen (`setCut`).
- typography, colors: no new sizes or colors.

Not checked: a real post with a funded wallet, WebKit, a screen reader, and the hosted page.

## Review round 2, revision (2026-12-15)

Run on the final build (block in the README). `npm run typecheck`: passes. `npm test`: 206 tests, all pass. `tests/review-round.test.mjs` now checks id-based acceptance, including a late reply from a lower block. `npm run build`: passes, 2,747 files in dist (limit 4,000).

Browser checks used Playwright 1.66 with Chromium headless shell. Playwright, Chromium, its system libraries and a fallback font were installed under `$TMPDIR`, outside the repository. `dist/` was served through request interception, with stubbed RPC answers and wallets; no real note was posted. The scripts were in `test/scratch/` (`f1.mjs`, `f234.mjs`, `f567.mjs`). Every finding was run on the previous commit's export and on this one, at 1280×900 and 390×844, with and without a stub wallet:

| finding | previous export | this export |
| --- | --- | --- |
| close the last app row's thread at the page bottom (`#/app/0x512c…fa54`) | scrollY 781→495, bubble y 463.75→749.75 (1280) | scrollY 781→781, y 463.75→463.75 (1280); 1355→1355, y 3.69→3.69 (390); `#keep-room` back to 0 px after scrolling up |
| `data/notes.json` held, app page first, then the feed | 0 notes on the first draw; 4 inserted on release; `ol.items` replaced | 4 notes on the first draw; still 4 after release; same `ol.items`; no new-items line |
| "1 new · show" pressed while a lower block is held, then released | 6 rows and 1 reply in the open panel, no new-items line | 5 rows, 0 replies, "1 new · show" |
| notes filter emptied by hides, 3 notes queued | no `.new-btn` | "3 new · show" above "no notes yet"; pressing it shows 3 rows |
| one reply in two open panels, heart in each (no wallet, refusing wallet) | first panel's message cleared | both keep their own message; closing panel 2 keeps panel 1's; reopening panel 1 clears it |
| 6-level own reply chain, author wallet, 390 | fourth-level bar 68 px, `app ↗` 36 px lower (the third level fit by 3 px here) | all six bars 32 px on one line, no overflow; levels past the second keep a 307 px bar |
| Escape on an empty bubble with a draft in another panel | stays open | `aria-expanded=false`, 0 forms in the row, the other draft intact |

- Probe (`taste.mjs`): 15 of 16 checks pass. `casing` fails at 1440 as before, on the side box titles and the site name "IMD PICKS". The brief changes only listed points, so they stay. The 390 screenshot shows the header, the app strip with "open ↗", the filters, "1 new · show" and the first rows on the first screen.
- Not done: WebKit and real-device checks, a real wallet, and posting on mainnet.

Better Interface review of the changed parts:

- layout: the note bar could wrap at deep reply levels. It now stays on one line from 360 px up, and replies stop indenting after the second level at phone widths (`site/style.css:970`, `site/style.css:975`). The page end no longer pulls a closing row down (`site/notes.mjs:755`).
- accessibility: Escape on a bubble reads only its own panel's box (`site/notes.mjs:719`). Focus still returns to the same control with `preventScroll`.
- writing: each panel's "not sent" line stays in the panel that caused it (`site/notes.mjs:404`). An empty notes filter now offers its queued notes (`site/home.mjs:835`).
- typography, colors, UI: no changes in this pass. No tokens, sizes or colours were added.

## Polish pass (2026-12-15)

Run on the final build (block 26637638). All of these ran on this machine:

- `npm run build`: passes. It read the chain to block 26637638 and wrote dist/ with 2,749 files (limit 4,000).
- `npm run typecheck`: passes.
- `npm test`: 208 tests, all pass. Two are new, in `tests/polish-two.test.mjs`: "show" accepts by id, so a later batch from a lower block still waits; icons are recognised by their bytes, and an html page is not an icon.
- Browser checks: Playwright Chromium 143 on `dist/`, at 1280×900 and 390×844, without a wallet and with a stub `window.ethereum`. The script is in test/scratch and is not submitted. The chain and IPFS were live.
  - Header line: 1 px solid rgb(42,42,42). The strip's label row is 12 px under it and 12 px above the cards.
  - Filters: "everything|onchain|sites & swarm|with pictures|notes" on one line. Nothing to scroll at 1280; at 390 the line scrolls sideways.
  - Feed rows (194: update, upkeep, swarm, site, note, merged, wish, launch and door rows): the bubble, the sentence and the right button were 0 px from the card's content edges on every row. App pages (IMD Daily, IMD Daily Vault, 50 rows each) gave the same result, with no visible "app ↗".
  - Update row: the time ("22m ago") is under the sentence, the thumbnail is 64×64 to the right of it, and the bar is below. Upkeep row: "OG · 1 upkeep transaction today" / "today", white, 16 px padding (12 px at 390).
  - Sentence line height: 30.4 px at 1280 (1.9) and 25.6 px at 390 (1.6). Side boxes: 1 px rgb(11,11,11).
  - Pictures: 86 fade-in images, transition "opacity 0.15s". The two figures with no aspect-ratio are site screenshots whose `<img>` carries width and height, so their box is sized before they load.
  - Focus: chip, 2 px solid black, offset 2 px.
  - Sidenotes: its own favicon.svg shows on the feed and on its page.
  - Closing a reply box with the page scrolled to its end: the bubble moved 0 px at both widths, with and without the wallet.
  - No page errors and no sideways overflow. The console shows 3 to 4 failed resource loads (404/403) from remote picture or icon addresses.
- Design probe (`taste.mjs`): 15 of 16 pass. **casing** fails at 1440 on the uppercase side-box titles and the site name "IMD PICKS", as before; the brief keeps that look. The 390 screenshot shows the app strip, the filters and the first rows on the first screen.

Better Interface review of this pass:
- Accessibility: one visible focus style; it is white on the black bands (`site/style.css`, end). The update thumbnail stays out of the tab order and hidden from screen readers, and the sentence's name link is the way in. Every reply box's label points at its own text area (`site/notes.mjs` postBox).
- Layout: one row skeleton. The edges were measured, as above. A picture's box is sized before it loads.
- Writing: "sites & swarm" is short enough to fit on one line. The upkeep time line says "today".
- Typography: no new sizes. The line height is 1.6 at phone widths.
- Colors: the existing tokens. The header line is #2A2A2A, the strip's card line. The probe's contrast check passes.
- UI: no new controls. "app ↗" is gone from app pages, where "open site" already does the job.
- Not done: no screen reader was used. The two-panel draft case and live late batches were not opened in a browser.

## Review round 4, revision (2026-12-15)

Run on the final build (block 26638277).

- `npm run build`: passes, 2,744 files in dist (limit 4,000). `npm run typecheck`: passes. `npm test`: 218 tests, all pass; six are new, in `tests/review-four.test.mjs`. The test that expected the last gateway to time out into the text card now expects it to keep its frame.
- Browser: Playwright with Chromium headless shell 1243, `dist/` served on this machine, at 1280×900 and 390×844. The scripts were in `test/scratch/` and are not delivered. "Previous" is the export the review reported on.

| finding | previous export | this export |
| --- | --- | --- |
| IMD Daily #54 picture held for 11 s, then sent (1280) | 799.6 px, at 8.3 s a 110 px text card without an image, 101.6 px after the answer | 799.6 px at 0.1, 5.3, 8.3 and 10.5 s; at 12.5 s the picture is in it, 799.6 px |
| the same at 390 | 480.3 px, then 194, then 124.8 | 480.3 px throughout, then the picture |
| the same file answering 404 | a 110 px / 194 px card | the mint's text in a 799.6 px / 480.3 px frame |
| "3 more wallets" opened (1280 / 390) | list starts 8 px below the bar | list ends 12 px above the bar; the pressed words do not move |
| first rows, cold `#/app/0xa6c8…8376`, no slowdown (1280 / 390) | 275 to 341 ms / 251 to 330 ms | 121 to 149 ms / 110 to 128 ms |
| the same, CPU slowed 4× | 890 to 1,413 ms / 895 to 1,946 ms | 562 to 649 ms / 507 to 742 ms |

The reviewer's machine measured 923 to 2,066 ms, which is about what the previous export gives here at 4×, so that row is the one to compare. Every run used a new browser context. Cold first rows on the feed itself are unchanged (783 to 1,042 ms at 4×, before 753 to 1,154).

- Twelve addresses opened cold (feed, a filter, apps, people, builders, a profile, a site, two small apps, a helper contract, an unknown address, a transaction link) settled to the same text in the previous export and a build of the new code on the same data, at both widths. The app page keeps its first row's element through the second draw.
- With the live chain, with and without a stub wallet: 50 feed rows, every bubble and right button within 0.6 px of the card's content edges; opening and closing the first thread moved its bubble 0 px; "3 new · show" is 32 px tall; no page errors, no sideways overflow. Only `eth_accounts` was asked of the wallet before an action.
- Probe (`taste.mjs`): 15 of 16. `casing` fails at 1440 on the side box titles and the site name "IMD PICKS", as before. The 390 screenshot shows the header, the app strip with "open ↗", the filters and the first rows.

Better Interface review of the changed parts:

- layout: a picture's frame no longer changes height when its source is slow or fails (`site/mint-picture.mjs`, `site/style.css` `.pic.failed`). Opened lists are above the bar.
- UI: one state for "still loading" (grey frame) and one for "failed" (text in the frame).
- accessibility: the failed frame holds real text, and a long text keeps its "more" button. No focus changes.
- writing, typography, colors: no new words, sizes or colours. The failed frame uses the text card's own.

Not checked: the original reviewer's machine, WebKit, a real phone, a screen reader, a real post with a funded wallet, and the hosted page. The "Hosted" row and appcaster.imd.site come from the publisher.


## Hide lists pass (16 dec)

Commands run on this machine, all after the last source change:

- `npm ci`: ok.
- `npm test`: 224 tests, 224 pass, 0 fail. This includes `tests/hide-lists.test.mjs`, which uses a fixture with one hidden top-level note, one hidden reply, a reply under the hidden note, a like on it and one visible note. It covers feed rows and the "notes" filter, the thread, replies, the notes tab ("everything · 1", "just the app · 1"), profile rows and counts, people counts, the "2 notes hidden: spam" / "1 note hidden: spam" lines, and that no element names a hidden note. It also checks that a newly hidden note stays while it is on screen. The pinned-hash test confirms that the pinned file passes and that a one-bit change, a download with other bytes or a changed kept copy stops the step. The fixture runs the real pinned `hidelists.js` (`check()` and `line()`) with a fixture list file.
- `npm run typecheck` (`tsc --noEmit`): no errors.
- `npm run build`: ok. Chain read to block 26638947 (2026-12-15 23:18 UTC). `hidelists: pinned script ok (2fadb02b0474…); lists general, trial; 1 hidden note`. 2745 files in dist (limit 4000). `sha256sum dist/hidelists.js` matches the pin. Vite notes that the classic `<script src="./hidelists.js">` is not bundled, which is intended: the file is copied byte for byte.
- Browser checks on the export (served by `python3 -m http.server`; Playwright with Chromium headless shell 1255, system libraries unpacked into the scratch directory). Run at 1280×900 and 390×844, each with no wallet and with a stub `window.ethereum`:
  - first rows in 679–798 ms. `window.hidelists` loaded from the page's own file. The trial list's note is not in the page. The footer reads "… wallet only for posting notes notes filtered by hide lists: general, trial ↗", the link goes to `https://hidelists.imd.site/` with `target=_blank rel="noopener noreferrer"`, and the lists were read, so there is no "could not be read". No horizontal overflow. No hide-list line in the feed.
  - "notes" filter: 3 note rows, the hidden one absent.
  - Sidenotes app page: the tab reads "notes · 2". The notes tab shows "everything · 2" / "just the app · 2", 2 notes, and the line "1 note hidden: spam" under both views.
  - Post box: with no wallet, "not posted: posting needs a browser wallet in this browser…" and nothing asked. With the stub, `eth_accounts` (silent) then `eth_requestAccounts` only when "post note" was pressed, and the stub's decline shows "you declined in your wallet; nothing was sent".
  - Focus room: the app tabs' scroll area is 44 px with the tab 4 px in on top and left, on one line. The "all N notes" scroll area is 40 px with 4 px around the button, and the bar stays 32 px.
  - Hosts requested: the page itself, rpc.mevblocker.io, ethereum-rpc.publicnode.com, imd-ipfs.xyz, the-imd-daily.duckdns.org (existing), and api.imd.fun and raw.githubusercontent.com (the hide lists).
  - Console: 3 "Failed to load resource: 404" on every run. Their URLs were not traced in this pass. `hidelists.js` itself answered 200.
- Design probe `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` (with the same Playwright): 15 of 16 checks pass (render, layout, targets, contrast, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion, share). **casing** fails at 1440 px on the existing desktop side boxes ("most active this week", "new apps", "new sites" set in uppercase by CSS) and on a site's own name "IMD PICKS". These boxes are not on the 390 first screen. They are left as they are because this pass changes nothing beyond the hide lists and the two findings. The 390 screenshot shows the header, the apps strip with "open" buttons, the filters and the first feed row on the first screen.

### Better Interface review of this pass

Coverage: the six domains, without-a-browser checks on the changed source, plus the rendered checks above. Contrast and screenshots were limited to what the probe measured.

- Accessibility: the footer link is an arrow with an `aria-label` ("about hide lists at hidelists.imd.site (opens in a new tab)") and a 24×24 px target (`site/style.css`, `.foot .hl-link`). `#hl-state` is `role="status"`, so "hide lists could not be read" is announced. The focus outlines of the "all N notes" button and the app page tabs were clipped and now have 4 px room (`site/style.css` `.bar .all-notes-wrap`, `.tabs.view-tabs`).
- Layout: no row is added for a hidden note and no row moves when an answer changes (`settleLater`, `site/notes.mjs`). Picture boxes keep their square (`site/mint-picture.mjs` `hideIfSlow`).
- Writing: the line uses the script's own words. The footer follows the brief's wording.
- Typography and colors: the new line uses the existing `.note-meta` style and the footer's existing type. No new sizes or colors.
- UI: no reveal control, as the brief requires.

Remaining limitations: the 404s above, the pre-existing uppercase side-box titles, and no check against a real wallet extension (a stub stood in).

## Hide lists review round (16 dec)

Five high findings and three advisory ones, each reproduced by reading the code and then checked in a browser after the fix. Commands run on this machine after the last source change:

- `npm ci`: ok. `npm run typecheck` (`tsc --noEmit`): no errors.
- `npm test`: 230 tests, 230 pass, 0 fail. New: `tests/hide-lists-review.test.mjs` (6 tests). They cover the footer warning when the build's read failed and the visit's read also fails; a 52-note chain whose root is hidden, which leaves no row, no profile row and no count, plus a looping chain that ends; a notes tab opened or switched after the background read, which uses the newest answers for its notes, "everything · N", "notes · N" and its line while the feed row stays; an answer that comes later, which waits for the panel's next explicit draw; a refresh by a fresh copy of the script after ten minutes; the missing-script fallback, where the build-hidden note shows and the footer warns; and a mismatched download, whose hash and size are written into the README before the build stops.
- `npm run build`: ok. Chain read to block 26639138 (2026-12-15 23:57 UTC). `hidelists: pinned script ok`; lists general and trial; 1 hidden note (`0x7a6427f3…0ff9`, spam). 2745 files in dist. `sha256sum dist/hidelists.js` = `2fadb02b…8329531`.
- Browser checks (`test/scratch/pw.mjs`, Playwright with Chromium headless shell installed in a temp directory; the export served from `dist/` through request routing) at 390×844 and 1280×844, with no wallet:
  - Feed, "notes" filter, with the script's answers delayed 2.2 s and "writing from appcaster" newly hidden: the three note rows stay in place before and after. "all 2 notes on Sidenotes" on "hi", opened after the answer, shows no "writing from appcaster", the line "2 notes hidden: spam", and its label becomes "all 1 note on Sidenotes".
  - Sidenotes app, notes tab opened before the answer: "notes · 2" with the note kept while it is read. After "just the app": "notes · 1", the note gone, "2 notes hidden: spam".
  - `./hidelists.js` blocked: the trial note shows in the feed's notes filter and in the notes tab, the tab reads "notes · 3", there is no hide line, and the footer reads "· hide lists could not be read".
  - `hidden.read` false in `data/home.json` and `data/notes.json` and api.imd.fun answering 503: the footer reads "· hide lists could not be read" from the first draw and after the read. The trial note shows.
  - "all N notes" focus room: at 1280 the box is 192 px for 192 px of content, with 4 px to the right of the button, and the bar is 32 px. At 390 the box is 155 px and the label scrolls. The bar is 32 px.
  - No page errors in any run.
- Design probe (`taste.mjs --out test/scratch/taste`): 15 of 16 pass. `casing` fails on the same pre-existing uppercase side-box titles and the site name "IMD PICKS" as before, at 1440. The first screen at 390 is unchanged by this round.

Not checked in a browser: the ten-minute refresh (the unit test drives it with a stand-in script; the browser runs used the real script with delays), and the metadata-failure frame (code path only: `mintMedia` calls `onFail` on an HTTP error or a thrown read, and the loader passes `{failed: true}` to `failMint`, which keeps the reserved frame).

### Better Interface review of this round

Coverage: the six domains on the changed source (`site/notes.mjs`, `site/style.css`, `site/mint-picture.mjs`, `site/home.mjs`, `site/live.mjs`), plus the rendered checks above.

- Accessibility: `site/style.css` (360 px block after `.note .bar`): the "all N notes" focus outline now has its right-hand 4 px at 1280. The footer status (`#hl-state`, `role="status"`) is filled whenever the state differs from what it shows.
- Layout: rows on screen never move when an answer arrives. Only a panel the visitor opens or switches is drawn with new answers (`site/notes.mjs` `local()`, `markFresh()`). A picture whose metadata fails keeps its frame (`site/mint-picture.mjs` `failMint`).
- Writing, typography, colors: no new words beyond the brief's and the script's own line. No new sizes or colors.
- UI: still no way to reveal a hidden note.

Remaining limitations: the uppercase side-box titles (pre-existing), and no real wallet extension (none needed for these findings).

## Hide lists review round 2 (16 dec)

Three high findings and two advisory ones. Each was reproduced first as a failing test on the previous source (`tests/hide-lists-revision.test.mjs`, 4 tests, and one new test in `tests/live.test.mjs`). All five failed on the previous `site/notes.mjs` and `site/live.mjs` and pass on this source. Commands run on this machine after the last source change:

- `npm ci`: ok. `npm run typecheck` (`tsc --noEmit`): no errors.
- `npm test`: 235 tests, 235 pass, 0 fail.
- `npm run build`: ok. Chain read to block 26639265 (2026-12-16 00:22 UTC, 0 new events). `hidelists: pinned script ok (2fadb02b0474…)`; lists general and trial; 1 hidden note. 2745 files in dist.
- Browser checks (`test/scratch/browser.mjs`, Playwright with Chromium headless shell installed in a temp directory; `dist/` served through request routing; real list reads) at 390×844 and 1280×844, no wallet:
  - Feed: the footer is empty after the read; no horizontal overflow. "notes" filter: 3 note rows, the trial note not drawn, no hide line in the feed. notes → onchain → notes: still 3 rows.
  - Sidenotes → notes tab: "notes · 2", "1 note hidden: spam", the trial note not drawn; no overflow.
  - Finding fb5916fe, run as the reviewer did: the browser clock is installed, the first `./hidelists.js` and the lists are read, the clock moves 11 minutes, and only the second `./hidelists.js` request is blocked. After navigating to Sidenotes → notes: 2 script requests, the footer reads "· hide lists could not be read", the tab reads "notes · 3", the trial note is drawn, and there is no hide line. Before the fix the same steps left "notes · 2", the line and an empty footer.
  - Console: three 404s, all from outside IPFS gateway lookups (`imd-ipfs.xyz/…/home.json`, `owners.json`, a manifest) that fall back as before. No page errors.
- Design probe (`taste.mjs --out test/scratch/taste`): 15 of 16 pass. `casing` fails on the same pre-existing uppercase side-box titles. The first screen is unchanged.

Not run in a browser: the filter-change case with the lists delayed 2.2 s and a modified trial report, and the minute-nine new note. Both need a re-signed list report (manifest sha-256), so they are covered by the unit tests, which drive the same code paths with a stand-in checker. The malformed-metadata frame is also covered by a unit test only (`mintMedia` → `onFail` → `failMint`).

### Better Interface review of this round

Coverage: the six domains on the changed source (`site/notes.mjs`, `site/live.mjs`).

- Layout: a feed filter change is an explicit redraw, so settled answers apply then. Rows already on screen still stay while answers arrive (`site/notes.mjs` `NOTES.leave`). A malformed JSON metadata response keeps the picture's reserved square (`site/live.mjs` `mintMedia`).
- Writing: the line under an open reply thread is the script's own `hidelists.line()` text. There are no new words.
- Accessibility, typography, colors and UI: no new elements besides the existing `.hl-line` paragraph, and no new sizes or colors.

Remaining limitations: the same as the last round.

## Note box review round (16 dec)

Browser: Playwright (Chromium headless shell 1194) installed under `$TMPDIR`, outside the repository, with its missing system libraries unpacked there too. `dist/` was served through request routing. The node answers (Note logs, receipts) and `window.ethereum` were stubs, and no real note was posted. The script is `test/scratch/rev.mjs` and is not delivered. Widths: 1280×900 and 390×900. Before the fixes, the first build reproduced the findings (0 site results on a fresh feed, the Christmas Tree update writing to the site URL, the door 15 job label "job bcd31b04"). The final export gives:

- Fresh feed, "about…" → "appcaster.imd.site": 1 site after 1 read of `data/sites.json` (pass at both widths). "Forecast Bounty": the app and the site `forecast-bounty-make-your-number.sites.imd.fun` (pass).
- Escape twice from the chooser: the first closes the list (focus on "about…"), the second closes the empty box (focus on "write a note") (pass).
- Composer border: 1px solid on all four sides at 1280 and 390 (pass).
- A long pick, "Visual Identity Edition 2", at 390: `scrollWidth` 390, and the textarea, × and "post" end at 365, inside the box's 378. The chooser and "posting on…" share a line, with the counter and "post" on the next. Confirmed on the 390 screenshot.
- While the wallet holds the request: "about…" is disabled and the button reads "waiting for wallet" (pass).
- Starting from `#/?filter=onchain`, a profile post's hash switches the feed to notes and puts the row `note:sent-0xeee…` at the top, "0x4444…4444 posted", "sent · view transaction". The target is `eip155:1:0x4444…4444`. With the receipt, the row becomes `note:0xfff…`, "posted · view transaction". On `#/profile/0x4444…` the "posts" section reads "0x4444…4444 posted" (pass).
- Receipt status 0x0: "not posted: the transaction failed; nothing was posted · view transaction". The 22-character draft is back in the box and the sent row is gone (pass).
- Note logs from 0x5555… aimed at 0x4444…, one bare and one `eip155:1:`: neither is on the feed's notes nor on 0x5555's profile. A bare self-target shows as 0x5555's post (pass).
- "sites & swarm" → "IMD Christmas Tree V3 was updated": the request's target is `eip155:1:0xfe324945bf6dd21f293cfadeabf2515a76874055`, under the label "add a note on IMD Christmas Tree V3" (pass).
- The door 15 row → "the swarm job that made it": "add a note on this swarm job: Swarmvent Calendar, door 15 of 24" (pass).
- No script errors in any run. Total: 35 of 35 pass.

Unit tests (`tests/revision-five.test.mjs`, plus the updated swarm-row test in `tests/notes-fixes.test.mjs`) cover bare and prefixed wallet targets, the deferred hide on one's own post, search by target, the token/app/site order and the job title heading. `npm test`: 245 pass. `npm run typecheck`: clean.

Design probe (`taste.mjs --out test/scratch/taste`, same Playwright): 15 of 16 pass. **casing** fails at 1440 on the existing side box titles and "IMD PICKS", as in earlier rounds.

Better Interface review of the changed parts:
- Accessibility: Escape is handled on the whole form, so the keyboard can close the box from any control. The disabled chooser and × use the native `disabled` state. The sent row's reply and like buttons are disabled, not hidden, so the bar does not move.
- Layout: `.compose-box` uses a single `minmax(0, 1fr)` track and its children have `min-width: 0` (`site/style.css`), so a long destination wraps instead of widening the page. The mobile rule no longer removes the side borders.
- Writing: the new words are "sent · view transaction" and "reading the sites list…", in the existing lowercase, plain-word style.
- Typography and colors: no new sizes or colors. Disabled controls use opacity .5, which WCAG does not require to meet contrast.
- UI: one chooser control, as before. The destination cannot change while the wallet is asked.

Not performed: the hide-list refresh after ten minutes, in a browser, for the Escape → Activity and own-post findings. These are covered by unit tests and by code reading.

## Fix pass (16 dec): Better Interface review

Coverage: the six domains were checked against the changed code (site/notes.mjs `aboutControl`, the compose box and the row chooser; site/feed.mjs `placePictures`; the site/home.mjs first-draw window; site/style.css `.about-q` and `.about-top .about-btn`), in Chromium at 1280 and 390 px.

- Accessibility: after a keyboard or pointer pick in a row chooser, focus goes to the new text box instead of a detached option (site/notes.mjs, `onPick` in `rowBarNow`); fixed. Options stay real buttons with `aria-pressed`, and the list's keyboard handling is unchanged.
- Layout: a long pick name could have widened the top button. It is capped at 26ch with an ellipsis (site/style.css `.about-top .about-btn`). Checked: the button stays inside the page at 390 and 1280. The row under the pointer keeps its place when rows merge in the first 3 s.
- Writing: "about: {name} ▾" uses the same words as the row chooser, and no other wording changed.
- Typography: the search field is 16 px (`--fs-m`) under 720 px, so iOS does not zoom, and 14 px (`--fs-s`) above. No new sizes; the probe reports 6.
- Colors: unchanged; the probe's contrast check passes.
- UI: one large picture per picture, on a row that draws it; modes are stable across redraws.

Remaining: the probe's casing failure on the pre-existing uppercase side-box headings, left as is because this brief allows no layout changes. WebKit and wallet runs were not performed (see README).

## Review round of the fix pass (17 dec): Better Interface review

Coverage: all six domains, checked against the changed code. That is site/notes.mjs `aboutControl` (`fill`, the press guard), site/home.mjs `start` (the redraw hold, the settling keys, the hover reset) and site/feed.mjs `placePictures`. Checked in Chromium at 1280 and 390 px. Commands and results are in the README under "Review round of the fix pass (17 dec)".

- Accessibility: focus-only Tab no longer changes what the feed shows (site/home.mjs keydown rule); fixed. A focused option that is still answered keeps focus across a refill, because the button is the same element (site/notes.mjs `fill`).
- Layout: a merge no longer scrolls for a row the pointer has left (site/home.mjs `pointerout`/`pointerleave` and the `:hover` check); fixed. Picture sizes no longer change between filtered views (site/feed.mjs `placePictures`); fixed.
- Writing: no wording changed.
- Typography: no sizes changed; the probe reports 6 sizes.
- Colors: unchanged; the probe's contrast check passes.
- UI: a tap on an About option is kept when results change during the press (site/notes.mjs `fill`, site/home.mjs `draw` hold); fixed.

Remaining: the probe's `casing` result (pre-existing headings), WebKit not run, and no real iPhone.

## Profiles review round (17 dec): Better Interface review

Coverage: all six domains, checked against site/views-profile.mjs, site/collected.mjs, the notes state in site/notes.mjs (`NOTES.resolved`, `failed`, `retry`) and the collected styles in site/style.css. It was rendered in Chromium headless shell at 1280 and 390 px, and the probe also ran at 320 and 1440. The commands and results are in the README under "Profiles: collected, activity strip, start box".

- Accessibility: a tile's thread opened below the whole grid. It is now an `li` right after the tile's row, and the tile's `aria-controls` names it (site/views-profile.mjs `collectedCard`). Fixed. A failed picture left an unnamed empty frame. It now falls back to the named plain tile (site/views-profile.mjs `tileOf`). Fixed.
- Layout: card and tile names were cut with an ellipsis (site/style.css `.col-head .name > span`, `.tile-name`) and pieceName truncated long names (site/collected.mjs). They now wrap whole. Fixed. A 390 check shows "Swarmvent Calendar" on two lines with no overflow.
- Writing: an empty profile no longer says "nothing yet" before its notes are known ("reading notes…", or "notes could not be read" with "try again"). Fixed.
- Typography: no new sizes; the probe reports 6 sizes.
- Colors: unchanged. The strip keeps two states, ink and `#E4E4E1`, and the probe's contrast check passes.
- UI: all four tabs are always shown (site/views-profile.mjs `toggle`). Fixed.

Probe: 15 of 16 checks pass. `casing` fails on the pre-existing uppercase side-box headings, which are left as they are because the brief keeps the other boxes. WebKit and a real phone were not run.

## Fix pass after the profile pass (17 dec): Better Interface review

Coverage: all six domains, checked against the changed code: site/views-profile.mjs (`renderProfile`, `tileOf`, `putPicture`), site/collected.mjs (`pieceName`, `tileWords`), site/home.mjs (`catchUp`) and the tile styles in site/style.css. Rendered in Chromium headless shell at 1280 and 390 px; the probe also ran at 320 and 1440. Commands and results are in the README under "Fix pass after the profile pass (17 dec)".

- Accessibility: a wish tile's button would have been named only "#6" (site/views-profile.mjs:341 `say`); its name now includes the wish's words. Fixed. The waiting and failed lines keep `role="status"`.
- Layout: a picture read late could have resized its tile, and a name read late could have wrapped onto a second line. The frame keeps its ratio and the name stays on one line (site/style.css `.tile-late`, `.tile-name.one`). Measured: every tile's box is the same before and after. At 390 px no wish text is clipped.
- Writing: "reading…", "app events could not be read." and "retry" are the brief's words. Labels in one card can be told apart.
- Typography: no new sizes; the probe reports no failure.
- Colors: unchanged; the probe's contrast check passes.
- UI: "retry" was plain text beside the sentence. It now has the bordered button used for the other failed reads (`.btn.retry`, site/views-profile.mjs `retryButton`). Fixed.

Probe: 15 of 16. `casing` fails on the pre-existing uppercase side-box headings, which the brief leaves as they are. Not performed: WebKit, a real phone, a screen reader, and rendered wish tiles at 320 px, where a long wish may make its tile taller than a square.
