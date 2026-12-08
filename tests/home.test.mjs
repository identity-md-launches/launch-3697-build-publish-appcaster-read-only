// node --test tests/home.test.mjs  (no dependencies; tiny DOM shim below)
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHome, buildFeed, rankApps, describeEvent, shortAddr, safeUrl, txUrl, walletLabel, start, visibleEvents, isMint } from '../site/home.mjs';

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
const makeDoc = () => { const d = { createElement: (t) => new El_(d, t), createTextNode: (t) => new Text_(d, t) }; return d; };
const root = () => makeDoc().createElement('main');

const A = '0x' + 'a'.repeat(40); // changeme-like, has site + wish template
const B = '0x' + 'b'.repeat(40); // nft app, no site
const C = '0x' + 'c'.repeat(40); // app with very long name, site
const P = '0x1234567890abcdef1234567890abcdef12345678';
const TXH = '0x' + '1'.repeat(64);
const NOW = 1_800_000_000;

const apps = {
  [A]: { name: 'changeme', launchNumber: 1, launchBlock: 100, launchTime: NOW - 900000, launchTx: TXH, siteUrl: 'https://changeme.example',
    sourceRepoUrl: null, previewUrl: null, description: 'make a wish', templates: { Contributed: '{contributor} made a wish: {wish}' } },
  [B]: { name: 'mintr', launchNumber: 2, launchBlock: 200, launchTime: null, launchTx: null, siteUrl: null, sourceRepoUrl: null,
    previewUrl: null, description: null, templates: {} },
  [C]: { name: 'an-extremely-long-application-name-that-never-ends-and-keeps-going-on-and-on', launchNumber: 3, launchBlock: 300,
    launchTime: NOW - 100, launchTx: 'javascript:alert(1)', siteUrl: 'javascript:alert(1)', sourceRepoUrl: null, previewUrl: null, description: 'x', templates: {} },
};
const ev = (o) => ({ app: A, block: 1000, logIndex: 0, tx: TXH, time: NOW - 60, event: 'Contributed', args: {}, person: P, tokenId: null, ...o });
const events = [
  ev({ block: 1001, args: { contributor: P, wish: '<img src=x onerror=alert(1)>' } }),
  ev({ app: B, block: 1002, event: 'Transfer', args: { from: '0x' + '0'.repeat(40), to: P, tokenId: '7' }, tokenId: '7' }),
  ev({ app: B, block: 1003, event: 'Transfer', args: { from: P, to: A, tokenId: '7' }, tokenId: '7' }),
  ev({ app: B, block: 1004, event: 'Approval', args: {} }),
  ev({ app: B, block: 1005, event: 'Transfer', args: { from: '0x' + '0'.repeat(40), to: P, tokenId: '8' }, tokenId: '8' }),
  ev({ app: B, block: 1006, event: 'Transfer', args: { from: '0x' + '0'.repeat(40), to: P, tokenId: '9' }, tokenId: '9', time: null, tx: null }),
  ev({ app: A, block: 999, event: 'Poked', args: {}, person: null, time: NOW - 10 * 86400 }),
];
const media = {
  [`mint:${B}:7`]: { src: 'media/b-7.png', text: null }, // portrait image
  [`mint:${B}:8`]: { src: null, text: 'a poem\n<b>not bold</b>' },
  [`mint:${B}:9`]: { src: 'javascript:alert(1)', text: null }, // unsafe -> no picture
  [`preview:${A}`]: { src: 'https://api.imd.fun/artifacts/abc', text: null },
};

test('helpers', () => {
  assert.equal(shortAddr(P), '0x1234…5678');
  assert.equal(walletLabel(P, { [P]: 'alice.eth' }), 'alice.eth');
  assert.equal(walletLabel(P, { [P]: '<b>x</b>' }), '0x1234…5678');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:image/png;base64,AA', { relative: true }), null);
  assert.equal(safeUrl('//evil.example/x', { relative: true }), null);
  assert.equal(safeUrl('media/x.png', { relative: true }), 'media/x.png');
  assert.equal(safeUrl('https://ok.example/'), 'https://ok.example/');
  assert.equal(txUrl('0x12'), null);
  assert.equal(txUrl(TXH), `https://etherscan.io/tx/${TXH}`);
});

test('sentences', () => {
  assert.equal(describeEvent(events[0], apps), '0x1234…5678 made a wish: <img src=x onerror=alert(1)>');
  assert.equal(describeEvent(events[1], apps), '0x1234…5678 minted mintr #7');
  assert.equal(describeEvent(events[6], apps), `${shortAddr(A)} · Poked · changeme`);
  // template with a missing arg falls back
  assert.equal(describeEvent(ev({ args: { contributor: P } }), apps), '0x1234…5678 · Contributed · changeme');
});

test('feed: hidden events, launches, newest first', () => {
  const f = buildFeed(apps, events);
  assert.equal(f.filter((i) => i.kind === 'launch').length, 3);
  assert.ok(!f.some((i) => i.event === 'Approval'));
  assert.ok(!f.some((i) => i.block === 1003)); // plain transfer hidden
  const blocks = f.map((i) => i.block);
  assert.deepEqual(blocks, [1006, 1005, 1002, 1001, 999, 300, 200, 100]);
});

