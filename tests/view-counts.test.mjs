// node --test tests/view-counts.test.mjs  (no dependencies; tiny DOM shim below)
// Event counts, attribution and history paging on the app, profile and people pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  route, parseRoute, rankPeople, profileData, appData, attributedPerson, makerOf, pageOf,
  PAGE, GROUP_ROWS, GROUP_PAGE, KNOWN_MAKER,
} from '../site/views.mjs';
import { visibleEvents, buildFeed, feedItem, shortAddr, overlayWritten } from '../site/home.mjs';
import { ENS_REGISTRY, SEL_RESOLVER, SEL_NAME, SEL_ADDR, namehash, reverseNode, resolveNames, clearCache } from '../site/ens.mjs';

// ---------- DOM shim ----------
class Node_ {
  constructor(doc) { this.ownerDocument = doc; this.childNodes = []; this.parentNode = null; }
  appendChild(c) { c.parentNode = this; this.childNodes.push(c); return c; }
  replaceChildren(...cs) { this.childNodes = []; cs.forEach((c) => this.appendChild(c)); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
}
class Text_ extends Node_ { constructor(doc, t) { super(doc); this.data = String(t); } get textContent() { return this.data; } }
class El_ extends Node_ {
  constructor(doc, tag) { super(doc); this.tagName = tag.toUpperCase(); this.attrs = {}; this.listeners = {}; this.className = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k === 'class' ? this.className : (this.attrs[k] ?? null); }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  click() { (this.listeners.click || []).forEach((f) => f()); }
  all(pred, out = []) { for (const c of this.childNodes) if (c instanceof El_) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
  byClass(c) { return this.all((e) => e.className.split(' ').includes(c)); }
  byTag(t) { return this.all((e) => e.tagName === t.toUpperCase()); }
}
const makeDoc = () => { const d = { title: '', createElement: (t) => new El_(d, t), createTextNode: (t) => new Text_(d, t) }; return d; };
const root = () => makeDoc().createElement('main');
const hrefs = (el) => el.byTag('a').map((a) => a.getAttribute('href'));
const pagerLinks = (el) => Object.fromEntries(el.byClass('pager')[0].byTag('a').map((a) => [a.textContent, a.getAttribute('href')]));
const noElementsFromChainText = (el) => el.all((e) => /^(SCRIPT|B|I|IFRAME)$/.test(e.tagName)).length === 0;

// ---------- fixture ----------
const W = (c) => '0x' + c.repeat(40);
const A = W('a'); // changeme: busy app, more events than one page
const B = W('b'); // mintr: NFT mints
const C = W('c'); // relay: an app whose events name app A as their first address
const F = W('f'); // fivewords
const X = W('e'); // "Changeme2": maker field set, but not one of the two named apps
const P = '0x1234567890abcdef1234567890abcdef12345678';
const Q = W('9');
const M = W('7'); // reverse says mallory.eth, forward points elsewhere
const ZERO = W('0');
const NOW = 1_800_000_000;
const tx = (n) => '0x' + n.toString(16).padStart(64, '0');
const apps = {
  [A]: { name: 'Changeme', launchNumber: 1, launchBlock: 100, launchTime: NOW - 90000, launchTx: tx(1), siteUrl: 'https://changeme.example',
    sourceRepoUrl: 'https://github.com/x/changeme', description: 'make a wish', maker: KNOWN_MAKER,
    templates: { Contributed: '{contributor} made a wish: {wish}' } },
  [B]: { name: 'mintr', launchNumber: 2, launchBlock: 200, launchTime: NOW - 80000, launchTx: tx(2), siteUrl: 'https://mintr.example', templates: {} },
  [C]: { name: 'relay', launchNumber: 3, launchBlock: 300, launchTime: NOW - 70000, launchTx: tx(3), templates: {} },
  [F]: { name: 'FiveWords', launchNumber: 4, launchBlock: 400, launchTime: NOW - 60000, launchTx: tx(4), maker: KNOWN_MAKER, templates: {} },
  [X]: { name: 'Changeme2', launchNumber: 5, launchBlock: 500, launchTime: NOW - 50000, launchTx: tx(5), maker: KNOWN_MAKER, templates: {} },
};
let n = 0;
const ev = (o) => { n++; return { app: A, block: 1000 + n, logIndex: 0, tx: tx(1000 + n), time: NOW - 10000 + n, event: 'Contributed', args: {}, person: P, tokenId: null, ...o }; };
const events = [];
// A: 120 wishes, P made 70 of them, Q 50; one wish carries markup that must stay text
for (let i = 0; i < 120; i++) {
  const who = i % 12 < 7 ? P : Q;
  events.push(ev({ person: who, args: { contributor: who, wish: i === 3 ? '<script>alert(1)</script>' : `wish ${i}` } }));
}
// B: P mints #1..#3 (the recipient is the person), a later transfer and an approval stay hidden
for (let i = 1; i <= 3; i++) events.push(ev({ app: B, event: 'Transfer', args: { from: ZERO, to: P, tokenId: String(i) }, tokenId: String(i), person: P }));
events.push(ev({ app: B, event: 'Transfer', args: { from: P, to: Q, tokenId: '1' }, tokenId: '1', person: P }));
events.push(ev({ app: B, event: 'Approval', args: { owner: P, spender: Q }, person: P }));
// C: first address field is app A itself -> A is the person
events.push(ev({ app: C, event: 'Forwarded', args: { target: A, n: '1' }, person: A }));
events.push(ev({ app: C, event: 'Forwarded', args: { target: A, n: '2' }, person: A }));
// C: an event with no address field -> the person is the app C (as chain.mjs records it)
events.push(ev({ app: C, event: 'Ticked', args: { n: '3' }, person: C }));
// ... and one recorded with no person at all -> also the app
events.push(ev({ app: C, event: 'Ticked', args: { n: '4' }, person: null }));
// M plays fivewords once; X has one event by Q
events.push(ev({ app: F, event: 'Played', args: { player: M, words: 'one two three four five' }, person: M }));
events.push(ev({ app: X, event: 'Poked', args: { who: Q }, person: Q }));
const media = { [`mint:${B}:2`]: { src: 'media/b-2.png', text: null } };
const state = (o = {}) => ({ apps, events, media, names: { [P]: 'alice.eth' }, now: NOW,
  status: { state: 'snapshot', text: 'snapshot to block 2000' }, ...o });

const VISIBLE = visibleEvents(events).length; // 120 + 3 mints + 4 on C + 1 + 1
test('fixture: visible events exclude approvals and non-mint transfers', () => {
  assert.equal(VISIBLE, 129);
});

// ---------- attribution ----------

test('attribution: recorded person, mint recipient, an app as person, else the app', () => {
  const vis = visibleEvents(events);
  const mint = vis.find((e) => e.app === B);
  assert.equal(attributedPerson(mint), P);
  const fwd = vis.find((e) => e.event === 'Forwarded');
  assert.equal(attributedPerson(fwd), A);
  const ticks = vis.filter((e) => e.event === 'Ticked');
  assert.deepEqual(ticks.map(attributedPerson), [C, C]);
});

test('ranking equals an independent count of attributed visible events, and the feed links the same person', () => {
  const expected = new Map();
  for (const e of visibleEvents(events)) {
    const p = String(e.person || e.app).toLowerCase(); // the feed's own rule (home.mjs feedItem)
    expected.set(p, (expected.get(p) || 0) + 1);
  }
  const ranked = rankPeople(state());
  assert.deepEqual(new Map(ranked.map((r) => [r.addr, r.count])), expected);
  assert.equal(ranked.reduce((s, r) => s + r.count, 0), VISIBLE);
  // ranked by count, ties broken by newest block
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].count >= ranked[i].count);
  assert.deepEqual(ranked.slice(0, 2).map((r) => [r.addr, r.count, r.mints]), [[P, 73, 3], [Q, 51, 0]]);
  assert.ok(ranked.find((r) => r.addr === A).isApp); // app A is ranked as the person of C's Forwarded
  assert.equal(ranked.find((r) => r.addr === C).count, 2);
  // the profile button of every feed row points at the ranked person
  const doc = makeDoc();
  const fromFeed = new Map();
  for (const it of buildFeed(apps, events).filter((i) => i.kind === 'event')) {
    const row = feedItem(doc, it, apps, media, null, NOW);
    const prof = row.byTag('a').map((a) => a.getAttribute('href')).filter((x) => x.startsWith('#/profile/'));
    assert.equal(prof.length, 1);
    const p = prof[0].slice('#/profile/'.length);
    fromFeed.set(p, (fromFeed.get(p) || 0) + 1);
  }
  assert.deepEqual(fromFeed, expected);
  // every profile counts exactly its ranked events
  for (const r of ranked) assert.equal(profileData(state(), r.addr).did.length, r.count, r.addr);
});

