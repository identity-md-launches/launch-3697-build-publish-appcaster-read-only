// Offline, deterministic first-screen regressions. Network/body gates are released
// explicitly: a pending full-history download cannot accidentally pass by being fast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFirstScreen, writeFirstScreen } from '../scripts/first-screen.mjs';
import { runSnapshot } from '../scripts/snapshot.mjs';
import {
  start, buildFeed, rankApps, visibleEvents, renderHome, overlayWritten,
  appsAtCutoff, previewActivity, validFirstScreen, canonical, ZERO,
} from '../site/home.mjs';
import { route, rankPeople, appData, profileData } from '../site/views.mjs';
import { eventTopic } from '../site/codec/abi.mjs';

class Node_ {
  constructor(doc) { this.ownerDocument = doc; this.childNodes = []; }
  appendChild(n) { this.childNodes.push(n); return n; }
  replaceChildren(...ns) { this.childNodes = []; ns.forEach((n) => this.appendChild(n)); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
}
class Text_ extends Node_ {
  constructor(doc, s) { super(doc); this.data = String(s); }
  get textContent() { return this.data; }
}
class Element_ extends Node_ {
  constructor(doc, tag) { super(doc); this.tagName = tag.toUpperCase(); this.className = ''; this.attrs = {}; this.listeners = {}; }
  set innerHTML(_) { throw new Error('chain text must never be parsed as HTML'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k === 'class' ? this.className : this.attrs[k] ?? null; }
  addEventListener(k, f) { (this.listeners[k] ||= []).push(f); }
  click() { for (const f of this.listeners.click || []) f(); }
  all(f, found = []) { for (const n of this.childNodes) if (n instanceof Element_) { if (f(n)) found.push(n); n.all(f, found); } return found; }
  byClass(c) { return this.all((n) => n.className.split(' ').includes(c)); }
  byTag(t) { return this.all((n) => n.tagName === t.toUpperCase()); }
}
function root() {
  const doc = { createElement: (t) => new Element_(doc, t), createTextNode: (s) => new Text_(doc, s) };
  return doc.createElement('main');
}
const gate = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const flush = () => new Promise((r) => setImmediate(r));
const json = (body) => ({ ok: true, json: async () => structuredClone(body) });
const missing = () => ({ ok: false, status: 404 });
const A = '0x' + 'a'.repeat(40); const B = '0x' + 'b'.repeat(40);
const C = '0x' + 'c'.repeat(40); const D = '0x' + 'd'.repeat(40); const E = '0x' + 'e'.repeat(40);
const P = '0x1234567890abcdef1234567890abcdef12345678';
const HASH = '0x' + '7'.repeat(64); const NOW = 1_800_000_000;
const tx = (n) => '0x' + BigInt(n).toString(16).padStart(64, '0');
const ev = (n, extra = {}) => ({ app: A, block: n, logIndex: 0, tx: tx(n), time: NOW - (1000 - n) * 12,
  event: 'Made', person: P, args: { wish: `row ${n}` }, tokenId: null, ...extra });
const apps = {
  [A]: { name: 'wishes', launchNumber: 1, launchBlock: 10, launchTime: NOW - 100000, siteUrl: 'https://wishes.example', templates: {} },
  [C]: { name: 'wishes helper', launchNumber: 1, launchBlock: 11, launchTime: NOW - 100000, siteUrl: null },
  [B]: { name: 'pictures', launchNumber: 2, launchBlock: 20, launchTime: NOW - 90000, siteUrl: 'https://pictures.example' },
  [E]: { name: 'new app', launchNumber: 3, launchBlock: 997, launchTime: NOW - 36, siteUrl: 'https://new.example' },
  [D]: { name: 'after cutoff', launchNumber: 4, launchBlock: 1001, launchTime: NOW + 12, siteUrl: 'https://future.example' },
};
const written = { [A]: { description: 'make a wish', templates: { Made: '{person} made a wish: {wish}' } } };
const mint = ev(999, { app: B, event: 'Transfer', args: { from: ZERO, to: P, tokenId: '7' }, tokenId: '7' });
const snapshot = { fromBlock: 1, toBlock: 1000, blockHash: HASH, toTime: NOW, events: [
  ev(1000, { event: 'Approval' }), mint, ev(998, { app: B }),
  ev(996, { args: { wish: '<script>plain chain text</script>' } }), ev(995, { app: B }),
  ...Array.from({ length: 75 }, (_, i) => ev(900 - i, { app: i % 2 ? A : C })),
  ev(30, { time: NOW - 604801 }), ev(1002), // later event must not enter snapshot views
] };
const media = {
  [`mint:${B}:7`]: { src: 'media/real-mint.webp', text: 'a tall image' },
  [`preview:${A}`]: { src: 'media/real-preview.webp' },
};
const first = buildFirstScreen({ apps, written, snapshot, limit: 5 });
const catalogue = overlayWritten(apps, written);
const atCutoff = appsAtCutoff(catalogue, snapshot.toBlock, NOW);
const cutoffEvents = snapshot.events.filter((e) => e.block <= snapshot.toBlock);
function browser(hash = '#/') {
  const listeners = {};
  // The page measures "x ago" and the 7-day window from the visitor's clock (win.Date.now).
  const win = { location: { hash }, appcaster: { route }, addEventListener: (k, f) => { listeners[k] = f; }, Date: { now: () => NOW * 1000 } };
  win.go = (hash) => { win.location.hash = hash; listeners.hashchange?.(); };
  return win;
}
function fetchFixture(t, { preview = first, history = async () => json(snapshot), appData = apps, mediaData = media, overlay = written } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    if (url === './first-screen.json') return preview == null ? missing() : json(preview);
    if (url === './events.json') return history();
    if (url === './apps.json') return json(appData);
    if (url === './media.json') return json(mediaData);
    if (url === './written.json') return json(overlay);
    return missing();
  });
  return calls;
}
const sentences = (el) => el.byClass('sentence').map((e) => e.textContent);
const cards = (el) => el.byClass('card').map((c) => ({ name: c.byClass('name')[0].textContent, count: c.byClass('label')[0].textContent }));

