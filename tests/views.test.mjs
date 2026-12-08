// node --test tests/views.test.mjs  (no dependencies; tiny DOM shim below)
import test from 'node:test';
import assert from 'node:assert/strict';
import { route, register, parseRoute, rankPeople, profileData, renderApp } from '../site/views.mjs';
import { start, overlayWritten, shortAddr } from '../site/home.mjs';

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

const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const P = '0x1234567890abcdef1234567890abcdef12345678';
const Q = '0x' + '9'.repeat(40);
const MAKER = '0xb9aae5df8205c0393e58782cd437bdeb94f1421d';
const ZERO = '0x' + '0'.repeat(40);
const TXH = '0x' + '1'.repeat(64);
const NOW = 1_800_000_000;
const apps = {
  [A]: { name: 'changeme', launchNumber: 1, launchBlock: 100, launchTime: NOW - 9000, launchTx: TXH, siteUrl: 'https://changeme.example',
    sourceRepoUrl: 'https://github.com/x/changeme', previewUrl: null, description: 'make a wish', maker: MAKER,
    templates: { Contributed: '{contributor} made a wish: {wish}' } },
  [B]: { name: '<b>mintr</b>', launchNumber: 2, launchBlock: 200, launchTime: null, launchTx: null, siteUrl: 'javascript:alert(1)',
    sourceRepoUrl: null, previewUrl: null, description: null, maker: null, templates: {} },
};
const ev = (o) => ({ app: A, block: 1000, logIndex: 0, tx: TXH, time: NOW - 60, event: 'Contributed', args: {}, person: P, tokenId: null, ...o });
const events = [
  ev({ block: 1001, args: { contributor: P, wish: '<img src=x onerror=alert(1)>' } }),
  ev({ block: 1002, args: { contributor: Q, wish: 'rain' }, person: Q }),
  ev({ app: B, block: 1003, event: 'Transfer', args: { from: ZERO, to: P, tokenId: '7' }, tokenId: '7' }),
  ev({ app: B, block: 1004, event: 'Transfer', args: { from: P, to: Q, tokenId: '7' }, tokenId: '7' }),
  ev({ app: B, block: 1005, event: 'Approval', args: {} }),
  ev({ app: B, block: 1006, event: 'Poked', args: {}, person: null }), // person falls back to the app
];
const media = { [`mint:${B}:7`]: { src: 'media/b-7.png', text: null }, [`preview:${A}`]: { src: 'media/preview-a.png', text: null } };
const state = (o = {}) => ({ apps, events, media, names: { [P]: 'alice.eth', [Q]: '<i>bad</i>' }, now: NOW,
  status: { state: 'snapshot', text: 'snapshot to block 1006' }, ...o });

test('parseRoute', () => {
  assert.deepEqual(parseRoute(`#/app/${A.toUpperCase().replace('0X', '0x')}`), { page: 'app', addr: A, pageNo: 1 });
  assert.deepEqual(parseRoute(`#/profile/${P}/`), { page: 'profile', addr: P, pageNo: 1 });
  assert.deepEqual(parseRoute(`#/profile/${P}?app=${B}&page=3`), { page: 'profile', addr: P, pageNo: 3, app: B });
  assert.deepEqual(parseRoute('#/people?page=2'), { page: 'people', pageNo: 2 });
  assert.deepEqual(parseRoute('#/people?page=0'), { page: 'people', pageNo: 1 });
  assert.deepEqual(parseRoute('#/people'), { page: 'people', pageNo: 1 });
  assert.equal(parseRoute('#/'), null);
  assert.equal(parseRoute('#/elsewhere'), null);
  assert.equal(parseRoute('#/app/<script>').page, 'bad');
});

test('app page: screenshot, line, links, own feed, status', () => {
  const el = root();
  assert.equal(route(`#/app/${A}`, el, state()), true);
  assert.equal(el.byClass('title')[0].textContent, 'changeme');
  assert.equal(el.byClass('shot-lg')[0].byTag('img')[0].getAttribute('src'), 'media/preview-a.png');
  assert.ok(el.textContent.includes('make a wish'));
  const links = Object.fromEntries(el.byClass('head')[0].byTag('a').filter((a) => a.className.includes('btn')).map((a) => [a.textContent, a.getAttribute('href')]));
  assert.equal(links.open, 'https://changeme.example');
  assert.equal(links.contract, `https://etherscan.io/address/${A}`);
  assert.equal(links.source, 'https://github.com/x/changeme');
  assert.ok(hrefs(el).includes(`#/profile/${MAKER}`));
  const items = el.byClass('item');
  assert.equal(items.length, 3); // 2 wishes + launch, nothing from B
  assert.ok(items[0].textContent.includes('made a wish: rain'));
  assert.ok(items[1].className.includes('wish'));
  assert.ok(items[1].textContent.includes('alice.eth made a wish: <img src=x onerror=alert(1)>'));
  assert.equal(items[1].byTag('img').length, 0);
  assert.ok(items[2].textContent.includes('new app: changeme'));
  assert.equal(el.byClass('status')[0].textContent, 'snapshot to block 1006');
});

test('app page: unsafe site and no screenshot -> name tile, no open link; mint picture', () => {
  const el = root();
  route(`#/app/${B}`, el, state());
  assert.equal(el.byClass('shot-lg')[0].byClass('tile')[0].textContent, '<b>mintr</b>');
  assert.ok(!el.byTag('a').some((a) => a.textContent === 'open' || a.textContent === 'source'));
  assert.ok(!hrefs(el).some((h) => /javascript:/i.test(h)));
  const mint = el.byClass('mint')[0];
  assert.ok(mint.textContent.includes('alice.eth minted <b>mintr</b> #7'));
  assert.equal(mint.byClass('pic')[0].byTag('img')[0].getAttribute('src'), 'media/b-7.png');
  assert.ok(!el.textContent.includes('Approval'));
  // unknown contract
  const el2 = root();
  assert.equal(renderApp(el2, state(), '0x' + 'e'.repeat(40)).found, false);
  assert.ok(el2.textContent.includes('not an imd app'));
});

