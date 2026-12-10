# appcaster design

What is implemented in `site/style.css`, `site/index.html`, `site/home.mjs`, `site/feed.mjs`, `site/views.mjs`,
`site/names.mjs`, `site/mint-picture.mjs` and `site/search.mjs`, after the polish pass.

## Tokens (`site/style.css` `:root`)

| token | value | use |
|---|---|---|
| `--ink` | `#000` | text, top bar, app avatar, active tab rule, buttons |
| `--paper` | `#fff` | feed items, cards, heads, search field |
| `--grey` | `#eeeeee` | page background, picture backdrop |
| `--rule` | `#c8c8c8` | 1 px borders between items and cards |
| `--mute` | `#555` | grey lines: app · time, quiet links, raw event lines, labels |
| `--wish` | `#BFE3FF` | text-only token cards, wish rows, search match hover |
| `--wait` | `#dcdcdc` | grey placeholder while a picture is looked up or loads |
| `--focus` | `#0047c2` | focus ring (`--wish` on the black top bar) |
| raw rows | `#f7f7f7` | background of grey one-line events and the fold button row |
| avatar | `hsl(h 60% 92%)` / `hsl(h 55% 38%)` | wallet avatar background / blocks, hue from the address |

Spacing steps: 4, 8, 12, 16, 24 px. Container `--wrap` 1200 px, feed column `--col` 680 px, text indent beside
the avatar `--indent` 44 px (0 under 380 px). Corners are square everywhere (`border-radius: 0`).

## Typography

Two faces: IBM Plex Mono 400/600 (bundled woff2, `site/fonts/`, OFL) for interface text — brand, nav, labels,
the grey sub-line, tabs, buttons, app names on cards — and the system sans stack for sentences people read
(feed sentences, descriptions, text cards).

