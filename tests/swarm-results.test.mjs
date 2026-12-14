// Revision findings: counts at 390, full-width feed pictures, swarm result pictures,
// search icons, filters that would be empty, the wish sentence. Offline. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { overlayWritten, pictureState, resultPic, availableFilters, filterFeed, HOME_FILTERS, swarmRequest } from '../site/home.mjs';
import { byFilter, formText } from '../site/views.mjs';
import { groupFeed } from '../site/feed.mjs';
import { resultImages, deliveries } from '../scripts/results.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
const apps = overlayWritten(R('apps.json'), R('written.json'));
const { events } = R('events.json');
const media = R('media.json');
const DOOR6 = '0x32401c70e1a0fcc0541d1dd36e5538e0c2fc3e9ee109bba9d98e213e66d184d4';
const PLEA_TX = '0x57ff8e0318bf8fa39b571a42583715c0643d0c1ba6c7f55eb54da1c74e78329f';

{ // the swarm snapshot and the known contracts, as the page reads them
  const { setKnown } = await import('../site/home.mjs');
  const json = (x) => JSON.parse(readFileSync(new URL(`../site/${x}`, import.meta.url), 'utf8'));
  setKnown({ swarm: json('swarm.json'), contracts: json('contracts.json').contracts });
}

test('the <=719px rule no longer hides app-row counts; the count wraps under the row', () => {
  const mobile = css.slice(css.indexOf('@media (max-width: 719px)'));
  assert.doesNotMatch(mobile.slice(0, mobile.indexOf('\n}\n')), /\.app-row \.count \{ display: none/);
  assert.match(css, /\.app-row \.count \{ order: 2; flex: 1 0 100%; \}/);
});

test('feed pictures fill the column: no 480px cap and no indent inside items', () => {
  assert.match(css, /\.item \.pics \{ margin: 12px 0 0; justify-items: stretch; \}/);
  assert.match(css, /\.item \.pic, \.item \.pic\.mint-pic, \.item \.shot-pic \{ width: 100%; max-width: 100%; \}/);
});

test('every cached result picture is a small content-addressed file of a completed swarm job', () => {
  const results = R('results.json');
  assert.ok(Object.keys(results).length > 0);
  for (const [tx, r] of Object.entries(results)) {
    assert.ok(swarmRequest(tx), tx);
    assert.match(r.src, /^media\/results\/[0-9a-f]{64}\.(webp|png|jpg|gif)$/);
    const path = new URL(`../site/${r.src}`, import.meta.url);
    const bytes = readFileSync(path);
    assert.equal(r.src.slice(14, 78), createHash('sha256').update(bytes).digest('hex'));
    assert.ok(statSync(path).size < 200 * 1024, r.src);
  }
  assert.ok(resultPic(DOOR6)?.src);
});

test('result files: only image types, safe paths; deliveries only for completed jobs with an ipfs result', () => {
  const files = [{ path: 'artifacts/video.mp4', mediaType: 'video/mp4' }, { path: 'artifacts/poster.png', mediaType: 'image/png', name: 'poster' },
    { path: '../x.png', mediaType: 'image/png' }, { path: 'a.svg', mediaType: 'image/svg+xml' }];
  assert.deepEqual(resultImages({ files }).map((f) => f.path), ['artifacts/poster.png']);
  assert.deepEqual(resultImages({}), []);
  const evs = [{ tx: '0xA', app: '0xB', args: { uri: 'ipfs://bafybeifbi45butjiin3manpxlxbenwle2t762zy5cboiwsu3jtevxikj54/result.json' } },
    { tx: '0xc', args: { uri: 'ipfs://bafybeifbi45butjiin3manpxlxbenwle2t762zy5cboiwsu3jtevxikj54/result.json' } },
    { tx: '0xd', args: { uri: 'https://example.com/r.json' } }];
  assert.deepEqual(deliveries(evs, { '0xa': '0x1', '0xd': '0x2' }).map((d) => [d.tx, d.path]), [['0xa', 'result.json']]);
});

test('picture state: a result picture, a known mint picture, a pending NFT; never a fungible mint', () => {
  const groups = groupFeed(events.map((e) => ({ ...e, kind: 'event' })), apps);
  const door = groups.find((g) => g.tx === DOOR6);
  assert.equal(door.who, 'swarm');
  assert.equal(pictureState(door, media), 'yes');
  const plea = groups.find((g) => g.tx === PLEA_TX);
  assert.ok(plea.mints.length > 0);
  assert.equal(pictureState(plea, media), 'no');
  const nft = { kind: 'tx', tx: '0x01', mints: [{ app: '0xab', args: { tokenId: '7' } }] };
  assert.equal(pictureState(nft, {}), 'pending');
  assert.equal(pictureState(nft, { 'mint:0xab:7': { src: null, text: 'x', resolved: true } }), 'no');
  assert.equal(pictureState(nft, { 'mint:0xab:7': { src: 'media/a.webp', text: null } }), 'yes');
});

test('filters that would show nothing are not offered', () => {
  const list = [{ key: 'all' }, { key: 'people' }, { key: 'swarm' }, { key: 'pictures' }];
  const groups = [{ kind: 'tx', who: 'person', tx: '0x02', mints: [] }];
  assert.deepEqual(availableFilters(list, groups, (g, k) => byFilter([g], k, {}).length > 0).map((f) => f.key), ['all', 'people']);
  assert.deepEqual(availableFilters(HOME_FILTERS, groups, (g, k) => filterFeed([g], k, {}, {}).length > 0).map((f) => f.key), ['all', 'onchain']); // onchain is offered whenever the feed has chain items (feed pass)
});

test('the wish names the app in the sentence; its form is still "made a wish"', () => {
  const t = apps['0x23356e4960e00314949049ecf4651bd284294639'].templates;
  assert.equal(t.Contributed, '{contributor} made a wish on {app}: {wish}');
  assert.equal(t.ReceiptMinted, '{contributor} made a wish on {app}: {wish}');
  assert.equal(formText(t.Contributed), 'made a wish');
});