// The actual deliverable, not only the synthetic fixture, must be consistent.
test('shipped preview: exact real newest feed, complete weekly order, relative pictures, unchanged full bytes', async () => {
  const [source, appsSource, overlaySource, firstSource, mediaSource] = await Promise.all([
    readFile(new URL('../site/events.json', import.meta.url)), readFile(new URL('../site/apps.json', import.meta.url)),
    readFile(new URL('../site/written.json', import.meta.url)), readFile(new URL('../site/first-screen.json', import.meta.url)),
    readFile(new URL('../site/media.json', import.meta.url)),
  ]);
  const snap = JSON.parse(source); const a = JSON.parse(appsSource); const w = JSON.parse(overlaySource);
  const f = JSON.parse(firstSource); const m = JSON.parse(mediaSource);
  assert.ok(firstSource.byteLength < 100000);
  assert.equal(f.fullBytes, source.byteLength);
  assert.equal(f.totalEvents, snap.events.length);
  assert.equal(f.toBlock, snap.toBlock);
  assert.equal(f.blockHash, snap.blockHash);
  assert.deepEqual(f, buildFirstScreen({ apps: a, written: w, snapshot: snap, fullBytes: source.byteLength, cutoffTime: f.asOf }));
  const cat = overlayWritten(a, w); const included = appsAtCutoff(cat, f.toBlock, f.asOf);
  assert.ok(validFirstScreen(f, cat));
  assert.deepEqual(buildFeed(included, f.events).slice(0, f.limit), buildFeed(included, snap.events).slice(0, f.limit));
  assert.deepEqual(rankApps(included, [], f.asOf, previewActivity(f, [], f.asOf)), rankApps(included, snap.events, f.asOf));
  const fullRoot = root(); const previewRoot = root();
  renderHome(fullRoot, { apps: included, events: snap.events, media: m, now: f.asOf, limit: f.limit, mintLoader: null });
  renderHome(previewRoot, { apps: included, events: f.events, media: m, now: f.asOf, limit: f.limit, mintLoader: null,
    activity: previewActivity(f, [], f.asOf), feedItems: buildFeed(included, f.events).slice(0, f.limit), totalItems: f.totalItems });
  assert.deepEqual(sentences(previewRoot), sentences(fullRoot));
  assert.deepEqual(cards(previewRoot), cards(fullRoot));
  assert.deepEqual(previewRoot.byTag('img').map((i) => i.getAttribute('src')), fullRoot.byTag('img').map((i) => i.getAttribute('src')));
  for (const im of previewRoot.byTag('img')) assert.match(im.getAttribute('src'), /^media\//);
  const unique = new Set(snap.events.map((e) => `${e.block}:${e.tx}:${e.logIndex}:${e.app}`));
  assert.equal(unique.size, snap.events.length);
  console.log(`first-screen ${firstSource.byteLength} bytes; full ${source.byteLength} bytes; cutoff ${f.toBlock} ${f.blockHash}; ${f.limit}/${f.totalItems} rows; ${f.totalEvents} events; asOf ${f.asOf}`);
});

test('derivation retains event records, includes launches in order, excludes after-cutoff data and counts every weekly event', () => {
  assert.ok(validFirstScreen(first, catalogue));
  const feed = buildFeed(atCutoff, cutoffEvents);
  assert.deepEqual(buildFeed(atCutoff, first.events).slice(0, 5), feed.slice(0, 5));
  assert.ok(feed.slice(0, 5).some((e) => e.kind === 'launch'));
  assert.ok(!first.events.some((e) => e.block > 1000));
  assert.ok(!Object.keys(atCutoff).includes(D));
  for (const e of first.events) assert.ok(snapshot.events.includes(e), 'records are preserved, not render output');
  const ranked = rankApps(atCutoff, [], NOW, previewActivity(first, [], NOW));
  assert.deepEqual(ranked, rankApps(atCutoff, cutoffEvents, NOW));
  assert.equal(ranked[0].addr, A);
  assert.equal(ranked[0].recent, 76);
  assert.ok(first.events.filter((e) => e.app === A || e.app === C).length < ranked[0].recent);
  // Rolling the window forward removes expiring snapshot events and counts new events once.
  const newer = [ev(1003, { app: B, time: NOW + 604790 })];
  assert.deepEqual(rankApps(atCutoff, [], NOW + 604790, previewActivity(first, newer, NOW + 604790)),
    rankApps(atCutoff, [...cutoffEvents, ...newer], NOW + 604790));
  const shuffled = Object.fromEntries(Object.entries(catalogue).reverse());
  assert.ok(validFirstScreen(first, shuffled), 'object order and JSON whitespace do not stale the cache');
});

test('home paints proper pictures and rows while the full response has not arrived; older link waits for complete history', async (t) => {
  const history = gate();
  const calls = fetchFixture(t, { history: () => history.promise });
  const el = root(); const win = browser();
  const state = await start(el, win);
  assert.equal(state.historyReady, false);
  assert.equal(state.snapTo, 1000);
  assert.equal(state.events.length, first.events.length);
  assert.equal(el.byClass('item').length, 5);
  const newestRows = sentences(el);
  assert.ok(el.byClass('mint')[0].byTag('img').some((i) => i.getAttribute('src') === 'media/real-mint.webp'));
  assert.equal(cards(el)[0].name, 'wishes');
  assert.equal(cards(el)[0].count, '76 this week');
  assert.ok(el.textContent.includes('<script>plain chain text</script>'));
  assert.equal(el.byTag('script').length, 0);
  assert.ok(el.textContent.includes('snapshot to block 1000'));
  assert.ok(!el.textContent.includes('after cutoff'));
  const older = el.byTag('a').find((a) => a.textContent === 'older →');
  assert.ok(older, 'keyboard-accessible anchor to older rows');
  assert.equal(older.getAttribute('href'), '#/?page=2');
  assert.equal(el.byTag('nav')[0].getAttribute('aria-label'), 'home feed pages');
  win.go(older.getAttribute('href'));
  assert.match(el.textContent, /loading full history for these rows and counts/);
  assert.equal(el.byClass('counts').length, 0);
  history.resolve(json(snapshot)); await state.history;
  assert.equal(state.historyReady, true);
  assert.equal(state.events.length, cutoffEvents.length);
  assert.ok(el.byClass('item').length > 0);
  for (const sentence of sentences(el)) assert.ok(!newestRows.includes(sentence), 'older page reaches different rows');
  assert.equal(calls.filter((p) => p === './events.json').length, 1);
  win.go('#/?page=99999');
  assert.ok(el.byClass('item').length > 0, 'home pages clamp to the oldest page');
  assert.ok(el.byTag('a').some((a) => a.textContent === '← newer'));
});

test('app, profile and people routes get full history only; no partial totals masquerade as complete', async (t) => {
  const history = gate(); fetchFixture(t, { history: () => history.promise });
  const el = root(); const win = browser(`#/profile/${P}`);
  let routed = 0;
  win.appcaster.route = (...args) => { routed++; return route(...args); };
  const state = await start(el, win);
  for (const hash of [`#/profile/${P}`, `#/app/${A}`, '#/people']) {
    win.go(hash); assert.match(el.textContent, /loading full history/);
    assert.equal(el.byClass('counts').length, 0);
    assert.equal(el.byClass('people').length, 0);
  }
  assert.equal(routed, 0);
  history.resolve(json(snapshot)); await state.history;
  assert.ok(routed > 0);
  assert.equal(rankPeople(state).reduce((n, p) => n + p.count, 0), visibleEvents(cutoffEvents).length);
  assert.equal(profileData(state, P).did.length, visibleEvents(cutoffEvents).length);
  assert.equal(appData(state, A).events, visibleEvents(cutoffEvents).filter((e) => e.app === A).length);
  assert.equal(el.byClass('counts').length, 1);
  win.go(`#/profile/${P}`); assert.equal(el.byClass('counts').length, 1);
  win.go(`#/app/${A}`); assert.equal(el.byClass('counts').length, 1);
});

test('failed live read keeps snapshot and try again; successful retry before full history merges newer events once', async (t) => {
  const history = gate(); const calls = fetchFixture(t, { history: () => history.promise });
  const el = root(); const win = browser(); let liveCalls = 0;
  const fresh = ev(1003, { time: NOW + 36, args: { wish: 'retry worked' } });
  win.appcaster.live = async (s) => {
    liveCalls++; assert.equal(s.snapTo, 1000);
    if (liveCalls === 1) { s.liveTo = 9000; throw new Error('rpc failed'); }
    assert.equal(s.liveTo, liveCalls === 2 ? undefined : 1003, 'only successful reads commit their cursor');
    return { events: [fresh, fresh, mint], toBlock: 1003 };
  };
  const state = await start(el, win);
  const before = sentences(el);
  assert.equal(state.historyReady, false);
  assert.equal(state.liveTo, undefined);
  assert.match(el.textContent, /live data failed/);
  assert.equal(el.byClass('retry')[0].textContent, 'try again');
  assert.ok(el.byClass('mint').length);
  el.byClass('retry')[0].click(); await flush();
  assert.equal(liveCalls, 2);
  assert.equal(state.events.filter((e) => e.block === 1003).length, 1);
  assert.equal(state.events.filter((e) => e.block === 999).length, 1);
  assert.equal(el.byClass('retry').length, 0);
  assert.match(el.textContent, /retry worked/);
  assert.ok(before.some((s) => sentences(el).includes(s)), 'snapshot content stays');
  const activityBefore = cards(el);
  history.resolve(json(snapshot)); await state.history;
  assert.equal(state.events.filter((e) => e.block === 1003).length, 1);
  assert.equal(state.events.length, cutoffEvents.length + 1);
  assert.deepEqual(cards(el), activityBefore, 'full history must not double-count preview or live activity');
  assert.equal(calls.filter((p) => p === './events.json').length, 1);
  await state.retry();
  assert.equal(state.events.filter((e) => e.block === 1003).length, 1);
  assert.equal(state.status.state, 'live');
});

test('full history failure preserves preview, blocks incomplete counts, and recovers through try again', async (t) => {
  let requests = 0;
  fetchFixture(t, { history: async () => { requests++; return requests === 1 ? missing() : json(snapshot); } });
  const el = root(); const win = browser();
  const state = await start(el, win); await state.history;
  assert.equal(state.historyReady, false);
  assert.equal(state.loaded, true);
  assert.match(el.textContent, /full history failed/);
  assert.ok(el.byClass('mint').length);
  win.go('#/people'); assert.equal(el.byClass('counts').length, 0);
  assert.equal(el.byClass('retry').length, 1);
  el.byClass('retry')[0].click(); await flush(); await state.history;
  assert.equal(requests, 2); assert.equal(state.historyReady, true);
  assert.equal(el.byClass('counts').length, 1);
  assert.equal(el.byClass('retry').length, 0);
});

test('live error survives completion of full history; retry on a completed route keeps old and new rows', async (t) => {
  const history = gate(); fetchFixture(t, { history: () => history.promise });
  const win = browser(); const el = root(); let fail = true;
  win.appcaster.live = async () => { if (fail) throw new Error('offline'); return { events: [ev(1003, { time: NOW + 36 })] }; };
  const state = await start(el, win);
  history.resolve(json(snapshot)); await state.history;
  assert.match(el.textContent, /live data failed/);
  win.go('#/people'); assert.equal(el.byClass('retry').length, 1);
  const total = rankPeople(state).reduce((n, p) => n + p.count, 0);
  fail = false; await state.retry();
  assert.equal(rankPeople(state).reduce((n, p) => n + p.count, 0), total + 1);
  assert.equal(el.byClass('retry').length, 0);
});

test('retry after initial offline load recovers catalogue, media, written text and full history together', async (t) => {
  let online = false; let reads = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!online) return missing();
    if (url === './apps.json') return json(apps);
    if (url === './events.json') { reads++; return json(snapshot); }
    if (url === './media.json') return json(media);
    if (url === './written.json') return json(written);
    return missing();
  });
  const el = root(); const win = browser();
  const state = await start(el, win);
  assert.equal(state.loaded, false);
  assert.equal(el.byClass('retry').length, 1);
  online = true;
  let liveCalls = 0;
  win.appcaster.live = async () => { liveCalls++; return { events: [], toBlock: 1000 }; };
  await state.retry();
  assert.equal(reads, 1); assert.equal(liveCalls, 1);
  assert.equal(state.historyReady, true);
  assert.equal(state.apps[A].description, 'make a wish');
  assert.equal(cards(el)[0].name, 'wishes');
  assert.equal(state.media[`mint:${B}:7`].src, 'media/real-mint.webp');
  assert.equal(el.byClass('retry').length, 0);
});

