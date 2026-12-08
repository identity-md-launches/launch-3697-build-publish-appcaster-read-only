// node --test tests/feed-release.test.mjs — offline regressions for the pictured feed and the home strip.
// No network, no dependencies: a tiny DOM shim, fake RPC/metadata responses, and the committed snapshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderHome, buildFeed, rankApps, launchGroups, safeUrl, visibleEvents, setMintLoader } from '../site/home.mjs';
import { mintImageSrc, createMintLoader, MAX_DATA_IMAGE } from '../site/mint-picture.mjs';
import { mintMedia } from '../site/live.mjs';

// ---------- DOM shim ----------
class Node_ {
  constructor(doc) { this.ownerDocument = doc; this.childNodes = []; this.parentNode = null; }
  appendChild(c) { c.parentNode = this; this.childNodes.push(c); return c; }
  replaceChildren(...cs) { this.childNodes = []; cs.forEach((c) => this.appendChild(c)); }
  get firstChild() { return this.childNodes[0] || null; }
  removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); return c; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
}
class Text_ extends Node_ { constructor(doc, t) { super(doc); this.data = String(t); } get textContent() { return this.data; } }
class El_ extends Node_ {
  constructor(doc, tag) { super(doc); this.tagName = tag.toUpperCase(); this.attrs = {}; this.listeners = {}; this.className = ''; }
  set innerHTML(_) { throw new Error('innerHTML is never used'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k === 'class' ? this.className : (this.attrs[k] ?? null); }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  fire(t) { const fs_ = this.listeners[t] || []; this.listeners[t] = []; fs_.forEach((f) => f({ type: t })); }
  click() { this.fire('click'); }
  all(pred, out = []) { for (const c of this.childNodes) if (c instanceof El_) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
  byClass(c) { return this.all((e) => e.className.split(' ').includes(c)); }
  byTag(t) { return this.all((e) => e.tagName === t.toUpperCase()); }
}
const makeDoc = () => { const d = { createElement: (t) => new El_(d, t), createTextNode: (t) => new Text_(d, t) }; return d; };
const root = () => makeDoc().createElement('main');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---------- fixtures ----------
const ZERO = '0x' + '0'.repeat(40);
const addr = (c) => '0x' + c.repeat(40);
const NFT = addr('d');
const P = '0x1234567890abcdef1234567890abcdef12345678';
const TXH = '0x' + '2'.repeat(64);
const NOW = 1_800_000_000;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SVG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20"><rect width="10" height="20"/></svg>');

const mint = (id, o = {}) => ({ app: NFT, block: 5000 + Number(id), logIndex: 0, tx: TXH, time: NOW - 60, event: 'Transfer',
  args: { from: ZERO, to: P, tokenId: String(id) }, person: P, tokenId: String(id), ...o });
const nftApps = { [NFT]: { name: 'pixels', launchNumber: 50, launchBlock: 4000, launchTime: NOW - 86400, siteUrl: null, templates: {} } };

// ---------- image-only validator ----------
test('mint image validator takes images only; links keep their schemes', () => {
  assert.equal(mintImageSrc(PNG), PNG);
  assert.equal(mintImageSrc(SVG), SVG);
  assert.equal(mintImageSrc('https://ipfs.io/ipfs/bafy/1.png'), 'https://ipfs.io/ipfs/bafy/1.png');
  assert.equal(mintImageSrc('media/mint-abc.webp'), 'media/mint-abc.webp');
  for (const bad of ['javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/png;base64,' + 'A'.repeat(MAX_DATA_IMAGE),
    'http://plain.example/x.png', '//evil.example/x.png', 'data:image/png;base64,AA" onerror="x', 'vbscript:x', 'ipfs://bafy', '', null, 42]) {
    assert.equal(mintImageSrc(bad), null, String(bad).slice(0, 40));
  }
  // ordinary links: still http(s) only, never data:
  assert.equal(safeUrl(PNG), null);
  assert.equal(safeUrl(PNG, { relative: true }), null);
  assert.equal(safeUrl('https://site.example/'), 'https://site.example/');
});

// ---------- rendered pictures ----------
test('cached mint pictures render whole; later art lazy; text cards square; failures fall back', () => {
  const events = [1, 2, 3, 4, 5, 6].map((i) => mint(i));
  const media = {
    [`mint:${NFT}:6`]: { src: PNG, text: null },
    [`mint:${NFT}:5`]: { src: SVG, text: 'tall one' },
    [`mint:${NFT}:4`]: { src: 'https://art.example/4.png', text: 'four\n<b>bold?</b>' },
    [`mint:${NFT}:3`]: { src: null, text: '<script>alert(1)</script> poem' },
    [`mint:${NFT}:2`]: { src: 'javascript:alert(2)', text: null },
    [`mint:${NFT}:1`]: { src: 'media/1.png', text: null },
  };
  const el = root();
  renderHome(el, { apps: nftApps, events, media, now: NOW, mintLoader: null });
  const item = (id) => el.byClass('item').find((i) => i.textContent.includes(`minted pixels #${id}`));
  const pic = (id) => item(id).byClass('pic')[0];

  const i6 = pic(6).byTag('img')[0];
  assert.equal(i6.getAttribute('src'), PNG); // bounded data:image renders as an image
  assert.ok(pic(6).className.includes('mint-pic'));
  assert.equal(i6.getAttribute('loading'), 'eager'); // newest art first, at once
  assert.equal(pic(5).byTag('img')[0].getAttribute('src'), SVG);
  assert.equal(pic(1).byTag('img')[0].getAttribute('loading'), 'lazy'); // later art lazy
  assert.equal(pic(1).byTag('img')[0].getAttribute('src'), 'media/1.png');
  // text card: plain text, no markup made
  assert.ok(pic(3).className.includes('textcard'));
  assert.equal(pic(3).textContent, '<script>alert(1)</script> poem');
  assert.equal(item(3).byTag('script').length, 0);
  // unsafe src: never set, square card with the mint's label
  assert.equal(item(2).byTag('img').length, 0);
  assert.equal(pic(2).textContent, 'pixels #2');
  // image that fails to load: square card with the mint's own text, same place
  const fig4 = pic(4);
  fig4.byTag('img')[0].fire('error');
  assert.ok(fig4.className.includes('textcard'));
  assert.equal(fig4.byTag('img').length, 0);
  assert.equal(fig4.textContent, 'four\n<b>bold?</b>');
  // failing with no text: the label
  const fig1 = pic(1);
  fig1.byTag('img')[0].fire('error');
  assert.equal(fig1.textContent, 'pixels #1');
  // no img src anywhere is a non-image scheme
  for (const im of el.byTag('img')) assert.ok(mintImageSrc(im.getAttribute('src')) || /^https:/.test(im.getAttribute('src')));
});

test('ERC-20 style mints (no token id) get no picture', () => {
  const el = root();
  renderHome(el, { apps: nftApps, events: [mint(1, { tokenId: null, args: { from: ZERO, to: P, value: '5' } })], media: {}, now: NOW, mintLoader: null });
  const it = el.byClass('mint')[0];
  assert.equal(it.byClass('pic').length, 0);
});

// ---------- uncached mints: live.mjs mintMedia, deduplicated, bounded, never blocking ----------
function abiString(s) {
  const hex = Buffer.from(s, 'utf8').toString('hex');
  const len = (hex.length / 2).toString(16).padStart(64, '0');
  return '0x' + '20'.padStart(64, '0') + len + hex.padEnd(Math.ceil(hex.length / 64) * 64, '0');
}

test('uncached mints show at once, then load through mintMedia: deduplicated, bounded concurrency', async () => {
  let rpcCalls = 0; let inFlight = 0; let peak = 0;
  const gate = [];
  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    rpcCalls++; inFlight++; peak = Math.max(peak, inFlight);
    await new Promise((r) => gate.push(r));
    inFlight--;
    const id = parseInt(body.params[0].data.slice(10), 16);
    const meta = id === 13 ? { name: 'thirteen', description: 'no image here' } : { name: `p${id}`, image: PNG };
    const uri = 'data:application/json;base64,' + Buffer.from(JSON.stringify(meta)).toString('base64');
    return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: body.id, result: abiString(uri) }) };
  };
  const loads = [];
  const loader = createMintLoader({ concurrency: 2, Observer: null, load: (app, id) => { loads.push(`${app}:${id}`); return mintMedia(app, id, { fetch: fakeFetch, rpcUrl: 'https://rpc.example' }); } });
  const ids = [10, 11, 12, 13, 14];
  const events = [...ids.map((i) => mint(i)), mint(10, { block: 9999, logIndex: 1 })]; // a duplicate key
  const got = {};
  const el = root();
  const t0 = Date.now();
  renderHome(el, { apps: nftApps, events, media: {}, now: NOW, mintLoader: loader, onMedia: (k, m) => { got[k] = m; } });
  assert.ok(Date.now() - t0 < 200); // drawn without waiting for metadata
  assert.equal(el.byClass('pending').length, 6);
  assert.equal(el.byTag('img').length, 0);
  // release the gated RPC answers one by one; never more than 2 lookups at once
  for (let i = 0; i < 40 && Object.keys(got).length < 5; i++) { await tick(); gate.splice(0).forEach((r) => r()); await tick(); }
  await tick(5);
  assert.ok(peak <= 2, `peak ${peak}`);
  assert.equal(loader.stats().peak <= 2, true);
  assert.deepEqual(loads.sort(), ids.map((i) => `${NFT}:${i}`).sort()); // one lookup per mint, duplicate deduplicated
  const fig = (id) => el.byClass('item').filter((i) => i.textContent.includes(`minted pixels #${id}`)).map((i) => i.byClass('pic')[0]);
  for (const f of fig(10)) assert.equal(f.byTag('img')[0].getAttribute('src'), PNG); // both rows filled from one lookup
  assert.equal(fig(12)[0].byTag('img')[0].getAttribute('src'), PNG);
  assert.ok(fig(13)[0].className.includes('textcard')); // metadata with no image: its text, square
  assert.equal(fig(13)[0].textContent, 'thirteen\nno image here');
  assert.deepEqual(el.byClass('pending').map((p) => p.textContent), []);
  assert.ok(got[`mint:${NFT}:11`]);
  // a redraw reuses the lookups
  const before = loads.length;
  renderHome(root(), { apps: nftApps, events, media: got, now: NOW, mintLoader: loader });
  assert.equal(loads.length, before);
});

