# appcaster design

Taken from the final source: `site/style.css`, `site/main.ts` and `site/index.html`.

## Tokens (`site/style.css` `:root`)

| token | value | use |
|---|---|---|
| `--ink` | `#000` | black bar, app strip, app page header, text |
| `--paper` | `#fff` | feed items, rows, tiles, text on black |
| `--feed` | `#f0f0f0` | page background (light grey feed) |
| `--rule` | `#d0d0d0` | 1 px lines on light surfaces |
| `--line-dark` | `#4a4a4a` | 1 px lines on black |
| `--mute` | `#555` | meta text on light surfaces |
| `--mute-dark` | `#b8b8b8` | meta text on black |
| `--wish` | `#BFE3FF` | changeme wishes; focus ring on black; hover of "open" |
| `--focus` | `#0047c2` | focus ring on light surfaces |
| `--s-xs`…`--s-xl` | 12 / 14 / 16 / 20 / 28 px | the type scale, five sizes |
| `--gap` | 16 px | page gutter, main spacing step (other steps: 4, 6, 8, 12, 20, 24, 40 px) |

Corners are square everywhere (`border-radius: 0`). Lines are 1 px. There are no shadows and no gradients.

## Typography

- `--mono` IBM Plex Mono 400/600 (bundled woff2, `font-display: swap`): brand, nav, headings, app names, labels, chips, buttons, status line and times.
- `--sans` system-ui stack: feed sentences, one-liners, ledes and the footer.
- h1 is 28/1.2 mono 600, h2 is 20/1.3 mono 600, and body text is 16/1.5 sans. Meta text is 12 mono and buttons are 14 mono 600. Headings use `text-wrap: balance` and paragraphs use `pretty`.

## Components

- **Top bar** (`.top`): black, 52 px minimum height, brand on the left, nav (feed / apps / people) on the right. Each nav link is a 44 px target, and the current page is underlined 2 px.
- **App strip** (`.strip`, `.cards`, `.card`): black band with 40 px top padding and the heading "apps to play with". Each card has a 16:10 screenshot (cropped to the top) or a name tile, the name as an h2, a one-liner in `--mute-dark`, an "N in 7 days" note (visible events in the trailing 7 days, counted at render time; the strip is sorted by the same number) and a white **open** button that opens the site in a new tab.
- **Feed** (`.feed`, `.items`, `.item`): 720 px column; the heading "everything, newest first" with the status line (snapshot block · live block, with a "try again" button after a failure). Each item is a white row with a 1 px line. It has a 64 px (96 px at ≥900) thumbnail of the app screenshot or initials tile, one sentence, and chips for app, person, site, tx and the relative time. Mint items (`.item-art`) put the art full width and uncropped (`object-fit: contain`, at most 75vh). Missing art gets a square `.textcard` with the token name and text. Wish items use the `--wish` background. "new app" items use the same sans sentence as every other item; only their chips are mono. Below the list, `.pager` is "show more"; if older events fail to load, the rows stay and a `.older-error` alert ("Older events could not be loaded.") sits beside a "try again" pager.
- **Buttons** (`.btn`): 44 px tall, 1 px border, mono 600 14 px. Variants: `.btn-invert` (white on black), `.btn-solid`, `.btn-small` (32 px, 12 px, the status line's "try again") and `.btn-wide` ("show more").
- **Chips** (`.chip`): 28 px tall, 1 px `--rule` border, mono 12 px, wrap within the item.
- **App header** (`.app-head`): black. On phones the screenshot sits above the info. At ≥900 px it is a 480 px screenshot column beside the info: h1, one line, maker credit (changeme and fivewords only), launch number and event count, then the open / contract / source buttons.
- **Rows** (`.rows`, `.row`): white list rows for apps and people, with a mono name, a sans one-liner and a mono count. People rows have a tabular-number rank.
- **Group** (`.group`): a profile section per app (h2 link with a count) holding a feed list of the newest 20 events, a wide "show more" button that appends the next 60 rows of that app (focus moves to the first new row) and a "Showing the newest N of M." note.
- **Tiles** (`.tile`): white square with the app name in mono 600. Thumbnails use the name's initials. These are never generated art.
- **Skip link** (`.skip`): hidden above the viewport until focused. Activating it focuses `<main>` without changing the hash route.

## Responsive behaviour

- Below 900 px: the strip is a horizontal scroll-snap row of cards `min(72vw, 280px)` wide, so the next card peeks. At 390 the first screen shows the bar, the heading, the first card and its **open** button (y≈395 px). Feed thumbnails are 64 px.
- At 900 px and up: the strip becomes a 4-column grid, at most 1280 px wide; feed thumbnails grow to 96 px and items get 16 px padding; the app header becomes two columns.
- Long names, addresses and chain text wrap (`overflow-wrap: anywhere`). No width from 320 to 1440 scrolls the page sideways.
- Under `prefers-reduced-motion: reduce` there are no transitions. Otherwise only colour transitions run (150 ms).
