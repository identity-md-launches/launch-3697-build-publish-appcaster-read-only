# Design

What `site/style.css`, `site/index.html` and `site/*.mjs` implement. Square corners, plain lowercase words, black on light grey, one light blue.

## Tokens (`:root` in site/style.css)

- Ink `#000`, paper `#fff`, page `#f6f6f6`, mute `#555`, rules `#e2e2e2` / `#c8c8c8`, blue `#BFE3FF` (swarm edge, "has a site", focus on black), focus `#0047c2`.
- Dark band: `#000`, cards `#111`, card line `#2A2A2A`, secondary text `#c4c4c4`, small text `#cfcfcf` / `#a8a8a8`.
- Type sizes: 11, 12, 14, 16, 20, 24 px. IBM Plex Mono 400/600 for names, labels, buttons and tabs; the system sans for sentences and descriptions.
- Spacing: 4, 8, 12, 16, 24 px. Column pair: 600 px feed + 24 px + 320 px side, 944 px in all.

## Components

- **Band**: header and strip are one black band over the full window width, with no gap; their content keeps the 944 px column. One 12 px line: "apps to play with · most active this week" left, "all N apps →" and two arrows right.
- **App card**: 16:10 screenshot, mark and name, one line of description cut with "…", then a solid "open ↗" button left and "N this week" right ("new" for an app that fills the row). Four across at 1280, 200 px cards swiped on a phone.
- **Feed row**: white, 1 px line, 16 px padding (12 on a phone): sentence, small line with the time, picture, quiet links. Swarm and site rows have a 3 px blue left edge.
- **Picture**: 420 px wide, the full row on a phone, height as it comes, cut only past 560 px. A click or Enter opens the whole picture in a dialog. Its box is empty grey for at most 5 seconds.
- **"and N more"**: underlined words, a button that opens the list in place.
- **Placeholder row**: 94 px, two grey bars, hidden from screen readers. **Gap row**: one line, "reading the last 6 days…".
- **Marks**: a 20 px icon, or a black tile whose letter is drawn by CSS (`data-l`), so it is never copied or read aloud.
- **List row** (apps, sites): 96 x 60 screenshot when there is one, name, one line, a count only when there is one. Full width, no side column.
- **Chips, tabs**: filters are buttons with `aria-pressed`, views are links with `aria-current`.
- **Footer**: how fresh the page is, in words; "try again" beside it after a failed read.

## Responsive

- 1000 px and wider: feed and 320 px side column. Narrower: one 600 px column, the boxes after the feed.
- 719 px and narrower: short header with a search button, stacked heads, list counts under the name.
- 680 px and narrower: filter chips scroll sideways, every link and button at least 32 px tall, strip arrows hidden.
- `prefers-reduced-motion`: no skeleton movement, no smooth strip scrolling.