test('loader waits for the picture to near view when the page can tell', async () => {
  const observed = [];
  class FakeIO { constructor(cb) { this.cb = cb; } observe(n) { observed.push(n); this.last = n; } unobserve() {} }
  let calls = 0;
  let io;
  const loader = createMintLoader({ load: async () => { calls++; return { src: PNG }; }, Observer: class extends FakeIO { constructor(cb) { super(cb); io = this; } } });
  const el = root();
  renderHome(el, { apps: nftApps, events: [mint(1), mint(2)], media: {}, now: NOW, mintLoader: loader });
  await tick();
  assert.equal(calls, 0);
  assert.equal(observed.length, 2);
  io.cb([{ isIntersecting: true, target: observed[0] }]);
  await tick(); await tick();
  assert.equal(calls, 1);
  assert.equal(observed[0].byTag('img')[0].getAttribute('src'), PNG);
  setMintLoader(null);
});

// ---------- launches and the strip ----------
const L1a = addr('1'); const L1b = addr('2'); const L1c = addr('3'); const L2 = addr('4'); const L3a = addr('5'); const L3b = addr('6');
const launchApps = {
  [L1a]: { name: 'garden', launchNumber: 10, launchBlock: 100, launchTime: NOW - 20 * 86400, launchTx: TXH, siteUrl: 'https://garden.example', previewUrl: 'https://api.imd.fun/artifacts/aa', description: 'grow a plant' },
  [L1b]: { name: 'GardenToken', launchNumber: 10, launchBlock: 101, launchTime: NOW - 20 * 86400, launchTx: TXH, siteUrl: 'https://garden.example/', previewUrl: null, description: null },
  [L1c]: { name: 'GardenVault', launchNumber: 10, launchBlock: 102, launchTime: NOW - 20 * 86400, launchTx: TXH, siteUrl: null },
  [L2]: { name: 'quiz', launchNumber: 11, launchBlock: 200, launchTime: NOW - 10 * 86400, siteUrl: 'https://quiz.example', previewUrl: null, description: 'ask' },
  [L3a]: { name: 'twin-a', launchNumber: 12, launchBlock: 300, launchTime: NOW - 5 * 86400, siteUrl: 'https://a.example' },
  [L3b]: { name: 'twin-b', launchNumber: 12, launchBlock: 301, launchTime: NOW - 5 * 86400, siteUrl: 'https://b.example' },
};
const e = (app, block, ageDays, o = {}) => ({ app, block, logIndex: 0, tx: TXH, time: NOW - ageDays * 86400, event: 'Played', args: {}, person: P, ...o });
const launchEvents = [
  e(L1b, 1001, 1), e(L1c, 1002, 2), e(L1a, 1003, 3), // garden: 3 this week over 3 contracts
  e(L2, 1004, 1), e(L2, 1005, 2), e(L2, 900, 30), e(L2, 901, 30), e(L2, 902, 30), // quiz: 2 this week, 3 older
  e(L1b, 1006, 1, { event: 'Approval' }), e(L1b, 1007, 1, { event: 'Transfer', args: { from: P, to: L2 } }), // hidden: not activity
  e(L3b, 1008, 1),
];