for (const [label, preview] of [
  ['missing', null], ['previous preview version', { ...first, version: 0 }],
  ['changed catalogue', { ...first, catalogueKey: 'stale' }],
  ['malformed activity', { ...first, activity: { [A]: [[NOW, -1]] } }],
]) test(`${label} first-screen falls back to full snapshot`, async (t) => {
  fetchFixture(t, { preview }); const win = browser(); const state = await start(root(), win);
  assert.equal(state.historyReady, true);
  assert.equal(state.firstScreen ?? null, null);
  assert.equal(state.events.length, cutoffEvents.length);
});

test('previous full snapshot format without toTime uses recorded timestamps and full history', async (t) => {
  const legacy = { ...snapshot }; delete legacy.toTime;
  fetchFixture(t, { preview: null, history: async () => json(legacy) });
  const state = await start(root(), browser());
  assert.equal(state.historyReady, true);
  assert.equal(state.snapTo, 1000);
  assert.equal(state.now, NOW); // the visitor's clock, not the newest recorded event
  const generated = buildFirstScreen({ apps, written, snapshot: legacy, limit: 5 });
  assert.equal(generated.timeBasis, 'latest-recorded');
  assert.ok(validFirstScreen(generated, catalogue));
});

test('legacy bare events array and data/ paths still load; missing optional manifests do not block history', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => url === './data/events.json' ? json(cutoffEvents)
    : url === './data/apps.json' ? json(apps) : missing());
  const state = await start(root(), browser());
  assert.equal(state.historyReady, true);
  assert.equal(state.snapTo, null, 'legacy data must not invent block coverage');
  assert.equal(state.events.length, cutoffEvents.length);
});

