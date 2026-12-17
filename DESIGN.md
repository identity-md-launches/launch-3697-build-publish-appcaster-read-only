# Design

What `site/style.css`, `site/index.html` and `site/*.mjs` implement. Square corners, plain lowercase words, black on light grey, one light blue.

## Tokens (`:root` in site/style.css)

- Ink `#000`, paper `#fff`, page `#f6f6f6`, mute `#555`, rules `#e2e2e2` / `#c8c8c8`, blue `#BFE3FF` (swarm edge, "has a site", focus on black), focus `#000` (one focus style: 2 px ink outline, 2 px offset, on links, buttons and chips; drawn white on the black header and strip). Card and side-box line `--ink-line` `#0B0B0B`.
- Dark band: `#000`, cards `#111`, card line `#2A2A2A`, secondary text `#c4c4c4`, small text `#cfcfcf` / `#a8a8a8`.
- Type sizes: 11, 12, 14, 16, 20, 24 px. IBM Plex Mono 400/600 for names, labels, buttons and tabs; the system sans for sentences and descriptions.
- Spacing: 4, 8, 12, 16, 24 px. Column pair: 600 px feed + 24 px + 320 px side, 944 px in all.

## Components

- **Band**: header and strip are black over the full window width, parted by a 1 px `#2A2A2A` line under the header at every width; their content keeps the 944 px column. The strip's label row sits 12 px under that line and 12 px above the cards. One 12 px line: "apps to play with · most active this week" left, "all N apps →" and two arrows right.
- **App card**: 16:10 screenshot, mark and name, one line of description cut with "…", then a solid "open ↗" button left and "N this week" right ("new" for an app that fills the row). Four across at 1280, 200 px cards swiped on a phone.
- **Feed row** (every kind, every page): white, 1 px ink line, 16 px padding (12 under 720 px). One skeleton: sentence, time line (mono 13 px), optional body (picture, wish, note text), bar. The bubble starts at the card's left content edge and the right button ends at its right content edge on every row. Swarm and site rows have a 3 px blue left edge taken out of their padding (14 px, 10 px under 720 px), so their content starts where every other row's does.
- **Update row** ("x was updated · 5 times"): the sentence on one line (it scrolls sideways when longer than the row), the time on its own line, a 64 px square screenshot at the right of the sentence block (the place and size of a door row's `.pic-thumb`), then the bar.
- **Upkeep row** ("OG · 1 upkeep transaction today"): a white row with the same padding, the same sentence, and a time line with the fold's day ("today", else "dec 14").
- **Side boxes** (`.box`: most active, new apps, new sites, facts, top users, what people do here, pictures made here): white, 1 px ink line, 16 px padding.
- **Picture**: as wide as the card, its box sized before it loads (the stored width and height; with none, a square that stays square, the picture contained), cut only past twice its width. The picture fades in over 150 ms (`img.fade` → `.in`, no transition under `prefers-reduced-motion`). A click or Enter opens the whole picture in a dialog.
- **"and N more"**: underlined words, a button that opens the list in place.
- **Placeholder row**: 94 px, two grey bars, hidden from screen readers. **Gap row**: one line, "reading the last 6 days…".
- **Marks**: a 20 px icon, or a black tile whose letter is drawn by CSS (`data-l`), so it is never copied or read aloud.
- **List row** (apps, sites): 96 x 60 screenshot when there is one, name, one line, a count only when there is one. Full width, no side column.
- **Chips, tabs**: filters are buttons with `aria-pressed`, views are links with `aria-current`. The feed and app-page filter strips are one line that scrolls sideways; each scrollport keeps 4 px of padding on every side (12 px at the sides under 680 px), offset by negative margins, so a chip's 2 px focus outline at 2 px offset is drawn whole.
- **Footer**: how fresh the page is, in words; "try again" beside it after a failed read.

## Responsive

- 1000 px and wider: feed and 320 px side column. Narrower: one 600 px column, the boxes after the feed.
- 719 px and narrower: short header with a search button, stacked heads, list counts under the name.
- Feed filters ("everything · onchain · sites & swarm · with pictures · notes") are one line at every width: they fit at 1280, and scroll sideways at 390.
- 600 px and narrower: a row's sentence line height is 1.6 (1.9 wider).
- 680 px and narrower: every link and button at least 32 px tall, strip arrows hidden.
- `prefers-reduced-motion`: no skeleton movement, no smooth strip scrolling.


## Notes (sidenotes) components

Taken from `site/style.css` (section "sidenotes") and `site/notes.mjs`.

- **Notes control on a row**: `.notes-btn`, mono 12px (`--fs-xs`), at the right end of the row's bottom line (`.has-notes` is a wrapping flex row, the button has `margin-left: auto`), 32px tall. With notes it is ink and underlined ("3 notes"); without, `--mute` grey and plain ("add a note").
- **Post button states**: off (half opacity) while the text is empty, over 4,000 bytes, or its last post is still with the wallet or unconfirmed; "like" and "hide" are off the same way. `.note-status` under the box says the current step, then "posted · view transaction" or what went wrong.
- **What a thread is called**: a thing is named once ("door 14 of Swarmvent Calendar"); in a thread opened on a transaction the box names the token, job or app the new note goes to.
- **Thread in place**: `.thread-box`, 2px ink rule on the left, #fafafa ground, 12px 16px padding (8px 10px under 600px). Notes are separated by a 1px `--rule` line; replies indent 16px (10px under 600px) behind a 1px rule.
- **Note**: meta line mono 12px `--mute` (name · time · label), text 16px sans, line-height 1.5, `white-space: pre-wrap`, `overflow-wrap: anywhere` (plain text; links are not clickable). A note row in the feed shows its text on a `--grey` card (12px 16px).
- **Label** (`.note-on`): mono 12px, ink, underlined button "on …".
- **Actions** (`.note-acts`): `.q-btn` mono 12px `--mute`, 32px tall, ink on hover or when pressed, 16px apart from the left edge, wrapping. On a note row: "replies · 2" or "reply", "all 3 notes on {thing}", like, hide.
- **Replies panel** (`.replies-box`): the same box as a thread in place, with the note's replies oldest first and "reply to {author}". A note hidden in this visit becomes "you hid this note" with its "posted · view transaction" line (`.note-gone`), in a thread and in this panel.
- **Empty notes**: "reading notes…", "notes could not be read just now" or "no notes yet", the same three in the feed's "notes" filter, a thread and the Sidenotes app page.
- **Focus**: every notes control whose words can change has a `data-focus` key, and a redraw puts focus back by that key.
- **Post box** (`.note-box`): label mono 14px; textarea 16px sans, 1px ink border, min 88px, focus ring 2px `--focus`; "post note" uses the existing `.btn.primary`; byte counter mono 12px, #a3261b over 4,000; cost line and status mono 12px `--mute` (errors #a3261b).
- **Tabs** (`.tab`, every page): the same box as the filter chips: mono 14px, 36px tall, 12px side padding, label centred, white with a 1px #c8c8c8 border (black on hover); the chosen tab is black with white text. The "everything · 12 / just the app · 4" switch reuses `.chip`.
- No new colours or sizes: the type scale stays at 12/14/16/20/24 px (plus the existing 11px label).

## Row bar (every feed, app page and profile row; notes in threads)

Taken from `site/style.css` (section "fix pass (15 dec)") and `rowBarOf` / `actIcon` in `site/feed.mjs`.

- One flex line, 32 px tall. Every child is 32 px tall and centred: bubble, heart, their counts, the thread link, "tx ↗" or "job ↗", and the outlined button. All of it is IBM Plex Mono 13 px; counts are weight 600.
- Icons are inline SVG, 18 px, viewBox 0 0 24 24, no fill, stroke 1.8, square caps, mitred joins. A liked heart is filled with ink (#0B0B0B). The icon is 5 px from its count. The heart group is 14 px after the bubble group, and the thread link 14 px after the heart.
- The thread link (`.all-notes-wrap`) takes the width of its label from 360 px up (`flex: 0 1 auto`, min 48 px), so the empty spacer never squeezes it and its 4 px focus room is whole on the right. A label too long for the space shrinks and scrolls inside it. The note row's bar (`.item.note-item > .bar`) does not wrap from 360 px up, so it stays one 32 px line at 390 px.
- Note bars (`.note .bar`) never wrap from 360 px up. Every child keeps its width, the spacer can shrink to 0, and the thread link can shrink to 32 px. At 600 px and below, replies past the second level are not indented further (`.note-replies .note-replies`), so a deep reply's bar keeps the second level's width.
- A spacer pushes "tx ↗" and the button to the right: 12 px between them, and the button's right edge is on the card's content edge. The button (`.out-btn`) is 32 px tall with a 1 px ink border and 10 px side padding.
- On an app's own page rows have no "app ↗" (the page has "open site" at its top); "tx ↗" sits at the right edge (`.app-view .bar .out-btn[data-out="app"]`).
- **New rows**: `.new-line` above the first row holds `.new-btn` ("3 new · show"): the cards' width, 32 px tall, mono 13 px weight 600, light blue with a 1 px ink border.
- **Original picture button** (`.pic-open`): a 28 px white square with a 1 px ink border, 10 px in from the picture's top right, holding a 16 px icon. It opens `data-full` (the original file) when the row shows a cached copy; an on-chain `data:` original opens as a `blob:` address of the same bytes. The original's address is recorded at build beside each cached copy (`img` in `site/media.json`, `scripts/originals.mjs`); a copy without one marks its picture `data-full-pending` and the button opens nothing until the live token read answers.
- **Cards**: `.item` rows have a 1 px ink border. Swarm, site and work rows keep a 3 px #BFE3FF left edge.
- **Keeping a row in place** (`#keep-room`): when a closing thread, reply box or note box would make the page shorter than the reader's scroll position, an empty block is added at the end of the body, so the row keeps its place on screen. The block shrinks as the reader scrolls back up and is reset on a page change.

## Pictures while they load

- A picture's figure has its final size before the image loads (its stored size, else a square). While the image request is in flight the box stays at that size however long it takes; only an answer changes it: the picture fades in over 150 ms, or a failed request leaves the mint's text centred in the same frame (`.pic.failed`: `--wish` background, 16 px padding, 20 px sans, the frame's size unchanged) or removes the figure (result and screenshot figures). The small text card (`.pic.textcard`) is only for a mint with no image address. Only an empty, unsized placeholder with no request begun is hidden after 5 s (`hideIfSlow`, `site/mint-picture.mjs`).
- Update-row thumbnails (64 × 64, lazy, empty alt) go through the shared `img` helper, so they fade in like a grouped door row's thumbnail.
- A row's opened list ("show each", "3 more wallets") is part of the row body: it sits under the time line and any picture, above the bar.
- An app link opened cold draws its head, side boxes and first 8 rows, then the remaining rows and "top users" in the next frame, below the first screen. Rows already drawn are kept.



## Hide lists (16 dec)

- **Hidden-notes line** (`.hl-line`, `site/notes.mjs` `hlLine`): one `p.note-meta` line, 8 px above, under a thread, a replies panel, an open reply thread (between its replies and its reply box) or a notes tab that has hidden notes. The text comes from the pinned script's `hidelists.line()` ("1 note hidden: spam"). The feed has none, and nothing reveals a hidden note.
- **Footer** (`site/index.html`): a third footer line in the footer's type (`--fs-xs` mono, `--mute`): "notes filtered by hide lists: general, trial ↗". The arrow is a link (`.hl-link`, inline-flex, at least 24×24 px, colour inherited) to https://hidelists.imd.site in a new tab. `#hl-state` adds " · hide lists could not be read" when the lists cannot be read.
- **A picture whose metadata cannot be read** keeps its frame at the reserved size, with the token's label inside (`failMint`, `site/mint-picture.mjs`); only a token read successfully without a picture becomes the small text card.
- **Focus room in scroll areas**: the "all N notes" box in a bar (`.bar .all-notes-wrap`) is 40 px tall with 4 px padding and -4 px margins (10 px left margin, so it still starts 14 px after the heart). The bar stays one 32 px line. The app and site page tabs (`.tabs.view-tabs`) have 4 px padding and -4 px -4px 8px margins with 4 px scroll padding, as the feed filters do. A 2 px outline at 2 px offset is never clipped.
- **Picture boxes**: a picture's square placeholder stays through the metadata and image loads and is never hidden by a timer. A failed source keeps the frame with the mint's text in it.

## Top note box and the "about" chooser (feed)

- **Closed** (`.compose` > `.compose-open`): one line, "write a note", 44 px tall, mono `--fs-s`, `--mute` (ink on hover), a 1 px `--ink` border on all four sides at every width, the cards' width, 16 px below (12 px at 680 px and under).
- **Open** (`.compose-box`, a grid with one `minmax(0, 1fr)` track and 8 px gaps, padding 12 px 16 px, 12 px at the sides under 680 px): the textarea, then `.compose-row` (flex, wrapping, 8 px × 16 px gaps): `.compose-to` holds the chooser and the destination line (`.compose-where`, 13 px mono, `--mute`; the name wraps, `overflow-wrap: anywhere`, with a 32 px "×" `.about-clear`), and `.compose-go` holds the byte counter and the primary "post" button. Under that come the cost line (`.note-cost`) and the status line.
- **The chooser** (`.about` / `.about-btn`): a 32 px tall button with a 1 px ink border and 13 px mono text, the same height as the bar items. It is inverted on hover or when open. Its list (`.about-pop`) sits over the page (absolute, z 25, 240–360 px wide, shadow), with a search field of at least 40 px and options of at least 40 px. While the wallet is asked, the chooser and × are `disabled` (opacity .5, no hover).
- **Rows**: the same control sits on its own line above the box (`.thread-box > .about-row`), offering the thing and "the swarm job that made it".
- **Sent row**: a note row (`.note-item`) with "sent · view transaction" in its status line, its reply and like buttons disabled until the block.
- **Responsive**: at 680 px and under, `.compose-to` and `.compose-go` each take a full line: the chooser and destination on one line, the counter and "post" (spread apart) on the next.

## About chooser details (16 dec fix pass)

- The top box's button names the pick: "about: {name} ▾", at most `min(100%, 26ch)` wide (`.about-top .about-btn`). The label (`.about-lab`) is `nowrap` with `text-overflow: ellipsis`, and the full name stays in `.compose-where-t` ("posting on {name} ×"). With nothing picked it reads "about… ▾".
- The search field (`.about-q`) is 14 px mono (`--fs-s`), or 16 px (`--fs-m`) under 720 px wide so a phone does not zoom. It has `autocorrect`, `autocapitalize` and `spellcheck` off.
- Options are kept by their `data-target`: a repeated search with the same targets keeps the same buttons, and a changed answer list (a late sites list adds a result) keeps every button still answered, removes the others and inserts new ones in place. One click listener on the list handles them. While an option is pressed (pointerdown until its click, or 700 ms after pointerup), a refill waits; the home feed also holds its redraw while the note box or a chooser is pressed, so the pressed button is never moved before its click.
- Feed pictures: one row per picture shows it large (`.pic`), and only a row that draws it; the others show the 64 px `.pic-thumb` (`.has-thumb`). The owner is chosen from the unfiltered feed and kept for the visit by picture and row key, so a filter ("with pictures", "sites & swarm"), "show more" or a live read never changes a row's size; in a filtered view without the owner, every row about that picture is a thumbnail.

## Profile: collected tab, activity strip, start box

- **Tabs** (`.view .col-main > .tabs`): latest, collected · N, by app, built · N (no number at 0), always all four on a non-empty profile. Under 680 px they stay on one line and scroll sideways (`flex-wrap: nowrap; overflow-x: auto`).
- **Summary box** (`.box-sum`): in the side column at 1000 px and wider (`.sum-side`), and directly under the header before the tabs below that (`.sum-top`). It is the only place for the counts; the header has none. The line is mono 12 px: apps made, jobs, events, mints, apps used, since; a part at 0 is left out. Under a 1 px `--line` rule, the strip (`.act-strip`) is a 30-column grid with 2 px gaps and at most 360 px wide. Its squares are `aspect-ratio: 1`, `--ink` when the day is active and `--off` (`#E4E4E1`) when not. Under the strip, `.act-count` is 11 px mono `--mute`. While an empty-looking wallet waits for its first reads (app events and notes), the box is not drawn: the header stands over one `.empty` line, "reading…". If a read fails, that line names it and holds a "retry" button (`.btn.retry`). Active days include the dated orders and jobs of the "built" tab.
- **Collected cards** (`.col-card`): paper with a 1 px ink border and 12/16 px padding. Under 680 px the side borders go and the padding is 12 px. The head (`.col-head`) is a flex row: the app's icon and name in 14 px mono 600 (the name wraps, `white-space: normal; overflow-wrap: anywhere`), the count in the app's own noun ("16 doors of 24", "2 issues", "3 pieces"; IMD Daily always counts issues) in 11 px mono `--mute`, and the "app ↗" button pushed right.
- **Grid** (`.col-grid`): 5 columns, or 3 under 680 px, with 12/8 px gaps. A tile (`.tile`) is a button. Its picture frame (`.tile-pic`) has a 1 px ink border, takes the picture's own aspect ratio, and never crops. A plain tile (`.tile-plain`) is `--grey` with the name centred, used when there is no picture or it fails to load. Its size is fixed from the start: the contract's stored picture size, else a square. A picture read later (`.tile-late`) is shown whole inside that size. A wish tile (`.tile-words`) holds the wish's first 60 characters from the top left, with "…" drawn by CSS when there is more. Under the tile, `.tile-meta` holds the name (12 px mono, wraps; a name that may be read live stays on one line, `.tile-name.one`), "×N" in `--mute`, and the notes bubble (14 px talk icon and count). An open tile gets a 2 px ink outline.
- **Thread** (`li.col-thread`): a full-width grid item (`grid-column: 1 / -1`) inserted after the pressed tile's row, with a 1 px `--line` top rule. A `ResizeObserver` on the grid moves it to the end of that row when the column count changes (3 ↔ 5), keeping its contents and the focused element inside it. Every tile's `aria-controls` names it. Escape or a second press closes it and returns focus to the tile.
- **Foot** (`.col-foot`): one 11 px mono `--mute` line.
- **Start box** (`.start-box`): its head is "three ways to start", with "each one shows up here" on the right. Below that are three numbered rows (title, one line, a button): today's Swarmvent door only during the calendar's 2026 season, else the most active app this week; "post a note", which opens the feed's note box; "prompt an app", which links to explorer.imd.fun/launch.