test('one launch row per launchNumber; every contract keeps its events and route', () => {
  const feed = buildFeed(launchApps, launchEvents);
  const launches = feed.filter((i) => i.kind === 'launch');
  assert.equal(launches.length, 3);
  assert.equal(launchGroups(launchApps).length, 3);
  const garden = launches.find((i) => i.launchNumber === 10);
  assert.deepEqual([...garden.contracts].sort(), [L1a, L1b, L1c].sort());
  assert.equal(garden.app, L1a); // site + screenshot lead
  const evs = feed.filter((i) => i.kind === 'event');
  assert.equal(evs.length, visibleEvents(launchEvents).length);
  assert.equal(evs.length, 9);
  const el = root();
  const res = renderHome(el, { apps: launchApps, events: launchEvents, media: {}, now: NOW, mintLoader: null });
  assert.equal(res.launches, 3);
  assert.equal(el.byClass('launch').length, 3);
  assert.equal(el.byClass('item').filter((i) => i.textContent.includes('new app: garden')).length, 1);
  const row = el.byClass('launch').find((i) => i.textContent.includes('new app: garden'));
  const hrefs = row.byTag('a').map((a) => a.getAttribute('href'));
  for (const c of [L1a, L1b, L1c]) assert.ok(hrefs.includes(`#/app/${c}`), c);
  const all = el.byTag('a').map((a) => a.getAttribute('href'));
  for (const ev of visibleEvents(launchEvents)) assert.ok(all.includes(`#/app/${ev.app}`));
});