// ---------- app page ----------

test('app with more events than one page: counts, paging, deep links', () => {
  const d = appData(state(), A);
  assert.equal(d.events, 120);
  assert.equal(d.launches, 1); // the launch row is separate, not an event
  assert.equal(d.feed.length, 121);
  assert.equal(d.people, 2);
  assert.equal(PAGE, 50);

  const el = root();
  assert.equal(route(`#/app/${A}`, el, state()), true);
  assert.ok(el.byClass('counts')[0].textContent.includes('launch #1 · 120 events · 2 people'));
  assert.equal(el.byClass('item').length, PAGE); // never all 121 at once
  assert.ok(el.byClass('item')[0].textContent.includes('wish 119'));
  assert.ok(el.textContent.includes('rows 1–50 of 121 · page 1 of 3'));
  assert.deepEqual(pagerLinks(el), { 'older →': `#/app/${A}?page=2`, oldest: `#/app/${A}?page=3` });
  assert.equal(el.byClass('pager').length, 2); // above and below the list
  // every row keeps its links: person, app, site, tx
  const first = el.byClass('item')[0];
  assert.deepEqual(hrefs(first).filter((x) => x.startsWith('#/profile/') || x.startsWith('https://etherscan.io/tx/')).length, 2);
  assert.ok(hrefs(first).includes('https://changeme.example'));

  const el2 = root();
  route(`#/app/${A}?page=2`, el2, state());
  assert.equal(el2.byClass('item').length, PAGE);
  assert.ok(el2.byClass('item')[0].textContent.includes('wish 69'));
  assert.deepEqual(pagerLinks(el2), { newest: `#/app/${A}`, '← newer': `#/app/${A}`, 'older →': `#/app/${A}?page=3`, oldest: `#/app/${A}?page=3` });
  assert.equal(el2.byClass('items')[0].getAttribute('start'), '51');

  const el3 = root();
  const r3 = route(`#/app/${A}?page=3`, el3, state());
  assert.equal(r3, true);
  const items3 = el3.byClass('item');
  assert.equal(items3.length, 21);
  assert.ok(items3[20].className.includes('launch')); // the oldest row is the launch announcement
  assert.ok(items3[20].textContent.includes('new app: Changeme'));
  assert.ok(items3.some((i) => i.textContent.includes('made a wish: <script>alert(1)</script>')));
  assert.ok(noElementsFromChainText(el3));
  assert.ok(el3.textContent.includes('rows 101–121 of 121 · page 3 of 3'));

  // past the end clamps to the last page; a bad number is page 1
  const el4 = root();
  route(`#/app/${A}?page=99`, el4, state());
  assert.equal(el4.byClass('item').length, 21);
  const el5 = root();
  route(`#/app/${A}?page=abc`, el5, state());
  assert.equal(el5.byClass('item').length, PAGE);
});

