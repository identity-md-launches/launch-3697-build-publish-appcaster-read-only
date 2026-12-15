// review round 4 (15 dec): the last source of a picture keeps its frame and request while it runs, a replaced picture's
// late answer changes nothing, a row's signature is one traversal, an opened wallet list sits above the bar, and an app
// link's first draw ends on a whole folded run
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillMint } from '../site/mint-picture.mjs';
import { rowSig, groupItem } from '../site/feed.mjs';
import { viewSig, firstCut } from '../site/views.mjs';

const mk = (tag) => {
  const el = { tagName: tag, attrs: {}, kids: [], className: '', listeners: {}, style: {}, ownerDocument: doc, textContent: '',
    get childNodes() { return this.kids; },
    setAttribute(k, v) { if (k === 'class') this.className = String(v); else this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, f) { this.listeners[t] = f; }, replaceChildren(...k) { this.kids = k; }, appendChild(k) { this.kids.push(k); return k; },
    complete: false, naturalWidth: 0 };
  return el;
};
const doc = { createElement: mk, createElementNS: (_, t) => mk(t), createTextNode: (t) => ({ data: t }) };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a cached picture slower than the wait keeps its frame and its request, and shows when it arrives', async () => {
  const fig = mk('figure');
  fillMint(fig, { src: 'media/slow.webp', w: 453, h: 640, text: 'issue 54' }, { label: 'issue 54', eager: true, waitMs: 5 });
  const img = fig.kids[0];
  await wait(40);
  assert.equal(fig.className, 'pic mint-pic loading'); assert.equal(fig.style.aspectRatio, '453 / 640'); assert.equal(fig.kids[0], img);
  img.listeners.load();
  assert.equal(fig.className, 'pic mint-pic'); assert.equal(fig.style.aspectRatio, '453 / 640'); assert.equal(fig.kids[0], img);
});

test('a failed picture leaves its text in the frame it had', () => {
  const fig = mk('figure');
  fillMint(fig, { src: 'media/gone.webp', w: 453, h: 640, text: 'issue 54' }, { label: 'issue 54', eager: true, waitMs: 5 });
  fig.kids[0].listeners.error();
  assert.equal(fig.className, 'pic mint-pic failed'); assert.equal(fig.style.aspectRatio, '453 / 640'); assert.equal(fig.kids[0].tagName, 'p');
});

test('a replaced picture neither restyles nor empties the figure that shows another one', async () => {
  const fig = mk('figure');
  fillMint(fig, { src: 'media/one.webp', w: 10, h: 10 }, { eager: true, waitMs: 5 });
  const one = fig.kids[0];
  fillMint(fig, { src: 'media/two.webp', w: 10, h: 10 }, { eager: true, waitMs: 5 });
  const two = fig.kids[0];
  one.listeners.load(); assert.equal(fig.className, 'pic mint-pic loading');
  one.listeners.error(); await wait(20); assert.equal(fig.kids[0], two); assert.equal(fig.className, 'pic mint-pic loading');
});

test('a row signature is one traversal, and the page signature takes each row as it was read', () => {
  const node = (tag, attrs, ...kids) => ({ tagName: tag, className: attrs.class || '', attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })), childNodes: kids, getAttribute: (k) => attrs[k] ?? null });
  const row = node('li', { class: 'item', 'data-key': 'k' }, node('p', { class: 's', title: 'x' }, { data: 'hi ' }, node('span', { 'data-wallet': '0x1' }, { data: 'a.eth' })), node('figure', { class: 'pic' }, { data: 'in a picture' }), node('span', { 'data-time': '5' }, { data: '3h ago' }));
  assert.equal(rowSig(row), '<p.s title=x>"hi <span. data-wallet=0x1>>><figure><span. data-time=5>>');
  row.rowSig = `item|${rowSig(row)}`;
  assert.equal(viewSig(node('ol', {}, row)), `<li.item data-key=k>${row.rowSig}>`);
  const wide = node('li', {}, ...Array.from({ length: 8000 }, (_, i) => node('div', {}, node('p', {}, { data: `part ${i}` }))));
  const t = performance.now(); assert.ok(rowSig(wide).includes('part 7999')); assert.ok(performance.now() - t < 500, `took ${performance.now() - t} ms`);
});

test('the list of other wallets is the row\'s body: above its bar', () => {
  const app = '0x' + 'a'.repeat(40); const w = (n) => '0x' + String(n).repeat(40);
  const it = { kind: 'tx', said: true, who: 'person', app, tx: '0x' + '1'.repeat(64), time: 100, actor: w(1), mints: [], events: [], others: 2, alsoFor: [w(2), w(3)],
    parts: [{ wallet: w(1) }, ' got a copy of ', { app }], sources: [{ tx: '0x' + '1'.repeat(64), logIndex: 1 }] };
  const li = groupItem(doc, it, { [app]: { name: 'App' } }, {}, {}, 200, {});
  const names = li.kids.map((k) => String(k.className));
  const list = names.findIndex((c) => /each-lines/.test(c)); const bar = names.findIndex((c) => /\bbar\b/.test(c));
  assert.ok(list > 0 && bar === names.length - 1 && list < bar, names.join(' | '));
});

test('the first draw of an app link holds its first rows, and the whole of a folded run it ends in', () => {
  const said = { kind: 'tx', said: true, app: 'a' }; const grey = { kind: 'tx', said: false, app: 'a' };
  const rows = [said, said, grey, grey, grey, said];
  assert.equal(firstCut(rows, null), 6); assert.equal(firstCut(rows, 2), 2); assert.equal(firstCut(rows, 3), 5); assert.equal(firstCut(rows, 9), 6);
});