test('ranking: only apps with safe sites, recent activity first', () => {
  const r = rankApps(apps, events, NOW);
  assert.deepEqual(r.map((x) => x.addr), [A]); // B no site, C unsafe site
  assert.equal(r[0].recent, 1); // Poked is older than 7 days
});

test('renderHome builds strip + feed with text nodes only', () => {
  const el = root();
  const res = renderHome(el, { apps, events, media, now: NOW });
  assert.equal(res.items, 8);
  assert.equal(el.byClass('strip-title')[0].textContent, 'apps to play with');
  const card = el.byClass('card')[0];
  assert.equal(card.byTag('img')[0].getAttribute('src'), 'https://api.imd.fun/artifacts/abc');
  assert.ok(card.byTag('a').some((a) => a.textContent === 'open' && a.getAttribute('href') === 'https://changeme.example'));
  const items = el.byClass('item');
  // wish
  const wish = items.find((i) => i.className.includes('wish'));
  assert.ok(wish.textContent.includes('<img src=x onerror=alert(1)>'));
  assert.equal(wish.byTag('img').length, 0); // markup stayed text
  // portrait mint: real image
  const m7 = items.find((i) => i.textContent.includes('minted mintr #7'));
  assert.equal(m7.byClass('pic')[0].byTag('img')[0].getAttribute('src'), 'media/b-7.png');
  // text card
  const m8 = items.find((i) => i.textContent.includes('minted mintr #8'));
  assert.equal(m8.byClass('textcard')[0].textContent, 'a poem\n<b>not bold</b>');
  // unsafe image -> no picture, no tx link, unknown time shown
  const m9 = items.find((i) => i.textContent.includes('minted mintr #9'));
  assert.equal(m9.byClass('pic').length, 0);
  assert.ok(!m9.byTag('a').some((a) => a.textContent === 'tx'));
  assert.ok(m9.textContent.includes('time unknown'));
  // links
  const hrefs = el.byTag('a').map((a) => a.getAttribute('href'));
  assert.ok(hrefs.includes(`#/profile/${P}`));
  assert.ok(hrefs.includes(`#/app/${B}`));
  assert.ok(hrefs.includes(`https://etherscan.io/tx/${TXH}`));
  assert.ok(!hrefs.some((h) => /javascript:/i.test(h)));
  // launch items
  assert.ok(el.textContent.includes('new app: mintr'));
  const launchC = items.find((i) => i.textContent.includes('new app: an-extremely-long'));
  assert.ok(!launchC.byTag('a').some((a) => a.textContent === 'site' || a.textContent === 'tx'));
  assert.ok(launchC.byClass('tile').length === 1); // name tile, no screenshot
});

test('empty input and error status with try again', () => {
  const el = root();
  let retried = 0;
  renderHome(el, { apps: {}, events: [], media: {}, status: { state: 'error', text: 'live data failed' }, onRetry: () => { retried++; } });
  assert.ok(el.textContent.includes('no apps with a site yet'));
  assert.ok(el.textContent.includes('nothing in the feed yet'));
  const btn = el.byClass('retry')[0];
  assert.equal(btn.textContent, 'try again');
  btn.click();
  assert.equal(retried, 1);
  renderHome(el, {}); // missing everything
  assert.ok(el.textContent.includes('nothing in the feed yet'));
});

test('start: snapshot first, live failure keeps snapshot and offers try again', async () => {
  const el = root();
  const snap = { fromBlock: 0, toBlock: 1006, blockHash: null, events };
  globalThis.fetch = async (p) => {
    const body = p === './apps.json' ? apps : p === './events.json' ? snap : p === './media.json' ? media : null;
    return body ? { ok: true, json: async () => body } : { ok: false };
  };
  let calls = 0;
  const win = { location: { hash: '' }, appcaster: { live: async () => { calls++; throw new Error('rpc down'); } } };
  await start(el, win);
  assert.equal(calls, 1);
  assert.ok(el.textContent.includes('minted mintr #7'));
  const btn = el.byClass('retry')[0];
  assert.equal(btn.textContent, 'try again');
  win.appcaster.live = async () => ({ events: [ev({ block: 2000, args: { contributor: P, wish: 'more' } })] });
  btn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(el.textContent.includes('made a wish: more'));
  assert.equal(el.byClass('retry').length, 0);
});

test('start: no data at all shows error and try again', async () => {
  const el = root();
  globalThis.fetch = async () => { throw new Error('offline'); };
  await start(el, { location: { hash: '' } });
  assert.ok(el.textContent.includes('could not load the snapshot'));
  assert.equal(el.byClass('retry').length, 1);
});

test('an ERC-1155 mint in an older snapshot reads as a mint by its recipient', () => {
  const Z = '0x0000000000000000000000000000000000000000';
  const op = '0xfa530b7f1557f944b7f028d0a0cc0505ece84b61', to = '0xa4ad5765f70cb2349bf674271c0fbeb9f4375717';
  const app = '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5';
  const [ev] = visibleEvents([{ app, block: 1, logIndex: 1, tx: '0x' + '1'.repeat(64), time: 1, event: 'TransferSingle',
    args: { operator: op, from: Z, to, id: '47', value: '1' }, person: op, tokenId: '47' }]);
  assert.ok(isMint(ev));
  assert.equal(ev.person, to);
  assert.equal(describeEvent(ev, { [app]: { name: 'IMDDaily' } }, {}), '0xa4ad…5717 minted IMDDaily #47');
});