test('strip: one card per launch+site, ranked by visible activity in the last 7 days', () => {
  const r = rankApps(launchApps, launchEvents, NOW);
  assert.deepEqual(r.map((x) => x.addr), [L1a, L2, L3b, L3a]);
  assert.deepEqual(r.map((x) => x.recent), [3, 2, 1, 0]);
  assert.deepEqual([...r[0].contracts].sort(), [L1a, L1b].sort()); // shared site, one playable card
  const el = root();
  renderHome(el, { apps: launchApps, events: launchEvents, media: {}, now: NOW, mintLoader: null });
  const cards = el.byClass('card');
  assert.equal(cards.length, 4);
  assert.deepEqual(cards.map((c) => c.byClass('name')[0].textContent), ['garden', 'quiz', 'twin-b', 'twin-a']);
  const g = cards[0];
  assert.equal(g.byTag('img')[0].getAttribute('src'), 'https://api.imd.fun/artifacts/aa');
  assert.equal(g.byClass('line')[0].textContent, 'grow a plant');
  assert.ok(g.byTag('a').some((a) => a.textContent === 'open' && a.getAttribute('href') === 'https://garden.example'));
  assert.equal(cards[1].byClass('tile').length, 1); // no screenshot: name tile, never a made-up picture
});

// ---------- the committed snapshot ----------
test('committed snapshot: distinct launches, all events kept, renders', () => {
  const apps = JSON.parse(fs.readFileSync(new URL('../site/apps.json', import.meta.url)));
  const snap = JSON.parse(fs.readFileSync(new URL('../site/events.json', import.meta.url)));
  const launchNumbers = new Set();
  let unnumbered = 0;
  for (const a of Object.values(apps)) { if (Number.isFinite(Number(a.launchNumber)) && a.launchNumber != null) launchNumbers.add(Number(a.launchNumber)); else unnumbered++; }
  const feed = buildFeed(apps, snap.events);
  const launches = feed.filter((i) => i.kind === 'launch');
  assert.equal(launches.length, launchNumbers.size + unnumbered);
  assert.equal(new Set(launches.map((l) => l.launchNumber)).size, launches.length - Math.max(0, unnumbered - 1) );
  assert.equal(feed.length - launches.length, visibleEvents(snap.events).length);
  const el = root();
  const res = renderHome(el, { apps, events: snap.events, media: {}, now: NOW, mintLoader: null });
  assert.equal(res.launches, launches.length);
  const cards = rankApps(apps, snap.events, NOW);
  const keys = cards.map((c) => `${apps[c.addr].launchNumber}|${safeUrl(apps[c.addr].siteUrl).replace(/\/+$/, '').toLowerCase()}`);
  assert.equal(new Set(keys).size, keys.length); // no duplicate playable cards
  console.log(`snapshot: ${Object.keys(apps).length} contracts, ${launches.length} launch rows, ${snap.events.length} events (${visibleEvents(snap.events).length} visible) to block ${snap.toBlock}, ${cards.length} strip cards`);
});

test('style: wishes #BFE3FF, square corners, mint art uncropped', () => {
  const css = fs.readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  assert.match(css, /--wish:\s*#BFE3FF/i);
  assert.match(css, /\.item\.wish\s*\{[^}]*var\(--wish\)/);
  assert.match(css, /border-radius:\s*0/);
  assert.match(css, /\.pic\.mint-pic img\s*\{[^}]*object-fit:\s*contain/);
  assert.doesNotMatch(css, /\.mint-pic img\s*\{[^}]*object-fit:\s*cover/);
  assert.match(css, /\.textcard\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/);
});