test('app pages: a small app has no pager, mint picture kept, launch not counted', () => {
  const el = root();
  route(`#/app/${B}`, el, state());
  assert.equal(el.byClass('pager').length, 0);
  assert.ok(el.byClass('counts')[0].textContent.includes('3 events · 3 mints · 1 person'));
  assert.equal(el.byClass('item').length, 4); // 3 mints + launch
  const mint2 = el.byClass('mint').find((m) => m.textContent.includes('#2'));
  assert.equal(mint2.byClass('pic')[0].byTag('img')[0].getAttribute('src'), 'media/b-2.png');
  assert.ok(mint2.textContent.includes('alice.eth minted mintr #2'));
  // relay: an app as first-address person plus itself for address-less events
  const d = appData(state(), C);
  assert.equal(d.events, 4);
  assert.equal(d.people, 2); // A and C
});

// ---------- maker credit ----------

test('maker credit only for changeme and fivewords', () => {
  assert.equal(makerOf(apps[A]), KNOWN_MAKER);
  assert.equal(makerOf(apps[F]), KNOWN_MAKER);
  assert.equal(makerOf(apps[X]), null); // maker field set, but not one of the two
  assert.equal(makerOf(apps[B]), null);
  assert.equal(makerOf({ name: 'changeme', maker: P }), null); // a different maker is not trusted
  for (const [a, credited] of [[A, true], [F, true], [X, false], [B, false]]) {
    const el = root();
    route(`#/app/${a}`, el, state());
    assert.equal(el.byClass('maker').length, credited ? 1 : 0, a);
    if (credited) assert.ok(hrefs(el.byClass('maker')[0]).includes(`#/profile/${KNOWN_MAKER}`));
  }
  const pd = profileData(state(), KNOWN_MAKER);
  assert.deepEqual(pd.made.sort(), [A, F].sort());
  assert.equal(pd.did.length, 0);
  const el = root();
  route(`#/profile/${KNOWN_MAKER}`, el, state());
  assert.ok(el.byClass('counts')[0].textContent.startsWith('made 2 apps · 0 events'));
  assert.ok(el.textContent.includes('new app: Changeme') && el.textContent.includes('new app: FiveWords'));
  assert.ok(!el.textContent.includes('new app: Changeme2'));
});