function streamedSnapshot(snap) {
  const text = JSON.stringify(snap); const split = text.indexOf('"events":');
  let controller;
  const response = new Response(new ReadableStream({ start(c) { controller = c; } }));
  const send = (s) => controller.enqueue(new TextEncoder().encode(s));
  return { response, prefix: () => send(text.slice(0, split)),
    finish: () => { send(text.slice(split)); controller.close(); },
    // Include the events property to make leading metadata parseable early.
    header: () => send(text.slice(0, split + '"events":'.length)),
    finishAfterHeader: () => { send(text.slice(split + '"events":'.length)); controller.close(); } };
}

test('valid streaming metadata permits preview before the 33MB-style body finishes (one download)', async (t) => {
  const stream = streamedSnapshot(snapshot); stream.header();
  const calls = fetchFixture(t, { history: async () => stream.response });
  const el = root(); const state = await start(el, browser());
  assert.equal(state.historyReady, false); assert.ok(el.byClass('mint').length);
  stream.finishAfterHeader(); await state.history;
  assert.equal(state.historyReady, true);
  assert.equal(calls.filter((p) => p === './events.json').length, 1);
});

test('stale cutoff is rejected from streaming header before the full events array arrives', async (t) => {
  const current = { ...snapshot, toBlock: 1004, blockHash: '0x' + '8'.repeat(64), toTime: NOW + 48 };
  const stream = streamedSnapshot(current); stream.header();
  fetchFixture(t, { history: async () => stream.response });
  const win = browser(); const el = root();
  let finished = false; const starting = start(el, win).then((s) => { finished = true; return s; });
  await flush();
  assert.equal(finished, false);
  assert.equal(win.appcaster.state.loaded, false);
  assert.equal(win.appcaster.state.historyReady, false);
  stream.finishAfterHeader(); const state = await starting;
  assert.equal(state.snapTo, 1004); assert.equal(state.historyReady, true);
  assert.equal(state.events.length, snapshot.events.length);
  assert.ok(el.textContent.includes('after cutoff'), 'new snapshot includes launches up to its own cutoff');
});