One scale of five sizes: `--fs-xs` 12, `--fs-s` 14, `--fs-m` 16, `--fs-l` 20, `--fs-xl` 24 px.
12: sub-lines, labels, quiet links, raw lines. 14: strip title, card names, tabs, people names. 16: body and
feed sentences. 20: text-only token cards (the brief's "20 px or larger") and page titles under 680 px.
24: page titles. No tracked capitals; the only uppercase is the single letter in an app avatar.

## Components

- **Top bar** (`index.html`): black, content in the 1200 px container: brand, search, nav (feed, people).
- **Search** (`search.mjs`): labelled `type=search` field; a list of up to 8 matching apps appears as you type
  (arrow keys move into it, Escape closes and cancels a pending lookup); placeholder "search apps, addresses or
  ENS"; an address or an ENS name (`name.eth`, or any dotted name such as `taylor.fyi`) opens the profile on
  Enter (ENS resolved forwards). A dotted query with no app match says "submit to look up this ENS name";
  otherwise "nothing found for …" in a `role=status` note.
- **App strip** (`home.mjs appStrip`): heading "apps to play with · most active this week", ← / → buttons
  (36 px with a 44 px hit area, disabled at the ends), a grid of whole cards: 4 across from 1000 px, 3 from
  720 px, 2 below; `scroll-snap`, no visible scrollbar, swipe on touch. Card: screenshot whole (never cropped)
  or a black name tile, name, three-line description, "N this week", "open {app}".
- **Feed item** (`feed.mjs groupItem`): one per transaction. 32 px square avatar (3×3 mirrored block pattern
  from the wallet address; a black letter tile when an app acts), one sentence with the person bold and
  linked, a 12 px grey line "app · time" (the app link padded to a 25 px tap height without moving
  the line), pictures under it (each at most 480 px wide, whole), then two
  quiet text links "open {app}" (only with a site) and "transaction". Wish rows are light blue. More than four
  minted tokens: the first four pictures, then a quiet 12 px "show {n} more mints" button (`.more-mints`,
  underlined grey text) that builds and toggles the rest inside the same item.
- **Picture** (`mint-picture.mjs fillMint`): grey placeholder while loading; IPFS tried through
  imd-ipfs.xyz, then ipfs.io, dweb.link, w3s.link (8 s each once on screen); text card only when all fail.
- **Text card**: the token's text, 20 px, left aligned, on `#BFE3FF` everywhere (wish rows included), with a
  1 px `#8fc4ec` border, a box that fits the text (max 480 px).
- **Raw line**: events with no written sentence: one 12 px grey line, no buttons; the app name in it is an
  underlined link. A run from one app shows its first line and a "{n} more from {app}" button that stays in
  place, toggles `aria-expanded` and reads "hide {n} from {app}" when open.
- **Launch item**: "new app: {name}" (the launch's main contract) with the screenshot and the same quiet links;
  events logged by the deployment transaction sit in it as one grey line (`.launch-activity`).
- **Older start line** (`.older`): on a legacy `?page=N` link, a 12 px grey line "older items from page N of the
  old list · back to newest" above the list.
- **Tabs**: people periods (last 24 hours, last week, last month, all time) and the profile toggle
  (latest, by app); links with `aria-current="page"` and a 2 px black rule under the active one.
- **Show 50 more**: one outlined button under a list (home, app, profile, people).
- **Status**: errors only, at the top of the content with "try again"; the ordinary line
  ("live · snapshot to block …") is the small footer line `#status-line`.

- **Merged item** (`feed.mjs mergePeople`/`mergedItem`, third pass): when consecutive items share app, sentence
  and the same full set of cached pictures, there is one `.item.merged` (its meta line counts people, not transactions). Up to three 32 px avatars sit side by side in `.avatars` (flex, 4 px gap).
  The names are joined in the sentence ("A, B and C", "A, B, C and 4 more"). The sub line reads
  "app · newest time · N people". The picture appears once. A 12 px quiet button "show the N separate
  transactions" (`aria-expanded`) opens `.merged-rows`: rows with a 24 px avatar (`.avatar-sm`), name, time and
  transaction link, separated by 1 px `--rule` lines.
- **Collapsible app group** (profile "by app"): the black `.section-title.group-head` holds a full-width
  `.group-toggle` button (min 44 px tall). It has a CSS triangle in `currentColor` that turns 90° when open, the
  app name, and the count in `#bbb`. `.group-body` is `hidden` while collapsed. Only the first group starts open.
- **Order line** (profile "ordered"): `.item.order` with an avatar, "{person} ordered a job from the swarm", the
  12 px sub line "kind · time", the ask as `.ask` (14 px sans, `#333`, at most 140 characters) and a quiet
  "transaction" link. Above it, `.made-strip` reuses the strip's `.cards`/`.card` for the apps the wallet made.
  One line per Intake event, keyed by transaction + log index.
- **Order status line** (`views.mjs ordersNote`): until the Intake read reaches the chain head, a `.status`
  line ("orders read up to block N · reading newer blocks…" / "· could not read newer blocks" / "· newer
  blocks not read yet") with a `.btn.retry` button ("try again" / "continue reading"), on "ordered" and builders.
- **Top users box** (app page; full width since revision 6, see below): `.box` (white, 1 px `--rule`), `.box-title` 14 px mono 600, and `.top-tabs`
  (button tabs styled like `.tab`, 44 px tall). `.top-row` is a grid of rank 24 px, avatar 32 px, name (14 px mono
  600), count (12 px label).
- **People switch**: a `.tabs.who-tabs` row "users | builders" above the period tabs. Builders rows reuse
  `.person` with "N jobs" and the top kinds in `.apps-line`.

## Responsive behaviour

Revision 4: under 680 px `.section-title.group-head` has zero padding, so the black header and its toggle button
are the same rectangle (390×44 at 390 wide).

Third pass: under 680 px `.box`, `.group-body > .quiet` and `.made-strip` lose their side borders and use 12 px
side padding, the group toggle padding drops to 12 px (triangle at 12 px), and top-user rows keep their grid. Nothing
scrolls sideways except the app strip (checked at 390 and 1280; the probe also checks 320 and 1440).


- ≥ 1000 px: container 1200 px centred; four cards; feed column 680 px centred under the strip.
- 720–999 px: three cards. < 720 px: two cards, swipe.
- ≤ 680 px: 12 px gutters; search moves to its own full-width row; feed items run edge to edge; heads stack.
- < 380 px: pictures and quiet links drop the avatar indent.
- Nothing scrolls sideways except the card strip (checked at 320, 390 and 1280 px on every route).
- Motion: only colour transitions and smooth strip scrolling, both off under `prefers-reduced-motion`.

## UX pass: tokens, type, components (from `site/style.css`, last section)

- **Colours:** ink #000, paper #fff, page #f6f6f6, item line #e2e2e2, accent light blue #BFE3FF (logo square,
  launch ↗ line, swarm edge and tag text, lit chips, current nav underline), header black with search #161616 / #333,
  strip #0B0B0B with card lines #2A2A2A.
- **Type:** IBM Plex Mono (400/600, bundled) for names, labels, buttons, tags, nav, titles; system sans for
  sentences, descriptions and asks. Sizes 11 (uppercase labels) / 12 / 14 / 16 / 20 / 24 px.
- **Spacing:** 4 / 8 / 12 / 16 / 24 px. No rounded corners.
- **Components:** header (logo mark 20px + wordmark, nav with `aria-current`, launch ↗ outlined, search 300px);
  `.nm` mark + name pairs (20px `.mark`: wallet block avatar, app favicon `img.icon`, letter tile `.icon.letter`
  drawn with `attr(data-l)`, swarm mark SVG); feed `.item` cards with a 32px `.row-mark`, `.tag` ("swarm", "app"),
  `.who-swarm` 4px left edge; `.chips`/`.chip` filters (buttons with `aria-pressed`, or links on `#/apps`);
  `.box` side boxes with `.top-list` rows, `.thumbs` 3-column square grid, `.facts` definition list; `.app-row`
  (96×60 screenshot only when the app has a site picture, otherwise no slot at all and the icon starts at the row's
  8px padding; icon + name, one line, `.chip-sm` site / sentences, weekly count) used on `#/apps` and as the
  profile's group toggle; `.jobs` list (kind tag, time, ask, tx); skeleton `.skel` with a shimmer only when motion
  is allowed.
- **Name alignment:** `.nm` is `inline-flex` with `align-items: baseline` and `vertical-align: baseline`, so a
  14px mono name shares the 16px sentence's baseline; its `.mark` has `align-self: center`, centred on the name's
  line. The pair never splits (`white-space: nowrap`); timestamps (`[data-time]`) never break either.
- **Quiet links** (`.q`: "transaction", "open {app}", "the job"): 12px mono in `--mute` #555, no underline and no
  border; hover turns them ink #000.
- **"What people do here"** rows are sentence forms without actor, app or values ("made a wish", "a version was
  proven built"); events whose forms read the same are one row with their counts summed.
- **Responsive:** home and app page are one centred 600px column; at ≥1100px a 320px side column is added (sticky
  on home); below 1100px it follows the feed. Views (`.home > .view`: apps, profile, people) span `main.home`'s
  grid and are centred at 600px; the app view (`.home > .view.app-view`) is 944px wide (600 + 24 + 320) so its
  head spans both columns and its feed keeps 600px beside the 320px side. Below 720px the search moves to its own row under the logo and nav,
  app heads stack, app rows hide their weekly count; below 380px the wordmark hides and the mark stays.


## Repair and tidy pass (current source)

- **Feed items**: no left avatar or gutter; the sentence starts at the item's left edge. Names in sentences are inline
  (`.sentence .nm`), mark 20px at `vertical-align:-4px`, so merged names wrap between names. Swarm rows: 4px light blue
  left edge, imd's favicon (20px) before "the swarm", sub line = time only. Footer row `.quiet`: open {app} ·
  transaction · request transaction · show the N separate transactions, all 12px mono grey, no underline. Wishes:
  sentence, then `.wish-card` (#BFE3FF, 16px sans).
- **Labels**: section titles are 11px uppercase mono grey (`.section-title`, `.box-title`); other `.label` text is
  lowercase; addresses never uppercased (`.addr`). Captions `.caption` 12px mono grey. Chips start 12px under a label.
- **People rows** (`.person`): grid `24px max-content 1fr auto` (rank, name, chips, count) at ≥720px; at <720px
  `20px 1fr` with areas name / count / chips. App chips `.chip-app`: 16px icon, name, count, #dcdcdc line.
  Side-box variant `.people-sm`: rank, name, count.
- **No screenshot**: `.shot-icon` grey block (#ececec, #1f1f1f in the dark strip), 16:10, app icon 56px (`.mark-xl`),
  centred and never stretched (`a.shot.shot-icon > img`, `.shot-lg.shot-icon > img`: 56×56, `object-fit: contain`).
  Apps-page thumbnails `.shot-sm.shot-icon` (96×60, 72×45 under 720px) hold the icon at 32px (28px under 720px).
  App page `.shot-lg`: no padding, the box follows the image's height.
- **App-page top users** (`.box.top-users` in `.cols`, revision 6): full width (`grid-column: 1 / -1`). At ≥1100px it is
  a band above the feed and side column (`grid-row: 1`); below that it follows the side column. Its `.people.people-sm`
  list is the same size container as People: one line per person when the list is wider than 560px (1280: 910px),
  three bands (name; counts; chips) when narrower (390: 332px).
- **Item footer** (`.item .quiet`): one row (`flex-wrap: nowrap`), 16px gap. Labels keep their words whole
  (`min-width: auto`, `overflow-wrap: normal`), so "transaction" holds 77px and the longer labels wrap at spaces in
  their own slot. "open {app}" shows whenever the app has a site, on its own page too.
- **Header**: ≥720px unchanged. <720px: one row, logo + "appcaster", nav apps / people / launch ↗ at 12px mono,
  then a 44px search icon button; the search form opens full width under the bar (`.top.search-open`). ≤360px the
  word "appcaster" hides. imd's favicon (16px) sits before "launch".
- **Strip**: title, arrows and "all N apps →" in one row; "most active this week" 12px grey under it; card names wrap.
- **Colours** added: chip-sm text #595959 on white (7:1), flash outline #4a90c8. Type scale unchanged: 11/12/14/16/20/24.

## File-count pass (current source)

No token, type, component or responsive change: `site/style.css`, `site/index.html` and the view code are as above,
and every page renders the same text as the previous build at 390 and 1280. The data a profile loads changed:
`data/wallet/{xx}.json`, one of 256 group files keyed by the full lowercase address (`walletGroup` in
`site/home.mjs`). Loading states: the skeleton while the group file loads. A wallet with no entry in a group that was
read gives the empty profile with the live read, as a missing wallet file did before.

Revision 8 states, no new tokens or classes:
- **Group file not read**: the waiting section reads "could not load this page" with a `.show-more` "try again"
  button (in a `.more-row`, `data-retry-route`, no skeleton). The button reads the group again.
- **Events on history pages only**: the wallet's events are counted in the snapshot but none is loaded (the 500 KB
  group cap moved them).
  - Latest and `?app=`: `.empty` "older activity not loaded yet" and the `.show-more` "show older" button.
  - By app: the group body has the same text and a `.q` "all events in {app}" link.
  - The by-app tab shows whenever the snapshot counts list an app.

## Feed pass additions

- **Folded picture item** (`.item.folded`): the picture once in `.fold-pic` (full width), then `.fold-lines`, a list of `.fold-line` rows at 13px / 20px line height, colour #444, time in #666, each with a `transaction` link.
- **Site and swarm work rows** (`.item.site-row`, `.item.work-row`): the imd mark before the sentence and the swarm edge (4px `--blue` left border, as `.item.who-swarm`); a `figure.pic.shot-pic` small screenshot; quiet links `site page · open site · explorer job`.
- **Kind label** (`.kind-tag`): 11px / 16px, 1px #ddd border, 4px radius, beside a row name: `app` or `site`.
- **Site page** (`#/site/{host}`, `.site-page`): `h1` name, counts line, full screenshot (`.shot-full`, 100% wide, 6px radius), `open site` button, made by, `versions` list (`.versions`, 13px).
- **Letter tile in a sentence**: inline-block 20×20, overflow hidden, line-height 20px, centred, vertical-align -4px.
- Responsive: all new blocks are single-column and width 100% of the feed column; no new breakpoints.

## Revision 10 additions (current source)

- **Sites list states** (`site/views.mjs` `sitesPending`): reuses `.empty` (`role="status"`). While loading, one line: "reading the sites list…". On error: "could not load the sites list" and the existing `.btn` "try again". No new tokens or sizes.
- **Site and work rows** (`site/feed.mjs` `swarmRowItem`): the imd mark (`.mark`, 20px) always leads the sentence, followed by a named maker's avatar. The light-blue edge (`--blue` family, `.site-row`/`.work-row`) is unchanged.
- **Folded picture item**: unchanged styles (`.folded`, `.fold-pic`, `.fold-lines`, `.fold-line` 13px). It now lists every original transaction's sentence, because folding runs before names are combined.

## Fix pass review additions (current source)

- **Sites header** (`site/views-apps.mjs` `renderApps`): the "show all N" link (`p.quiet.show-all`, `--fs-xs` mono, the existing `.quiet` row) now sits inside `.head .head-body` directly under the `.counts` line, before the chips and the list, so the default list says it is filtered before its first entry. No new tokens or sizes.
- **Screenshots reserve their space** (`site/feed.mjs` `sizedFigure`): an app's stored screenshot carries its width and height in `data/catalogue.json` (`media["preview:{address}"].w/.h`, read by `scripts/split.mjs` with sharp). The app header (`figure.shot-lg`) and the "new app" launch row (`figure.pic.shot-pic`) get `width`/`height` on the `img` and an `aspect-ratio` set through the CSSOM (the CSP refuses style attributes), e.g. 320 / 200 for Paper Route. A remote preview with no stored size keeps the earlier unsized figure.
- **Issue pictures** (`site/feed.mjs` `mintLabel`): the picture's alt text, thumbnail alt and loading label of an issue token use the number its own name prints ("IMD Daily issue #48"), the same number as the row's sentence.