// ---------- profile ----------

test('multi-app profile: groups by app, counts, previews and full history paging', () => {
  const pd = profileData(state(), P);
  assert.deepEqual(pd.groups.map((g) => [g.app, g.count]), [[A, 70], [B, 3]]);
  assert.equal(pd.did.length, 73);

  const el = root();
  route(`#/profile/${P}`, el, state());
  assert.equal(el.byClass('title')[0].textContent, 'alice.eth');
  assert.ok(el.byClass('counts')[0].textContent.includes('73 events · 3 mints · in 2 apps'));
  const groups = el.byClass('group');
  assert.equal(groups.length, 2);
  assert.equal(groups[0].byClass('item').length, GROUP_ROWS);
  assert.ok(groups[0].textContent.includes('70 events'));
  const more = groups[0].byClass('more')[0];
  assert.equal(more.getAttribute('href'), `#/profile/${P}?app=${A}`);
  assert.ok(more.textContent.includes('all 70'));
  assert.equal(groups[1].byClass('item').length, 3);
  assert.equal(groups[1].byClass('more').length, 0);
  assert.equal(el.byClass('pager').length, 0);
  assert.ok(!el.textContent.includes('new app:')); // P made nothing: no launch rows

  const el2 = root();
  const r2 = route(more.getAttribute('href'), el2, state());
  assert.equal(r2, true);
  assert.equal(el2.byClass('item').length, PAGE);
  assert.ok(el2.textContent.includes('rows 1–50 of 70 · page 1 of 2'));
  assert.deepEqual(pagerLinks(el2), { 'older →': `#/profile/${P}?app=${A}&page=2`, oldest: `#/profile/${P}?app=${A}&page=2` });
  assert.ok(hrefs(el2).includes(`#/profile/${P}`)); // back to all apps
  assert.ok(el2.byClass('item').every((i) => !i.textContent.includes(shortAddr(Q))));
  const el3 = root();
  route(`#/profile/${P}?app=${A}&page=2`, el3, state());
  assert.equal(el3.byClass('item').length, 20);
  // an app the person never touched
  const el4 = root();
  route(`#/profile/${P}?app=${C}`, el4, state());
  assert.equal(el4.byClass('item').length, 0);
  assert.ok(el4.textContent.includes('nothing in relay'));
});

test('profile of an app that is an attributed person', () => {
  const pd = profileData(state(), A);
  assert.equal(pd.isApp, true);
  assert.deepEqual(pd.groups.map((g) => [g.app, g.count]), [[C, 2]]);
  const el = root();
  route(`#/profile/${A}`, el, state());
  assert.ok(el.textContent.includes('this address is the app Changeme'));
  assert.ok(hrefs(el).includes(`#/app/${A}`));
  assert.equal(el.byClass('item').length, 2);
  // C's own address-less events are C's
  const pc = profileData(state(), C);
  assert.deepEqual(pc.groups.map((g) => [g.app, g.count]), [[C, 2]]);
});

test('profile overview pages its app groups', () => {
  const many = {};
  const evs = [];
  for (let i = 0; i < GROUP_PAGE + 5; i++) {
    const a = '0x' + i.toString(16).padStart(40, '0').replace(/^0/, '1');
    many[a] = { name: `app${i}`, launchBlock: i, templates: {} };
    evs.push({ app: a, block: 10 + i, logIndex: 0, tx: tx(i + 1), time: NOW, event: 'Hit', args: {}, person: Q });
  }
  const el = root();
  const r = route(`#/profile/${Q}`, el, { apps: many, events: evs, now: NOW });
  assert.equal(r, true);
  assert.equal(el.byClass('group').length, GROUP_PAGE);
  assert.ok(el.textContent.includes(`apps 1–${GROUP_PAGE} of ${GROUP_PAGE + 5}`));
  const el2 = root();
  route(`#/profile/${Q}?page=2`, el2, { apps: many, events: evs, now: NOW });
  assert.equal(el2.byClass('group').length, 5);
});

