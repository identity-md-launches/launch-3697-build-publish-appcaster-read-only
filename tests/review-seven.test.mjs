// Review of the 16 dec fix pass: a late sites result during a press, picture owners across filtered views,
// a focus-only Tab in the first seconds, and a pointer that left the feed before an early merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placePictures, groupKey } from '../site/feed.mjs';

const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const IMG = 'ipfs://bafyexamplecid/door20.png';
const media = {};
for (const id of ['1', '2', '3', '4']) media[`mint:${SV}:${id}`] = { img: IMG, src: 'media/door20.webp' };
const mintRow = (n, id) => ({ kind: 'tx', said: true, who: 'person', tx: `0x${String(n).repeat(64).slice(0, 64)}`, app: SV, events: [{ logIndex: n }], mints: [{ app: SV, contract: SV, tokenId: id, args: { tokenId: id } }] });
const swarmPic = (id) => ({ kind: 'swarmrow', k: 'pic', n: 1, img: IMG, id, thumb: 'media/door20.webp' });
const modes = (rows) => Object.fromEntries(rows.map((g) => [groupKey(g), g.picMode]));

test('a picture keeps its owner from the unfiltered feed in every filtered view', () => {
  const a = mintRow(1, '1'); const pic = swarmPic('pic-20798'); const b = mintRow(2, '2'); const c = mintRow(3, '3');
  const all = [a, pic, b, c];
  const memo = new Map();
  placePictures([...all], all, media, memo);
  const first = modes(all);
  assert.equal(pic.picMode, 'big', 'the swarm row that draws the picture owns it');
  // "with pictures": a view without the swarm row, then one without the first rows
  placePictures([a, b], all, media, memo, { filtered: true });
  assert.equal(a.picMode, 'thumb'); assert.equal(b.picMode, 'thumb');
  placePictures([pic, c], all, media, memo, { filtered: true });
  assert.equal(pic.picMode, 'big'); assert.equal(c.picMode, 'thumb');
  // back to everything: every row as on the first draw
  placePictures([...all], all, media, memo);
  assert.deepEqual(modes(all), first);
});

test('a later, older row or a swarm result learned later does not move the owner', () => {
  const a = mintRow(1, '1'); const b = mintRow(2, '2');
  const memo = new Map();
  placePictures([a, b], [a, b], media, memo);
  assert.deepEqual([a.picMode, b.picMode], ['thumb', 'big']);
  const older = mintRow(4, '4'); const pic = swarmPic('pic-1');
  const all = [a, pic, b, older];
  placePictures([...all], all, media, memo);
  assert.deepEqual([a.picMode, pic.picMode, b.picMode, older.picMode], ['thumb', 'thumb', 'big', 'thumb']);
});

test('an unfiltered first page that does not reach the oldest row gives it to the newest row on the page, for good', () => {
  const a = mintRow(1, '1'); const b = mintRow(2, '2'); const old = mintRow(4, '4');
  const all = [a, b, old];
  const memo = new Map();
  placePictures([a, b], all, media, memo);
  assert.deepEqual([a.picMode, b.picMode], ['big', 'thumb']);
  placePictures([...all], all, media, memo);
  assert.deepEqual([a.picMode, b.picMode, old.picMode], ['big', 'thumb', 'thumb'], '"show more" keeps it on the same row');
});

test('the about chooser keeps each option by data-target and holds a fill while an option is pressed', () => {
  const src = read('notes.mjs');
  assert.doesNotMatch(src, /list\.replaceChildren\(/, 'the buttons are never all replaced');
  assert.match(src, /if \(pressed && list\.contains\(pressed\)\) \{ pending = true; return; \}/);
  assert.match(src, /list\.addEventListener\('pointerdown'/);
  assert.match(src, /if \(li === at\) at = at\.nextSibling; else list\.insertBefore\(li, at\);/);
});

test('the settling window stays open on Tab; a pointer that left the feed is not kept', () => {
  const src = read('home.mjs');
  const at = src.indexOf("win.addEventListener?.('keydown', (e) => {\n    const t = e?.target;");
  const line = at < 0 ? null : src.slice(at, src.indexOf('}, { capture: true });', at));
  assert.ok(line, 'the keydown rule is found');
  assert.doesNotMatch(line, /Tab/);
  assert.match(line, /Page\(\?:Up\|Down\)/);
  assert.match(src, /root\.addEventListener\?\.\('pointerleave', \(\) => \{ hoverKey = null; \}/);
  assert.match(src, /!li\.matches\(':hover'\)/);
  assert.match(src, /placePictures\(feed\.slice\(start, start \+ shown\), all, media, opts\.picMemo \|\| null, \{ filtered: filter !== 'all' \}\)/);
});

test('a press on the note box or a chooser holds the home redraw until its click', () => {
  const src = read('home.mjs');
  assert.match(src, /const draw = \(\) => \{ if \(pressed\(\)\) \{ drawLater = true; return; \} drawPage\(\);/);
  assert.match(src, /closest\?\.\('\[data-compose\], \.about'\)/);
  assert.match(src, /win\.addEventListener\?\.\('click', \(\) => unpress\(0\)/);
});
