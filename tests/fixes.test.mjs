// The five fixes of the hosting job (see README "This release").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { visibleEvents, describeEvent, feedItem, timeText, start, isMint } from '../site/home.mjs';
import { clampText, shortText, textCard, MORE_AT } from '../site/mint-picture.mjs';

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
  byTag(t) { return this.all((e) => e.tagName === t.toUpperCase()); }
}
const makeDoc = () => { const d = { createElement: (t) => new El_(d, t), createTextNode: (t) => new Text_(d, t) }; return d; };

const APP = '0x' + 'a'.repeat(40); const P = '0x' + 'b'.repeat(40); const OP = '0x' + 'c'.repeat(40);
const ZERO = '0x' + '0'.repeat(40);
const apps = { [APP]: { name: 'Notes', templates: { NotePosted: '{author} wrote a note: {text}' } } };
const ev = (o) => ({ app: APP, block: 10, logIndex: 0, tx: '0x' + '1'.repeat(64), time: 1000, args: {}, ...o });

test('fix 3: BatchMetadataUpdate and MetadataUpdate never reach the feed', () => {
  const evs = [ev({ event: 'BatchMetadataUpdate', args: { _fromTokenId: '1', _toTokenId: '2' } }),
    ev({ event: 'MetadataUpdate', args: { _tokenId: '1' } }), ev({ event: 'NotePosted', args: { author: P, text: 'hi' } })];
  assert.deepEqual(visibleEvents(evs).map((e) => e.event), ['NotePosted']);
});

test('fix 4: chain text over 280 characters is cut with a more / less toggle', () => {
  const doc = makeDoc();
  const long = 'word '.repeat(100).trim(); // 499 characters
  const p = clampText(doc, 'p', 'sentence', long);
  const btn = p.byTag('button')[0];
  assert.ok(btn); assert.equal(btn.textContent, 'more'); assert.equal(btn.getAttribute('aria-expanded'), 'false');
  const shown = () => p.childNodes[0].textContent;
  assert.ok(Array.from(shown()).length <= MORE_AT + 1 && shown().endsWith('…'));
  btn.click();
  assert.equal(shown(), long); assert.equal(btn.textContent, 'less'); assert.equal(btn.getAttribute('aria-expanded'), 'true');
  btn.click();
  assert.ok(shown().endsWith('…'));
  // exactly 280 characters: no toggle
  assert.equal(shortText('x'.repeat(280)), null);
  assert.equal(clampText(doc, 'p', null, 'x'.repeat(280)).byTag('button').length, 0);
  // a feed sentence that carries a long note, and a long text card, both get the toggle
  const item = feedItem(doc, { kind: 'event', ...ev({ event: 'NotePosted', args: { author: P, text: long } }) }, apps, {}, null, 2000);
  assert.equal(item.byTag('button').filter((b) => b.textContent === 'more').length, 1);
  assert.equal(textCard(doc, long, 'Notes #1').byTag('button').length, 1);
  // text is inserted as text nodes, never parsed
  const evil = '<img src=x onerror=alert(1)>'.repeat(20);
  const q = clampText(doc, 'p', null, evil); q.byTag('button')[0].click();
  assert.equal(q.byTag('img').length, 0); assert.equal(q.childNodes[0].textContent, evil);
});

test('fix 5: "x ago" is measured from the visitor clock, not the newest event', async (t) => {
  const NOW = 1_800_000_000; const newest = NOW - 3 * 86400;
  assert.equal(timeText(newest, NOW), '3d ago');
  const snap = { fromBlock: 1, toBlock: 100, blockHash: '0x' + '2'.repeat(64), toTime: newest,
    events: [ev({ block: 100, time: newest, event: 'NotePosted', args: { author: P, text: 'x' } })] };
  const body = { './apps.json': apps, './events.json': snap, './media.json': {}, './written.json': {} };
  t.mock.method(globalThis, 'fetch', async (u) => (body[u] ? new Response(JSON.stringify(body[u])) : new Response('no', { status: 404 })));
  const doc = makeDoc(); const el = doc.createElement('main');
  const win = { location: { hash: '#/' }, appcaster: {}, addEventListener() {}, Date: { now: () => NOW * 1000 } };
  const state = await start(el, win);
  assert.equal(state.now, NOW);
  assert.ok(el.textContent.includes('3d ago'), 'measured from now');
  assert.ok(!el.textContent.includes('just now'));
});

test('ERC-1155 mint: the recipient is the person and the id is the token', () => {
  const m = ev({ event: 'TransferSingle', person: OP, tokenId: null, args: { operator: OP, from: ZERO, to: P, id: '47', value: '1' } });
  assert.ok(isMint(m));
  const [v] = visibleEvents([m]);
  assert.equal(v.person, P); assert.equal(v.tokenId, '47');
  assert.equal(describeEvent(v, apps, null), '0xbbbb…bbbb minted Notes #47');
});

test('fix 1: screenshots are never cropped; no price or balance in appcaster templates', () => {
  const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.shot(-lg)? img\s*\{[^}]*object-fit:\s*cover/);
  assert.match(css, /\.shot img\s*\{[^}]*height:\s*auto/);
  const all = { ...JSON.parse(readFileSync(new URL('../site/apps.json', import.meta.url))) };
  const written = JSON.parse(readFileSync(new URL('../site/written.json', import.meta.url)));
  const tpls = [...Object.values(all), ...Object.values(written)].flatMap((a) => Object.values(a?.templates || {}));
  for (const t of tpls) assert.doesNotMatch(t, /\{(amount|value|price|balance|wad|cost|fee|paid)\w*\}/i, t);
});

test('fix 2: SwarmventCalendar links to swarmvent.imd.site with a bundled screenshot', () => {
  const A = '0xa6c835f3791bea91820267155e1291b752128376';
  const all = JSON.parse(readFileSync(new URL('../site/apps.json', import.meta.url)));
  const media = JSON.parse(readFileSync(new URL('../site/media.json', import.meta.url)));
  assert.equal(all[A].siteUrl, 'https://swarmvent.imd.site');
  assert.match(media[`preview:${A}`].src, /^media\/[0-9a-f]{64}\.webp$/);
  assert.ok(readFileSync(new URL(`../site/${media[`preview:${A}`].src}`, import.meta.url)).length > 1000);
});