test('late stale header invalidates preview and in-flight live data; rereads from the authoritative cutoff', async (t) => {
  const current = { ...snapshot, toBlock: 1004, blockHash: '0x' + '8'.repeat(64), toTime: NOW + 48 };
  const stream = streamedSnapshot(current);
  fetchFixture(t, { history: async () => stream.response });
  const win = browser(); const el = root(); const liveGate = gate(); const cutoffs = [];
  win.appcaster.live = async (s) => {
    cutoffs.push(s.snapTo);
    if (cutoffs.length === 1) return liveGate.promise;
    return { events: [ev(1005, { time: NOW + 60, args: { wish: 'fresh cutoff' } })], toBlock: 1005 };
  };
  const starting = start(el, win); await flush();
  assert.ok(el.byClass('mint').length);
  stream.header(); await flush();
  assert.equal(win.appcaster.state.loaded, false);
  assert.equal(el.byClass('item').length, 0, 'stale preview is no longer shown');
  stream.finishAfterHeader(); await win.appcaster.state.history;
  liveGate.resolve({ events: [ev(9000, { args: { wish: 'stale live result' } })], toBlock: 9000 });
  const state = await starting; await flush();
  assert.deepEqual(cutoffs, [1000, 1004]);
  assert.ok(!state.events.some((e) => e.block === 9000));
  assert.equal(state.events.filter((e) => e.block === 1005).length, 1);
  assert.equal(state.liveTo, 1005);
  assert.ok(!el.textContent.includes('stale live result'));
});

