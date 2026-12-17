// Fix pass of 16 dec: the "about" pick on a phone, the top button names the pick, a row's switch keeps its draft,
// picture modes stay put across redraws, and the first draw shows every known row (no "N new · show").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placePictures, drawsPicture } from '../site/feed.mjs';
import { acceptCut, isNewer, CATCHUP_MS } from '../site/home.mjs';
import { addResults } from '../site/actors.mjs';

const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const T = `0x${'4a'.repeat(32)}`;
const IMG = 'ipfs://bafyexamplecid/door15.png';
const media = { [`mint:${SV}:106`]: { img: IMG, src: 'media/door15.webp' }, [`mint:${SV}:90`]: { img: IMG, src: 'media/door15.webp' } };
const mintRow = (tx, id, logIndex) => ({ kind: 'tx', said: true, who: 'person', tx, app: SV, events: [{ logIndex }], mints: [{ app: SV, contract: SV, tokenId: id, args: { tokenId: id } }] });

test('a picture is large on the same row on the first draw and after a redraw that learns the swarm result', () => {
  const opened = mintRow(`0x${'6e'.repeat(32)}`, '106', 1);
  const swarm = { kind: 'tx', said: true, who: 'swarm', tx: T, app: SV, events: [{ logIndex: 752 }], mints: [] };
  const memo = new Map();
  const feed = [opened, swarm];
  placePictures([...feed], feed, media, memo);
  assert.equal(opened.picMode, 'big');
  assert.equal(swarm.picMode, null, 'the swarm result is not read yet: no picture');
  // the result is read live after the first draw: the redraw keeps the large picture where it was
  addResults({ [T]: { src: 'https://ipfs.io/ipfs/bafyexamplecid/door15.png', img: IMG, name: 'door 15' } });
  assert.equal(drawsPicture(swarm), true);
  placePictures([...feed], feed, media, memo);
  assert.equal(opened.picMode, 'big', 'same mode as on the first draw');
  assert.equal(swarm.picMode, 'thumb');
  // a filtered page without that row does not move it for good
  placePictures([swarm], feed, media, memo);
  placePictures([...feed], feed, media, memo);
  assert.equal(opened.picMode, 'big');
});

test('a swarm row that draws no picture never takes it: the newest row about it keeps it large', () => {
  const newest = mintRow(`0x${'01'.repeat(32)}`, '106', 1);
  const silent = { kind: 'swarmrow', k: 'pic', n: 1, img: IMG, id: 'pic-1', thumb: null };
  const oldest = mintRow(`0x${'02'.repeat(32)}`, '90', 2);
  const feed = [newest, silent, oldest];
  assert.equal(drawsPicture(silent), false);
  placePictures([...feed], feed, media);
  assert.deepEqual(feed.map((g) => g.picMode), ['big', 'thumb', 'thumb']);
});

test('saved rows 23 hours old and 10 newer rows known at first draw: all join, the newest first, no bar', () => {
  const now = 1797400000; const cutBlock = 1000;
  const saved = Array.from({ length: 50 }, (_, i) => ({ kind: 'tx', tx: `0x${(i + 1).toString(16).padStart(64, '0')}`, block: cutBlock - i, time: now - 23 * 3600 - i * 60 }));
  const newer = Array.from({ length: 10 }, (_, i) => ({ kind: 'tx', tx: `0x${(i + 100).toString(16).padStart(64, '0')}`, block: cutBlock + 10 - i, time: now - i * 600 }));
  const cut = { block: cutBlock, time: now - 23 * 3600 };
  const all = [...saved, ...newer];
  assert.equal(all.filter((i) => isNewer(i, cut)).length, 10, 'before: 10 would wait behind the bar');
  const c = acceptCut(cut, all, []);
  const shown = all.filter((i) => !isNewer(i, c)).sort((a, b) => b.block - a.block);
  assert.equal(all.filter((i) => isNewer(i, c)).length, 0, 'nothing waits: no "N new · show"');
  assert.equal(shown.length, 60);
  assert.equal(shown[0], newer[0], 'the first row is the newest of the 10');
  // a row read after the window still waits behind the bar
  assert.equal(isNewer({ kind: 'tx', tx: `0x${'ff'.repeat(32)}`, block: cutBlock + 20 }, c), true);
  assert.equal(CATCHUP_MS, 15000);
});

test('a draw accepts known rows during the first catch-up; it ends on real scrolling, opening a thread or typing', () => {
  const src = read('home.mjs');
  assert.match(src, /if \(state\.cut && catching\.open\(\)\) \{\n\s+acceptKnown\(\);\n\s+catching\.taken\(\);/);
  assert.match(src, /win\.addEventListener\?\.\('scroll', settle\.scrolled, settleOpts\);/);
  assert.doesNotMatch(src, /\['wheel', 'touchmove', 'hashchange'\]/);
  assert.match(src, /picMemo, onShowNew: showNew/);
});

test('the about chooser: one delegated click listener, a list left alone for the same answers, phone-safe field', () => {
  const src = read('notes.mjs');
  assert.match(src, /list\.addEventListener\('click', \(e\) => \{\n\s+const b = e\.target\?\.closest\?\.\('button\[data-target\]'\)/);
  assert.doesNotMatch(src, /b\.addEventListener\('click', \(\) => \{ close\(false\); onPick/);
  assert.match(src, /const same = shown != null && rows\.length === shown\.length && rows\.every\(\(r, i\) => r\[0\] === shown\[i\]\)/);
  assert.match(src, /autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false'/);
  assert.match(read('style.css'), /@media \(max-width: 719px\) \{ \.about-q \{ font-size: var\(--fs-m\); \} \}/);
  assert.match(read('style.css'), /--fs-m: 16px/);
});

test('the top button names the pick; a row switch carries the draft and focuses the box', () => {
  const src = read('notes.mjs');
  assert.match(src, /const want = p \? `about: \$\{p\.name\}` : 'about…';/);
  assert.match(src, /DRAFTS\.set\(nk, typed\); if \(old\) DRAFTS\.delete\(old\);/);
  assert.match(src, /\(ta \|\| li\.querySelector\?\.\(`\[data-focus="\$\{key\}:about"\]`\)\)\?\.focus\?\.\(\{ preventScroll: true \}\)/);
});
