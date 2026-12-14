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