// ---------- people ----------

test('people: paged ranking with continuing ranks', () => {
  const evs = [];
  for (let i = 0; i < 120; i++) {
    const p = '0x' + (i + 1).toString(16).padStart(40, '0');
    for (let k = 0; k <= i % 7; k++) evs.push({ app: A, block: 5000 + i * 10 + k, logIndex: 0, tx: tx(5000 + i * 10 + k), time: NOW, event: 'Contributed', args: {}, person: p });
  }
  const s = { apps, events: evs, now: NOW };
  const ranked = rankPeople(s);
  assert.equal(ranked.length, 120);
  const el = root();
  const res = route('#/people', el, s);
  assert.equal(res, true);
  assert.equal(el.byClass('person').length, PAGE);
  assert.ok(el.byClass('counts')[0].textContent.includes(`120 addresses · ${evs.length} events`));
  assert.deepEqual(pagerLinks(el), { 'lower →': '#/people?page=2', bottom: '#/people?page=3' });
  const el2 = root();
  route('#/people?page=2', el2, s);
  const rows = el2.byClass('person');
  assert.equal(rows.length, PAGE);
  assert.equal(rows[0].byClass('rank')[0].textContent, '51');
  assert.ok(hrefs(rows[0]).includes(`#/profile/${ranked[50].addr}`));
  const el3 = root();
  route('#/people?page=3', el3, s);
  assert.equal(el3.byClass('person').length, 20);
  assert.equal(el3.byClass('person')[19].byClass('rank')[0].textContent, '120');
  assert.deepEqual(pageOf(120, 3), { pageNo: 3, pages: 3, start: 100, end: 120, total: 120 });
});

test('people page names the app when an app is the attributed person', () => {
  const el = root();
  route('#/people', el, state());
  const rowA = el.byClass('person').find((r) => hrefs(r).includes(`#/profile/${A}`));
  assert.ok(rowA.textContent.includes('app: Changeme'));
  assert.ok(rowA.textContent.includes(shortAddr(A))); // identified by its address, not a guessed name
  assert.ok(rowA.textContent.includes('2 events'));
});

// ---------- ENS ----------

function ensStub({ reverse, forward }) {
  const RESOLVER = W('3');
  const byNode = new Map();
  for (const a of Object.keys(reverse)) byNode.set(reverseNode(a), { kind: 'rev', a });
  for (const nm of Object.keys(forward)) byNode.set(namehash(nm), { kind: 'fwd', n: nm });
  const word = (h) => h.replace(/^0x/, '').padStart(64, '0');
  const str = (s) => { const d = Buffer.from(s).toString('hex'); return '0x' + word('20') + word(Buffer.byteLength(s).toString(16)) + d.padEnd(Math.ceil(d.length / 64) * 64 || 64, '0'); };
  return async (_url, opts) => {
    const body = JSON.parse(opts.body);
    const [{ to, data }] = body.params;
    const sel = data.slice(0, 10); const node = '0x' + data.slice(10);
    const rec = byNode.get(node);
    const reply = (result) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: body.id, result }) });
    if (to === ENS_REGISTRY && sel === SEL_RESOLVER) return reply('0x' + word(rec ? RESOLVER : '0'));
    if (to === RESOLVER && sel === SEL_NAME) return reply(str(rec?.kind === 'rev' ? reverse[rec.a] : ''));
    if (to === RESOLVER && sel === SEL_ADDR) return reply('0x' + word(rec?.kind === 'fwd' ? forward[rec.n] : '0'));
    throw new Error('unexpected call');
  };
}

test('ENS forward mismatch: shortened address on people and profile; verified name shown', async () => {
  clearCache();
  const fetch = ensStub({
    reverse: { [P]: 'alice.eth', [M]: 'mallory.eth' },
    forward: { 'alice.eth': P, 'mallory.eth': Q }, // mallory.eth forward points at someone else
  });
  const names = await resolveNames([P, M], { rpcUrl: 'https://rpc.example', fetch });
  assert.deepEqual(names, { [P]: 'alice.eth' });
  const s = state({ names });
  const el = root();
  route('#/people', el, s);
  const rowM = el.byClass('person').find((r) => hrefs(r).includes(`#/profile/${M}`));
  assert.ok(rowM.textContent.includes(shortAddr(M)));
  assert.ok(!el.textContent.includes('mallory'));
  assert.ok(el.textContent.includes('alice.eth'));
  const el2 = root();
  route(`#/profile/${M}`, el2, s);
  assert.equal(el2.byClass('title')[0].textContent, shortAddr(M));
  assert.ok(!el2.textContent.includes('mallory'));
  const el3 = root();
  route(`#/app/${F}`, el3, s);
  assert.ok(!el3.textContent.includes('mallory'));
});