test('same-cutoff corrected full content is authoritative, without retaining stray preview rows', async (t) => {
  const corrected = { ...snapshot, events: snapshot.events.filter((e) => e.block !== 998) };
  const history = gate(); fetchFixture(t, { history: () => history.promise });
  const state = await start(root(), browser());
  assert.ok(state.events.some((e) => e.block === 998));
  history.resolve(json(corrected)); await state.history;
  assert.ok(!state.events.some((e) => e.block === 998));
  assert.equal(state.events.length, cutoffEvents.length - 1);
});

const SCRATCH = fileURLToPath(new URL('../test/scratch/', import.meta.url));
async function scratch() { await mkdir(SCRATCH, { recursive: true }); return mkdtemp(path.join(SCRATCH, 'first-screen-')); }

test('standalone derivation writes only companion and leaves complete snapshot bytes untouched', async () => {
  const dir = await scratch(); const eventsFile = path.join(dir, 'events.json'); const appsFile = path.join(dir, 'apps.json');
  const writtenFile = path.join(dir, 'written.json'); const outFile = path.join(dir, 'first-screen.json');
  const bytes = JSON.stringify(snapshot, null, 2) + '\n';
  await Promise.all([writeFile(eventsFile, bytes), writeFile(appsFile, JSON.stringify(apps)), writeFile(writtenFile, JSON.stringify(written))]);
  const output = await writeFirstScreen({ eventsFile, appsFile, writtenFile, outFile, limit: 5 });
  assert.equal(await readFile(eventsFile, 'utf8'), bytes);
  assert.equal(output.fullBytes, Buffer.byteLength(bytes));
  assert.equal(output.bytes, (await readFile(outFile)).byteLength);
  assert.deepEqual(JSON.parse(await readFile(outFile, 'utf8')), { ...first, fullBytes: Buffer.byteLength(bytes) });
});

