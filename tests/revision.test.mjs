// Regression tests for the review findings of the hosting revision (see README "This release").
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHome, describeEvent, updateTimes, timeText } from '../site/home.mjs';
import { textCard } from '../site/mint-picture.mjs';
import { mintMedia, fromMetadata, cleanText } from '../site/live.mjs';
import { parseMetadata } from '../scripts/media/token.mjs';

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
  querySelectorAll(sel) { return sel === '[data-time]' ? this.all((e) => e.attrs['data-time'] != null) : []; }
  set textContent(t) { this.childNodes = []; this.appendChild(new Text_(this.ownerDocument, t)); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
}
const makeDoc = () => { const d = { createElement: (t) => new El_(d, t), createTextNode: (t) => new Text_(d, t) }; return d; };

const APP = '0x' + 'a'.repeat(40); const P = '0x' + 'b'.repeat(40); const NOW = 1_800_000_000;
const abiString = (s) => {
  const hex = Buffer.from(s, 'utf8').toString('hex');
  return '0x' + (32).toString(16).padStart(64, '0') + (hex.length / 2).toString(16).padStart(64, '0') + hex.padEnd(Math.ceil(hex.length / 64) * 64, '0');
};
const rpcFetch = (uri) => async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: abiString(uri) }));

test('finding 0b89bfe3: 293-character token text keeps its ending behind the more toggle', async () => {
  const text = 'a'.repeat(280) + ' price: 7 ETH';
  const m = await mintMedia(APP, '9', { rpcUrl: 'https://rpc.example', fetch: rpcFetch(`data:text/plain,${encodeURIComponent(text)}`) });
  assert.equal(m.text, text);
  const doc = makeDoc();
  const card = textCard(doc, m.text, 'GodsOfIMDInhabitants #9');
  const [btn] = card.byTag('button');
  assert.ok(btn, 'a more button');
  assert.ok(!card.textContent.includes('7 ETH'));
  btn.click();
  assert.ok(card.textContent.includes('a price: 7 ETH'));
  // metadata fields are not cut either (live reader and build-time cache)
  const desc = 'd'.repeat(600) + ' the end';
  assert.equal(fromMetadata({ name: 'n'.repeat(200), description: desc }).text, `${'n'.repeat(200)}\n${desc}`);
  assert.equal(parseMetadata(Buffer.from(JSON.stringify({ name: 'x', description: desc }))).text, `x\n${desc}`);
  assert.equal(cleanText('z'.repeat(5000)).length, 5000);
  // a 6000-character text card still gets the toggle and reveals everything
  const big = textCard(doc, 'w '.repeat(3000) + 'END', 'x');
  big.byTag('button')[0].click();
  assert.ok(big.textContent.includes('w END'));
  // trailing-comma metadata (seen on chain) is read as metadata, not as raw JSON text
  const loose = '{"name":"IMDenza #1","description":"flow fields","attributes":[{"a":1},]}';
  assert.equal(parseMetadata(Buffer.from(loose)).text, 'IMDenza #1\nflow fields');
  const m2 = await mintMedia(APP, '1', { rpcUrl: 'https://rpc.example', fetch: rpcFetch(`data:application/json,${encodeURIComponent(loose)}`) });
  assert.equal(m2.text, 'IMDenza #1\nflow fields');
});

const apps = { [APP]: { name: 'Changeme', launchNumber: 1, siteUrl: 'https://changeme.imd.site', templates: {} },
  [P]: { name: 'OGHook', launchNumber: 2, siteUrl: 'https://oghook.imd.site', templates: {} } };
const evs = [{ app: APP, block: 10, logIndex: 0, tx: '0x' + '1'.repeat(64), time: NOW - 30, event: 'Poked', person: P, args: {} }];

test('finding 4c85d90f: a background read with no new rows keeps the strip, rows and focus in place', () => {
  const doc = makeDoc(); const root = doc.createElement('main');
  renderHome(root, { apps, events: evs, media: {}, now: NOW, status: { state: 'loading', text: 'reading newer blocks…' } });
  const [strip, sec] = root.childNodes;
  const ol = sec.byTag('ol')[0];
  renderHome(root, { apps, events: evs, media: {}, now: NOW + 5, status: { state: 'live', text: 'live' } });
  assert.equal(root.childNodes[0], strip, 'same strip element (scroll and focused link stay)');
  assert.equal(root.childNodes[1], sec);
  assert.equal(sec.byTag('ol')[0], ol, 'same rows');
  assert.ok(sec.textContent.includes('live') && !sec.textContent.includes('reading newer'));
  // a new row (older than the 7-day count) replaces the rows; the unchanged strip still stays
  renderHome(root, { apps, events: [...evs, { ...evs[0], block: 11, time: NOW - 9 * 86400, tx: '0x' + '2'.repeat(64) }], media: {}, now: NOW + 6, status: { state: 'live', text: 'live' } });
  assert.equal(root.childNodes[0], strip);
  assert.notEqual(root.childNodes[1].byTag('ol')[0], ol);
  assert.equal(root.childNodes[1].byTag('ol')[0].childNodes.length, 4);
});

test('finding 87360ee9: "x ago" labels age in place from the visitor clock', () => {
  const doc = makeDoc(); const root = doc.createElement('main');
  renderHome(root, { apps, events: evs, media: {}, now: NOW });
  assert.ok(root.textContent.includes('just now'));
  assert.ok(updateTimes(root, NOW + 300) >= 1);
  assert.ok(root.textContent.includes('5m ago') && !root.textContent.includes('just now'));
  assert.equal(updateTimes(root, NOW + 300), 0, 'no change, no writes');
  assert.equal(timeText(NOW - 30, NOW + 300), '5m ago');
});

test('finding 10af04f9: a card with a name tile has a named link', () => {
  const doc = makeDoc(); const root = doc.createElement('main');
  renderHome(root, { apps, events: evs, media: {}, now: NOW });
  const shots = root.byTag('a').filter((a) => a.className === 'shot');
  assert.deepEqual(shots.map((a) => a.getAttribute('aria-label')).sort(), ['View Changeme', 'View OGHook']);
  const withPic = renderHome(doc.createElement('main'), { apps: { [APP]: { ...apps[APP], previewUrl: 'https://x.example/p.png' } }, events: [], media: {}, now: NOW });
  assert.equal(withPic.apps, 1);
});

test('finding f4da4634: a self-attributed event names the app as actor (template path too)', () => {
  const a = { [APP]: { name: 'IMDDaily', templates: { Said: '{person} said {text}' } } };
  assert.equal(describeEvent({ app: APP, person: APP, event: 'IssuePublished', args: {} }, a), 'IMDDaily · IssuePublished · IMDDaily');
  assert.equal(describeEvent({ app: APP, person: APP, event: 'Said', args: { text: 'hi' } }, a), 'IMDDaily said hi');
  assert.equal(describeEvent({ app: APP, person: P, event: 'IssuePublished', args: {} }, a), '0xbbbb…bbbb · IssuePublished · IMDDaily');
});
