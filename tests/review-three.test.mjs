// review round 3 (15 dec): late site jobs wait for a press, the page signature is linear, an in-flight picture keeps
// its box, a cached picture's corner button opens the recorded original (or waits for the live read)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { swarmView, recheckMint } from '../site/home.mjs';
import { viewSig } from '../site/views.mjs';
import { fillMint, hideIfSlow } from '../site/mint-picture.mjs';

const mk = (tag) => {
  const el = { tagName: tag, attrs: {}, kids: [], className: '', listeners: {}, style: {}, ownerDocument: null,
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, removeAttribute(k) { delete this.attrs[k]; },
    hasAttribute(k) { return k in this.attrs; },
    addEventListener(t, f) { this.listeners[t] = f; }, replaceChildren(...k) { this.kids = k; }, appendChild(k) { this.kids.push(k); return k; },
    querySelector(s) { const want = /^img/.test(s) ? 'img' : null; const attr = /\[([a-z-]+)\]/.exec(s)?.[1]; const walk = (n) => { for (const k of n.kids || []) { if (k.tagName === want && (!attr || k.hasAttribute(attr))) return k; const f = walk(k); if (f) return f; } return null; }; return want ? walk(this) : null; },
    complete: false, naturalWidth: 0 };
  el.ownerDocument = doc; return el;
};
const doc = { createElement: mk, createTextNode: (t) => ({ data: t }) };

test('a site job read live waits behind "N new · show", also one folded into a row already shown, until the press', () => {
  const shown = new Map(); const cut = { block: 100, time: 5000, swarmTime: 1000 };
  const built = { id: 'upd:a.imd.site:1', k: 'upd', t: 900, n: 1, job: 'j1' };
  // the first draw: the build's rows are accepted as they are
  let v = swarmView([built], shown, cut);
  assert.deepEqual(v.rows, [built]); assert.equal(v.fresh.length, 0);
  // the live sites read: a new site (published before the chain snapshot's time, after the site snapshot) and a job folded into the shown row
  const late = { id: 'new:b.imd.site', k: 'new', t: 3000, n: 1, job: 'j9', live: 1 };
  const folded = { ...built, n: 2, job: 'j2', t: 950, lj: ['j2'] };
  v = swarmView([late, folded], shown, cut);
  assert.deepEqual(v.rows, [built], 'the accepted version stays in its place');
  assert.deepEqual(v.fresh.map((r) => r.id), ['new:b.imd.site', 'upd:a.imd.site:1']);
  // the press accepts what was read so far
  for (const r of [late, folded]) shown.set(r.id, r);
  v = swarmView([late, folded], shown, cut);
  assert.deepEqual(v.rows, [late, folded]); assert.equal(v.fresh.length, 0);
  // a later job folded into the same day waits for the next press
  const again = { ...folded, n: 3, job: 'j3', lj: ['j2', 'j3'] };
  v = swarmView([late, again], shown, cut);
  assert.deepEqual(v.rows, [late, folded]); assert.equal(v.fresh.length, 1);
  // without a shown map (older callers) the time comparison stays
  assert.equal(swarmView([{ id: 'x', t: 6000 }], null, cut).fresh.length, 1);
});

test('the page signature is one traversal: the same text as before, in linear time', () => {
  const node = (tag, attrs, ...kids) => ({ tagName: tag, className: attrs.class || '', attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })), childNodes: kids, getAttribute: (k) => attrs[k] ?? null });
  const small = node('section', { class: 'feed' }, node('p', { class: 's', 'data-k': '1' }, { data: 'hi' }), node('span', { 'data-time': '5' }, { data: '3h ago' }));
  assert.equal(viewSig(small), '<P.s data-k=1>"hi><SPAN. data-time=5>>'.replace('<P', '<p').replace('<SPAN', '<span'));
  // 2,000 rows of 4 levels: a quadratic join took seconds here
  const rows = Array.from({ length: 2000 }, (_, i) => node('li', { class: 'item', 'data-key': `k${i}` }, node('div', { class: 'row' }, node('p', { class: 'sentence' }, { data: `row ${i}` }))));
  const t = performance.now(); const s = viewSig(node('ol', { class: 'items' }, ...rows));
  assert.ok(s.includes('row 1999')); assert.ok(performance.now() - t < 500, `took ${performance.now() - t} ms`);
});

test('a picture whose request is in flight keeps its reserved box past the five seconds', async () => {
  const fig = mk('figure'); fig.className = 'pic mint-pic loading';
  const im = mk('img'); fig.kids = [im];
  hideIfSlow(fig, 5);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fig.getAttribute('hidden'), null);
  // an empty unsized placeholder (its metadata still being read) keeps its square too (hide-lists pass, finding 5)
  const ph = mk('figure'); ph.className = 'pic placeholder';
  hideIfSlow(ph, 5); await new Promise((r) => setTimeout(r, 30));
  assert.equal(ph.getAttribute('hidden'), null);
});

test('IMD Daily issue #54: the build recorded its original file, and the corner button has it from the first draw', () => {
  const media = JSON.parse(readFileSync(new URL('../site/media.json', import.meta.url)));
  const m = media['mint:0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5:53'];
  assert.match(m.img, /f73f617ff08e2eadf8241d5a71a291159daa09f814465553e0f5aaff45321111\.png$/);
  const fig = mk('figure');
  fillMint(fig, m, { label: 'issue 54' });
  assert.match(fig.kids[0].getAttribute('data-full'), /f73f617ff08e.*\.png$/);
  assert.equal(fig.kids[0].hasAttribute('data-full-pending'), false);
  // no address recorded: the button waits for the live read, which gives it the token's own file
  const f2 = mk('figure'); const c2 = { src: 'media/aa.webp', text: 'x' };
  fillMint(f2, c2, { label: 'x' });
  assert.equal(f2.kids[0].getAttribute('data-full-pending'), '1');
  recheckMint(f2, '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5', 'mint:0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5:99', c2, { src: 'https://the-imd-daily.duckdns.org/files/x.png' }, 'x', {});
  assert.equal(f2.kids[0].hasAttribute('data-full-pending'), false);
});
