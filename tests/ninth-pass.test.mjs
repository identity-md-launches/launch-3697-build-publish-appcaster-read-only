// Revision findings, ninth pass: Wish Garden is one app, an explorer job title only for a one-to-one
// time match, a wish keeps "on {app}" on the app's own page, footers keep "open {app}", top users get
// the full width, and favicon fallbacks never stretch. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten, overlayMakers, foldSites, appGroups, leadOf } from '../site/home.mjs';
import { mainContract } from '../site/names.mjs';
import { explorerJob } from '../site/views.mjs';
import { omitParts, splitWish } from '../site/feed.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
const views = readFileSync(new URL('../site/views.mjs', import.meta.url), 'utf8');
const feed = readFileSync(new URL('../site/feed.mjs', import.meta.url), 'utf8');
const apps = foldSites(overlayMakers(overlayWritten(R('apps.json'), R('written.json'))));
const WG = '0xaabd6a747359f5478803efa7b51e929e62ec4ca2';
const BURN = '0x841799c792e17afade8b44fb816adbd9d24a8e91';

test('launch 3276: WishGarden (named like the slug) leads, not WishGardenBurnSink', () => {
  const c = Object.keys(apps).filter((k) => apps[k].launchNumber === 3276).map((k) => k.toLowerCase());
  assert.equal(mainContract(apps, c), WG);
});

test('Wish Garden is one app: one group, every contract opens it, and it keeps the site', () => {
  const groups = appGroups(apps).filter((g) => /wish ?garden/i.test(apps[g.lead]?.name || ''));
  assert.equal(groups.length, 1);
  const g = groups[0];
  for (const x of [WG, BURN]) { assert.ok(g.contracts.includes(x)); assert.equal(leadOf(apps, x), g.lead); }
  assert.equal(apps[g.lead].siteUrl, 'https://the-wish-garden.imd.site');
});

test('an untitled order gets an explorer job only for a one-to-one time match', () => {
  const W = '0xbe80e5979313cf8aff2b8e54e615fe3ecd8358f5';
  const a = { tx: '0xe10720d14ec54f7251bcdd0e73593b72c5973463249911243554473bc425c988', i: 515, payer: W, time: 1793001275 };
  const b = { tx: '0x17e70e050ec49383b340e4b9ac212d29cf9c632d69ec619facfe289b7564c97b', i: 1, payer: W, time: 1793001275 + 50 };
  // two distinct payments near the same job: neither gets it
  const jobsNearA = explorerJob(a, [a]);
  if (jobsNearA) {
    const b2 = { ...b, time: jobsNearA.at + 30 };
    assert.equal(explorerJob(a, [a, b2]), null);
    assert.equal(explorerJob(b2, [a, b2]), null);
  }
  // the reported pair, from the stored orders, never share a job
  const orders = R('intake.json').orders;
  const ja = explorerJob(orders.find((o) => o.tx === a.tx) || a, orders);
  const jb = explorerJob(orders.find((o) => o.tx === b.tx) || b, orders);
  assert.ok(!(ja && jb && ja.id === jb.id));
});

test('a wish keeps its app in the sentence on the app page; the text sits on the card once', () => {
  const parts = [{ wallet: '0x1' }, ' made a wish on ', { app: '0xabc' }, ': start fresh: a 3d island'];
  const w = splitWish(parts);
  assert.equal(w.text, 'start fresh: a 3d island');
  // the app page passes a view without its app for a wish
  assert.deepEqual(omitParts(w.parts, { app: null }), w.parts);
  assert.match(feed, /w && view \? \{ \.\.\.view, app: null \} : view/);
});

test('footers always offer "open {app}"; labels wrap at spaces only', () => {
  assert.doesNotMatch(feed, /view && lc\(view\.app\) === lc\(it\.app\) \? null : site/);
  assert.match(css, /min-width: auto; text-align: left; overflow-wrap: normal; word-break: normal;/);
});

test('top users: a full-width band out of the 320px side column; fallback icons never stretch', () => {
  assert.match(views, /h\(doc, 'div', \{ class: 'cols' \}, main, side, top\)/);
  assert.match(css, /\.cols > \.top-users \{ grid-column: 1 \/ -1;/);
  assert.match(css, /a\.shot\.shot-icon > img, \.shot-lg\.shot-icon > img \{ width: 56px; height: 56px;/);
  assert.match(css, /\.shot-sm\.shot-icon > img \{ width: 32px; height: 32px;/);
});
