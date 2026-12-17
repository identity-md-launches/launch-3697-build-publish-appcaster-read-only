// The fix pass after the profile pass: the first catch-up of the home feed, the collected tab's labels and wishes,
// and the live read's answer an empty-looking profile waits for. Drawn pages are checked in a browser by
// tests/browser/profile-fix.check.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { acceptCut, catchUp, isNewer, CATCHUP_MS } from '../site/home.mjs';
import * as C from '../site/collected.mjs';
import { live } from '../site/live.mjs';

const tx = (n) => `0x${n.toString(16).padStart(64, '0')}`;

/** The feed's own steps on a draw: take what is read when the catch-up is open, then split rows from the bar. */
function feed(opts) {
  const s = { cut: { block: 1000, time: 1000 }, items: [], c: catchUp(opts) };
  s.draw = () => {
    if (s.c.open()) { s.cut = acceptCut(s.cut, s.items, []); s.c.taken(); }
    const rows = s.items.filter((i) => !isNewer(i, s.cut)).sort((a, b) => b.time - a.time);
    return { rows: rows.map((r) => r.tx), bar: s.items.length - rows.length };
  };
  return s;
}

test('a source that answers at 8 seconds with two rows older than "now" puts them in place with no bar', () => {
  let t = 0; let notes = false;
  const s = feed({ clock: () => t, notes: () => notes });
  s.items = [{ kind: 'tx', tx: tx(1), block: 999, time: 999 }];
  t = 300; assert.deepEqual(s.draw(), { rows: [tx(1)], bar: 0 });
  // 4 s: the sites answer, and the chain's newest row joins; the notes' index is still being read
  t = 4000; s.items.push({ kind: 'tx', tx: tx(5), block: 1050, time: 1600 }); s.c.answer('sites');
  assert.deepEqual(s.draw(), { rows: [tx(5), tx(1)], bar: 0 });
  // 8 s: the chain's last range answers with two rows older than the one on top
  t = 8000; s.items.push({ kind: 'tx', tx: tx(2), block: 1010, time: 1120 }, { kind: 'tx', tx: tx(3), block: 1020, time: 1240 }); s.c.answer('chain');
  assert.deepEqual(s.draw(), { rows: [tx(5), tx(3), tx(2), tx(1)], bar: 0 }, 'in time order, no bar');
  // 9 s: the last source answers; its draw still takes its row, and a row after it is new
  t = 9000; notes = true; s.items.push({ kind: 'tx', tx: tx(4), block: 1030, time: 1360 });
  assert.equal(s.draw().bar, 0);
  t = 9500; s.items.push({ kind: 'tx', tx: tx(6), block: 1060, time: 1720 });
  assert.equal(s.draw().bar, 1, 'a row after the first catch-up waits behind the bar');
});

test('a source silent for 15 seconds is not waited for; a visitor who scrolls, opens or types ends the catch-up', () => {
  let t = 0;
  const s = feed({ clock: () => t });
  s.draw(); s.c.answer('chain'); s.draw();
  t = CATCHUP_MS - 1; s.items.push({ kind: 'tx', tx: tx(1), block: 1001, time: 1001 });
  assert.equal(s.draw().bar, 0);
  t = CATCHUP_MS; s.items.push({ kind: 'tx', tx: tx(2), block: 1002, time: 1002 });
  assert.equal(s.draw().bar, 1);
  const v = feed({ clock: () => 0 });
  v.draw(); v.c.end(); v.items.push({ kind: 'tx', tx: tx(3), block: 1003, time: 1003 });
  assert.equal(v.draw().bar, 1);
  assert.match(readFileSync(new URL('../site/home.mjs', import.meta.url), 'utf8'), /addEventListener\?\.\('input', endSettle, settleOpts\)/);
});

const APP = `0x${'a1'.repeat(20)}`; const ME = `0x${'b2'.repeat(20)}`; const ZERO = `0x${'0'.repeat(40)}`;
const mint = (id, n) => ({ app: APP, contract: APP, event: 'Transfer', tx: tx(n), logIndex: 1, block: n, time: n, args: { from: ZERO, to: ME, tokenId: id } });
const wishEv = (id, n, wish) => ({ app: APP, contract: APP, event: 'Contributed', tx: tx(n), logIndex: 2, block: n, time: n, args: { tokenId: id, wish } });

test('a wish tile holds the first 60 characters of the wish, as plain text, over "#" and the id', () => {
  const long = `<b>add</b> little characters\nthat can walk ${'and swim '.repeat(12)}`;
  const list = C.collectedOf([mint('6', 20), wishEv('6', 20, long), mint('4', 10), wishEv('4', 10, 'short wish')], ME);
  const [g] = C.collectedGroups(list, { media: { [`mint:${APP}:4`]: { src: null, text: 'changeme\nshort wish' } }, namesOf: () => ['Changeme'] });
  assert.deepEqual(g.pieces.map((p) => p.name), ['#6', '#4']);
  const w = C.tileWords(g.pieces[0].words);
  assert.equal(Array.from(w.text).length, 60); assert.equal(w.cut, true);
  assert.match(w.text, /^<b>add<\/b> little characters that can walk and swim/, 'one line, its characters as they are');
  assert.deepEqual(C.tileWords(g.pieces[1].words), { text: 'short wish', cut: false });
});

test('a label is the token\'s own name, else "#" and its id, never only the app\'s name', () => {
  const x = { app: APP, c: APP, id: '3' }; const k = `mint:${APP}:3`; const names = () => ['Changeme', 'changeme'];
  const name = (m) => C.pieceName(x, { [k]: m }, null, names);
  assert.equal(name({ src: null, text: 'changeme' }).name, '#3');
  assert.equal(name(undefined).name, '#3');
  const said = name({ src: null, text: 'changeme\nstart fresh: a 3d island' });
  assert.equal(said.name, '#3'); assert.equal(said.words, 'start fresh: a 3d island');
  assert.deepEqual([name({ src: null, text: 'Keel Note #0433\na note' }).name, name({ src: null, text: 'Keel Note #0433\na note' }).words], ['Keel Note #0433', '']);
  assert.equal(name({ src: 'media/x.webp', text: 'changeme' }).name, '#3', 'a picture does not tell its label apart');
});

test('the live read says when every app event is read, before pictures and deliveries; a range not read says so', async () => {
  const seen = [];
  const state = { apps: {}, abiList: [], snapTo: 100, media: {} };
  const opts = { fetch: async () => new Response('{"launches":[],"result":[]}'), getBlock: async () => ({ number: 110, time: 5 }), maxPosts: 0,
    onHead: () => seen.push('head'), onEvents: (r) => seen.push(`events:${r.partial ? 'partial' : 'all'}`) };
  await live(state, { ...opts, readEvents: async () => [] }); seen.push('end');
  assert.deepEqual(seen, ['head', 'events:all', 'end']);
});
