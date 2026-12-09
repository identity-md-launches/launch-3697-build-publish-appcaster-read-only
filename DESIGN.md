# appcaster design

Taken from the final source: `site/style.css`, `site/index.html`, `site/home.mjs`, `site/views.mjs` and
`site/mint-picture.mjs` (trunk `56f92bc` plus this job's fixes).

## Tokens (`site/style.css` `:root`)

| token | value | use |
|---|---|---|
| `--ink` | `#000` | top bar, app strip, section bars, text, primary button |
| `--paper` | `#fff` | feed rows, heads, text cards, text on black |
| `--grey` | `#eeeeee` | page background, picture frames |
| `--rule` | `#c8c8c8` | 1 px lines on light surfaces |
| `--mute` | `#555` | meta text (times, counts, empty states) on white, grey and wish backgrounds |
| `--wish` | `#BFE3FF` | changeme wish rows and their text cards; focus ring on black |
| `--mono` | IBM Plex Mono, ui-monospace… | brand, nav, names, labels, buttons, status |
| `--sans` | system-ui stack | sentences, one-liners, token text |
| focus | `#0047c2` | 2 px `:focus-visible` outline, offset 2 px, on light surfaces |
| dark-surface greys | `#111` card, `#222` shot frame, `#333`/`#444` lines, `#ccc` card line, `#999`/`#aaa`/`#bbb` meta on black | strip and section bars |

Spacing steps: 2, 4, 6, 8, 10, 12, 16, 20, 24, 48 px. The page gutter is 16 px (12 px at ≤680 px).
Corners are square everywhere (`border-radius: 0 !important`), lines are 1 px, and there are no shadows or gradients.

## Typography

- Two families: IBM Plex Mono 400/600 (bundled woff2, `font-display: swap`) and the system sans.
- Five sizes: **12** (labels, buttons, chips, status, "more", footer), **14** (nav, strip title, card
  name and line, feed app name, section bars, empty states, text cards, skip link), **16** (body and
  sentences, line height 1.45), **18** (tile names; page title at ≤680 px), **22** (page title `h1`).
- Weights 400 and 600. No letter-spacing and no all-caps; labels are lowercase.
- Chain text keeps its line breaks (`white-space: pre-wrap`) and wraps anywhere (`overflow-wrap: anywhere`).

## Components

- **Skip link** (`.skip`): sits above the viewport until focused, then shows white on black-bordered at top left.
  Activating it focuses `<main>` without changing the hash route.
- **Top bar** (`.top`): black, brand on the left, nav (home / people) on the right. The brand and nav links are 44 px targets.
- **App strip** (`.strip`, `.cards`, `.card`): a black band titled "apps to play with". The cards sit in a horizontal
  scroll-snap row, 220 px wide (70vw at ≤680 px). Each card has the app's **whole screenshot at its own aspect
  ratio** (`.shot img`: `width: 100%; height: auto`, never cropped), or a 16:10 white name tile. The tile's text is
  `aria-hidden`, so its link carries `aria-label="View {app}"`.
  Below it are the name, a three-line clamp of the one-liner, "N this week" (visible events in the seven days before
  now), and an **open** button to the app's site (new tab). Only apps with a site URL get a card, busiest first.
  A background read (full history, live blocks) that changes no card keeps the strip element itself, so its
  horizontal scroll and a focused link stay; if cards change, the new strip takes the old `scrollLeft` and focus
  returns to the link with the same `href`. Home sets the tab title back to "appcaster · what people make and
  mint in imd apps" every time it draws.
- **Status line** (`.status`): white bar above the feed, `role="status"`, e.g. "live · snapshot to block …".
  After a failure it reads "live data failed · showing the snapshot to block …" with a **try again** button.
- **Feed** (`.feed`, `.items`, `.item`): a 640 px column of white rows with 1 px rules. Each row has a meta line (app
  name, relative time measured from now and re-aged in place every 15 s and on returning to the tab), an
  optional picture, one sentence, and link buttons (person,
  app, site, tx). Mint rows (`.mint`) show the art full width at its own shape (`object-fit: contain`, at
  most 80vh). Mints without a picture get a square **text card** (`.textcard`, sans 14 px, centred).
  Wish rows (`.wish`) use the wish blue. "new app" rows (`.launch`) show the screenshot at up to 320 px.
  Each row carries `data-key` (transaction hash, log index and app, or `launch:<app>`). When a background read
  changes the rows, focus returns to the same control in the row with the same key. On app, profile and people
  pages a read that changes nothing shown keeps the page and replaces only the status line.
- **More toggle** (`.more`): chain text over 280 characters shows its first 280, "…", and an underlined mono
  12 px **more** button (`aria-expanded`). It turns into **less**. An expanded text card drops its square ratio and grows.
  Token text reaches the card whole (no reader or card cap), so **more** always reveals the complete text.
  When the rows do not change during a background read, opened toggles stay open (the rows are not re-rendered).
- **Pager** (`.pager`): "← newer", "rows a–b of n" and "older →" as anchors (`#/?page=N`).
- **Buttons** (`.btn`): mono 600 12 px, 1 px border, 9×12 px padding (about 32 px tall). They invert on hover and focus.
  `.btn.primary` is solid black (the app page's **open**).
- **App head** (`.head.app-head`): white box with the whole screenshot (280 px column, full width at ≤680 px),
  `h1` name, one line, "launch #n · events · mints · people", the maker (changeme and fivewords only), and
  open / contract / source.
- **Section bar** (`.section-title`): black bar with a mono 14 px title and a count, heading each profile group and the app feed.
- **People** (`.people`, `.person`): ranked rows of rank, wallet (checked ENS name or `0x1234…abcd`), top apps and a count.
- **Footer** (`.foot`): "read-only · no wallet · no prices".

## Responsive behaviour

- **≤680 px:** the feed and heads go edge to edge (no side borders) and cards are 70vw so the next one
  peeks. The app head stacks with the screenshot on top, and the title drops to 18 px. People rows drop the count column.
  At 390 the first screen shows the bar, "apps to play with", the first card's screenshot, name, line
  and **open** (bottom at y≈412 px).
- **>680 px:** the feed is a centred 640 px column with side borders, cards are 220 px, and the app head is two columns.
- No width from 320 to 1440 scrolls the page sideways; long names, addresses and chain text wrap.
- Under `prefers-reduced-motion: reduce` there are no transitions. Otherwise only the background and
  colour of buttons fade (150 ms).

## Head and sharing

`site/index.html` has the title "appcaster · what people make and mint in imd apps", a description, an SVG favicon,
`theme-color` black, `og:title`, `og:description`, `og:url`, `og:image` (`https://appcaster.imd.site/og.png`,
1200×630, black brand card) and `twitter:card`. The CSP allows only same-origin scripts, styles and fonts.