test('snapshot builder emits a companion at the same confirmed cutoff and preserves every historical row; failed scan keeps both consistent', async () => {
  const dir = await scratch(); const appsFile = path.join(dir, 'apps.json'); const abisFile = path.join(dir, 'abis.json');
  const outFile = path.join(dir, 'events.json'); const firstFile = path.join(dir, 'first-screen.json');
  const event = { type: 'event', name: 'Made', anonymous: false, inputs: [] };
  await Promise.all([writeFile(appsFile, JSON.stringify({ [A]: { name: 'app', launchBlock: 1 } })),
    writeFile(abisFile, JSON.stringify({ [A]: [event] }))]);
  const logs = Array.from({ length: 70 }, (_, i) => ({ address: A, blockNumber: '0x' + (i + 1).toString(16), logIndex: '0x0',
    transactionHash: tx(i + 1), topics: [eventTopic(event)], data: '0x', removed: false }));
  let fail = false;
  const rpc = async (_url, init) => {
    if (fail) throw new Error('RPC unavailable');
    const req = JSON.parse(init.body);
    if (req.method === 'eth_getLogs') return json({ id: req.id, result: logs });
    assert.equal(req.method, 'eth_getBlockByNumber');
    const n = req.params[0] === 'finalized' ? 200 : parseInt(req.params[0], 16);
    return json({ id: req.id, result: { number: '0x' + n.toString(16), timestamp: '0x' + (NOW - 200 + n).toString(16), hash: HASH } });
  };
  const options = { appsFile, abisFile, outFile, fetch: rpc, log: () => {}, readOptions: { retries: 0, retryDelayMs: 0 } };
  const result = await runSnapshot(options);
  assert.equal(result.status, 'complete');
  const source = await readFile(outFile, 'utf8'); const full = JSON.parse(source);
  const preview = JSON.parse(await readFile(firstFile, 'utf8'));
  assert.equal(full.events.length, 70); assert.equal(preview.events.length, 50);
  assert.equal(full.toTime, NOW); assert.equal(preview.asOf, NOW);
  assert.equal(full.toBlock, preview.toBlock); assert.equal(full.blockHash, preview.blockHash);
  assert.equal(result.firstScreenBytes, (await readFile(firstFile)).byteLength);
  assert.deepEqual(preview.events, full.events.slice(0, 50));
  fail = true;
  const kept = await runSnapshot(options);
  assert.equal(kept.status, 'kept');
  assert.equal(await readFile(outFile, 'utf8'), source);
  assert.equal(canonical(JSON.parse(await readFile(firstFile, 'utf8'))), canonical(preview));
});