// ---------- retry ----------

test('try again on every route and every page of it', () => {
  const routes = [
    `#/app/${A}`, `#/app/${A}?page=2`, `#/app/${A}?page=3`, `#/app/${W('d')}`,
    `#/profile/${P}`, `#/profile/${P}?app=${A}`, `#/profile/${P}?app=${A}&page=2`, `#/profile/${A}`, `#/profile/${W('d')}`,
    '#/people', '#/people?page=2', '#/app/0x12', '#/profile/nope',
  ];
  for (const hsh of routes) {
    let calls = 0;
    const el = root();
    assert.equal(route(hsh, el, state({ status: { state: 'error', text: 'live data failed · showing the snapshot' }, retry: () => { calls++; } })), true, hsh);
    const b = el.byClass('retry');
    assert.equal(b.length, 1, hsh);
    assert.equal(b[0].textContent, 'try again');
    b[0].click();
    assert.equal(calls, 1, hsh);
    // no retry button while the snapshot or live data is fine
    const ok = root();
    route(hsh, ok, state());
    assert.equal(ok.byClass('retry').length, 0, hsh);
  }
});

test('parseRoute keeps paging in the hash', () => {
  assert.deepEqual(parseRoute(`#/app/${A}?page=2`), { page: 'app', addr: A, pageNo: 2 });
  assert.deepEqual(parseRoute(`#/profile/${P}?app=${A.toUpperCase().replace('0X', '0x')}`), { page: 'profile', addr: P, pageNo: 1, app: A });
  assert.deepEqual(parseRoute(`#/profile/${P}?app=<x>`), { page: 'profile', addr: P, pageNo: 1 });
  assert.deepEqual(parseRoute('#/people?page=-1'), { page: 'people', pageNo: 1 });
});

// ---------- the real snapshot ----------

test('real snapshot: ranking adds up to the visible events, pages draw one page', (t) => {
  let snap; let catalogue; let written = null;
  try {
    snap = JSON.parse(readFileSync(new URL('../site/events.json', import.meta.url)));
    catalogue = JSON.parse(readFileSync(new URL('../site/apps.json', import.meta.url)));
  } catch { t.skip('no snapshot in this checkout'); return; }
  try { written = JSON.parse(readFileSync(new URL('../site/written.json', import.meta.url))); } catch { /* optional */ }
  const s = { apps: overlayWritten(catalogue, written), events: snap.events || [], now: NOW };
  const vis = visibleEvents(s.events).length;
  const ranked = rankPeople(s);
  assert.equal(ranked.reduce((x, r) => x + r.count, 0), vis);
  const el = root();
  const res = route('#/people', el, s);
  assert.ok(el.byClass('person').length <= PAGE);
  const busiest = Object.keys(s.apps).map((a) => [a, appData(s, a).feed.length]).sort((x, y) => y[1] - x[1])[0];
  const ela = root();
  const ra = route(`#/app/${busiest[0]}`, ela, s);
  assert.ok(ela.byClass('item').length <= PAGE);
  if (ranked.length) {
    const top = ranked[0];
    assert.equal(profileData(s, top.addr).did.length, top.count);
  }
  const makers = Object.values(s.apps).filter((a) => makerOf(a)).map((a) => a.name);
  assert.ok(makers.length <= 2);
  t.diagnostic(`snapshot to block ${snap.toBlock}: ${s.events.length} events, ${vis} visible, ${Object.keys(s.apps).length} apps`);
  t.diagnostic(`people: ${res && ranked.length} ranked, ${ranked.filter((r) => r.isApp).length} of them apps; top ${shortAddr(ranked[0]?.addr)} with ${ranked[0]?.count}`);
  t.diagnostic(`busiest app ${busiest[0]}: ${busiest[1]} rows, ${ra && ela.byClass('item').length} drawn on page 1`);
  t.diagnostic(`maker credit: ${makers.join(', ')}`);
});
