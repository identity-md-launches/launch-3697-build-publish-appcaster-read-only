// Regression tests for the focus/title review findings (README "This release").
// node --test tests/focus.test.mjs  (no dependencies; tiny DOM shim with focus)
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHome, HOME_TITLE, rowKey } from '../site/home.mjs';
import { renderApp, renderPeople, renderProfile } from '../site/views.mjs';

class Node_ {
  constructor(doc) { this.ownerDocument = doc; this.childNodes = []; this.parentNode = null; }
  appendChild(c) { c.parentNode?.removeChild?.(c); c.parentNode = this; this.childNodes.push(c); return c; }
  removeChild(c) { this.childNodes = this.childNodes.filter((k) => k !== c); c.parentNode = null; return c; }
  insertBefore(c, ref) {
    c.parentNode?.removeChild?.(c); c.parentNode = this;
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
    return c;
  }
  replaceChild(n, o) { const i = this.childNodes.indexOf(o); n.parentNode?.removeChild?.(n); this.childNodes[i] = n; n.parentNode = this; o.parentNode = null; return o; }
  replaceChildren(...cs) { for (const k of this.childNodes) k.parentNode = null; this.childNodes = []; cs.forEach((c) => this.appendChild(c)); }
  remove() { this.parentNode?.removeChild(this); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  get firstChild() { return this.childNodes[0] || null; }
}
class Text_ extends Node_ { constructor(doc, t) { super(doc); this.data = String(t); } get textContent() { return this.data; } }
class El_ extends Node_ {
  constructor(doc, tag) { super(doc); this.tagName = tag.toUpperCase(); this.attrs = {}; this.className = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k === 'class' ? this.className : (this.attrs[k] ?? null); }
  addEventListener() {}
  focus() { this.ownerDocument.activeElement = this; }
  all(pred, out = []) { for (const c of this.childNodes) if (c instanceof El_) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
  querySelectorAll(sel) {
    if (sel === 'a[href]') return this.all((e) => e.tagName === 'A' && e.attrs.href != null);
    if (sel === 'button') return this.all((e) => e.tagName === 'BUTTON');
    if (sel === '[data-key]') return this.all((e) => e.attrs['data-key'] != null);
    if (sel === '[data-time]') return this.all((e) => e.attrs['data-time'] != null);
    return [];
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) {
    for (let x = this; x instanceof El_; x = x.parentNode) if (sel === '[data-key]' ? x.attrs['data-key'] != null : false) return x;
    return null;
  }
}
const makeDoc = () => {
  const d = { title: '', activeElement: null, createElement: (t) => new El_(d, t), createTextNode: (t) => new Text_(d, t) };
  d.body = new El_(d, 'body');
  return d;
};
const isConnected = (doc, el) => doc.body.contains(el);
const blur = (doc) => { if (doc.activeElement && !isConnected(doc, doc.activeElement)) doc.activeElement = doc.body; };

const APP = '0x' + 'a'.repeat(40); const P = '0x' + 'b'.repeat(40); const NOW = 1_800_000_000;
const apps = { [APP]: { name: 'Calendar', siteUrl: 'https://swarmvent.imd.site', launchNumber: 7, launchBlock: 90 } };
const ev = (i, tx = '0x' + String(i).padStart(64, '0')) => ({ app: APP, block: 100 + i, logIndex: 0, tx, time: NOW - 1000 + i,
  event: 'Wished', args: { wallet: P, text: `wish ${i}` }, person: P });
const events = Array.from({ length: 10 }, (_, i) => ev(i));
const setup = () => { const doc = makeDoc(); const root = doc.createElement('main'); doc.body.appendChild(root); return { doc, root }; };
const status = (state, text) => ({ state, text });

test('finding 08c10e4d: an unchanged app view keeps the same focused open link through a live update', () => {
  const { doc, root } = setup();
  renderApp(root, { apps, events, now: NOW, status: status('loading', 'reading newer blocks…') }, APP);
  const open = root.all((e) => e.tagName === 'A' && e.className === 'btn primary')[0];
  open.focus();
  renderApp(root, { apps, events, now: NOW + 20, status: status('live', 'live') }, APP);
  blur(doc);
  assert.equal(doc.activeElement, open, 'the original link keeps focus');
  assert.ok(isConnected(doc, open), 'and stays in the page');
  assert.equal(root.all((e) => /\bstatus\b/.test(e.className))[0].textContent, 'live', 'only the status changed');
});

test('finding 08c10e4d: profile and people routes take the same status-only path', () => {
  for (const draw of [(root, st) => renderPeople(root, st), (root, st) => renderProfile(root, st, P)]) {
    const { doc, root } = setup();
    draw(root, { apps, events, now: NOW, status: status('loading', 'reading…') });
    const a = root.querySelectorAll('a[href]').find((e) => e.getAttribute('href') === `#/profile/${P}` || e.getAttribute('href') === `#/app/${APP}`);
    a.focus();
    draw(root, { apps, events, now: NOW, status: status('live', 'live') });
    blur(doc);
    assert.equal(doc.activeElement, a);
  }
});

test('a changed app view puts focus back on the same row control', () => {
  const { doc, root } = setup();
  renderApp(root, { apps, events, now: NOW, status: status('loading', 'reading…') }, APP);
  const row = root.querySelectorAll('[data-key]').find((r) => r.getAttribute('data-key') === rowKey(events[3]));
  row.querySelectorAll('a[href]').find((a) => a.textContent === 'app').focus();
  renderApp(root, { apps, events: [...events, ev(50)], now: NOW, status: status('live', 'live') }, APP);
  blur(doc);
  assert.equal(doc.activeElement.closest('[data-key]').getAttribute('data-key'), rowKey(events[3]));
  assert.equal(doc.activeElement.textContent, 'app');
});

test('finding 841c094b: a new home row above keeps focus on the same event, not the first matching link', () => {
  const { doc, root } = setup();
  renderHome(root, { apps, events, now: NOW, status: status('loading', 'reading…'), mintLoader: null });
  const key = rowKey(events[2]);
  const row = root.querySelectorAll('[data-key]').find((r) => r.getAttribute('data-key') === key);
  row.querySelectorAll('a[href]').find((a) => a.textContent === 'app').focus();
  const newer = ev(60, '0x' + '1'.repeat(64));
  renderHome(root, { apps, events: [...events, newer], now: NOW, status: status('live', 'live'), mintLoader: null });
  blur(doc);
  assert.equal(root.querySelectorAll('[data-key]')[0].getAttribute('data-key'), rowKey(newer), 'the new row is drawn above');
  assert.equal(doc.activeElement.closest('[data-key]').getAttribute('data-key'), key, 'focus is on the original event');
  assert.equal(doc.activeElement.textContent, 'app');
});

test('finding 391aa255: Home restores its own title after a view renamed the tab', () => {
  const { doc, root } = setup();
  renderPeople(root, { apps, events, now: NOW });
  assert.equal(doc.title, 'people · appcaster');
  renderHome(root, { apps, events, now: NOW, mintLoader: null });
  assert.equal(doc.title, HOME_TITLE);
});