test('profile page: made and did, grouped by app', () => {
  const el = root();
  route(`#/profile/${P}`, el, state());
  assert.equal(el.byClass('title')[0].textContent, 'alice.eth');
  assert.ok(el.textContent.includes(shortAddr(P)));
  const groups = el.byClass('group');
  assert.equal(groups.length, 2);
  assert.ok(groups.every((g) => g.byClass('item').length === 1));
  assert.ok(el.textContent.includes('minted <b>mintr</b> #7'));
  assert.ok(!el.textContent.includes('rain')); // Q's wish not here
  assert.equal(el.byClass('status').length, 1);
  // maker profile shows the app they made, even with no events
  const el2 = root();
  route(`#/profile/${MAKER}`, el2, state());
  assert.equal(profileData(state(), MAKER).made.length, 1);
  assert.ok(el2.textContent.includes('new app: changeme'));
  assert.ok(el2.textContent.includes('made it'));
  // stranger
  const el3 = root();
  route(`#/profile/${'0x' + 'd'.repeat(40)}`, el3, state());
  assert.ok(el3.textContent.includes('nothing made or done'));
});

test('people: ranked by attributed visible events, ENS only when valid', () => {
  const r = rankPeople(state());
  // P: wish + mint; B: its person-less Poked (newest); Q: wish; transfer/approval hidden
  assert.deepEqual(r.map((x) => x.addr), [P, B, Q]);
  assert.equal(r[0].count, 2);
  assert.equal(r[1].isApp, true);
  const el = root();
  route('#/people', el, state());
  const people = el.byClass('person');
  assert.equal(people.length, 3);
  assert.ok(people[0].textContent.includes('alice.eth'));
  assert.ok(people[2].textContent.includes(shortAddr(Q))); // invalid name ignored
  assert.ok(!el.textContent.includes('<i>bad</i>'));
  assert.ok(hrefs(el).includes(`#/profile/${Q}`));
  assert.ok(hrefs(el).includes(`#/profile/${B}`)); // the app is the person of its person-less event
});

test('try again on every page once live failed', () => {
  for (const h of [`#/app/${A}`, `#/profile/${P}`, '#/people', '#/app/0x12']) {
    let n = 0;
    const el = root();
    route(h, el, state({ status: { state: 'error', text: 'live data failed' }, retry: () => { n++; } }));
    const b = el.byClass('retry');
    assert.equal(b.length, 1, h);
    b[0].click();
    assert.equal(n, 1);
  }
  const el = root();
  assert.equal(route('#/', el, state()), false);
  assert.equal(route('#/people', el, {}), true); // empty state is fine
  assert.ok(el.textContent.includes('no one yet'));
});

test('overlayWritten lays written.json over apps.json', () => {
  const out = overlayWritten(apps, {
    [A.toUpperCase().replace('0X', '0x')]: { description: 'wishes on chain', siteUrl: 'javascript:x', templates: { Poked: '{person} poked {app}', Bad: 3 } },
    ['0x' + 'f'.repeat(40)]: { description: 'unknown' },
  });
  assert.equal(out[A].description, 'wishes on chain');
  assert.equal(out[A].siteUrl, 'https://changeme.example');
  assert.equal(out[A].templates.Poked, '{person} poked {app}');
  assert.equal(out[A].templates.Contributed, '{contributor} made a wish: {wish}');
  assert.ok(!('Bad' in out[A].templates));
  assert.ok(!out['0x' + 'f'.repeat(40)]);
  assert.equal(apps[A].description, 'make a wish'); // input untouched
});

function fakeFetch(extra = {}) {
  const files = { './apps.json': apps, './events.json': { fromBlock: 0, toBlock: 1006, events }, './media.json': media, ...extra };
  return async (p) => (files[p] ? { ok: true, json: async () => files[p] } : { ok: false });
}

test('start: views registered before home, written.json applied, route drawn', async () => {
  globalThis.fetch = fakeFetch({ './written.json': { [A]: { description: 'written line', templates: {} } } });
  const win = { location: { hash: `#/app/${A}` } };
  register(win);
  const el = root();
  await start(el, win);
  assert.ok(el.textContent.includes('written line'));
  assert.equal(el.byClass('status')[0].textContent, 'snapshot to block 1006');
});

test('start: views and live registered after home started (any order), no live.mjs is fine', async () => {
  globalThis.fetch = fakeFetch();
  const win = { location: { hash: '#/people' } };
  const el = root();
  await start(el, win); // nothing registered: home is drawn
  assert.ok(el.textContent.includes('apps to play with'));
  register(win); // views arrives late -> redraw as people page
  assert.equal(el.byClass('person').length, 3);
  let calls = 0;
  win.appcaster.live = async () => { calls++; throw new Error('rpc down'); }; // live arrives late
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls, 1);
  assert.equal(el.byClass('person').length, 3); // snapshot still shown
  const b = el.byClass('retry');
  assert.equal(b.length, 1);
  win.appcaster.live = async () => ({ events: [ev({ block: 3000, args: { contributor: Q, wish: 'x' }, person: Q }), ev({ block: 3001, args: { contributor: Q, wish: 'y' }, person: Q })], names: { [Q]: 'bob.eth' } });
  b[0].click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(el.byClass('retry').length, 0);
  assert.ok(el.byClass('person')[0].textContent.includes('bob.eth'));
});
