// The profile's "collected" tab and activity strip (site/collected.mjs): pieces grouped per app, copies folded,
// the 30-day strip and the start box's open door.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../site/collected.mjs';
import { parseRoute } from '../site/views.mjs';

const W = '0x1111111111111111111111111111111111111111';
const ZERO = `0x${'0'.repeat(40)}`;
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const DAILY = '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5';
const tx = (i) => `0x${i.toString(16).padStart(64, '0')}`;
const T0 = Date.UTC(2026, 11, 1) / 1000;

function doors(n) {
  const out = [];
  for (let d = 1; d <= n; d++) {
    out.push({ app: SV, event: 'Transfer', block: 100 + d, logIndex: 1, tx: tx(d), time: T0 + d * 86400, args: { from: ZERO, to: W, tokenId: String(50 + d) }, tokenId: String(50 + d) });
    out.push({ app: SV, event: 'Taken', block: 100 + d, logIndex: 2, tx: tx(d), time: T0 + d * 86400, args: { day: String(d), wallet: W, tokenId: String(50 + d) } });
  }
  return out;
}
function issues(n, copies = {}) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push({ app: DAILY, event: 'TransferSingle', block: 200 + i, logIndex: 0, tx: tx(1000 + i), time: T0 + i * 3600, args: { operator: W, from: ZERO, to: W, id: String(40 + i), value: String(copies[i] || 1) }, tokenId: String(40 + i) });
  }
  return out;
}
const media = {};
for (let d = 1; d <= 8; d++) media[`mint:${SV}:${50 + d}`] = { src: `media/door${d}.webp`, text: `Swarmvent Calendar door ${d} #${50 + d}\nan onchain advent calendar of 24 doors.`, w: 640, h: 640 };
for (let i = 1; i <= 5; i++) media[`mint:${DAILY}:${40 + i}`] = { src: `media/issue${i}.webp`, text: `The IMD Daily | Issue #${50 + i} | headline`, w: 340, h: 480 };

test('a wallet with 8 doors and 5 issues shows two cards with 8 and 5 tiles, newest app first', () => {
  const list = C.collectedOf([...doors(8), ...issues(5)], W);
  const g = C.collectedGroups(list, { media });
  assert.equal(g.length, 2);
  assert.deepEqual(g.map((x) => x.app), [DAILY, SV]); // the issues are the newer pieces (blocks 201-205)
  assert.equal(g[0].pieces.length, 5);
  assert.equal(g[1].pieces.length, 8);
  assert.equal(g[1].count, '8 doors of 24');
  assert.equal(g[0].count, '5 issues');
  assert.equal(g[1].pieces[0].name, 'door 8'); // newest first
  assert.equal(g[0].pieces[0].name, 'issue #55');
  assert.equal(C.pieceCount(g), 13);
  assert.equal(g[1].pieces[0].src, 'media/door8.webp');
});

test('two copies of one issue show one tile with ×2 (a count of copies)', () => {
  const evs = [...issues(1), { ...issues(1)[0], tx: tx(5000), block: 300 }]; // the same issue delivered twice
  const g = C.collectedGroups(C.collectedOf(evs, W), { media });
  assert.equal(g[0].pieces.length, 1);
  assert.equal(g[0].pieces[0].n, 2);
  const one = C.collectedGroups(C.collectedOf(issues(1, { 1: 2 }), W), { media }); // one ERC-1155 mint of value 2
  assert.equal(one[0].pieces[0].n, 2);
});

test('only mints to this wallet count; other apps without names read "pieces"; no picture leaves src null', () => {
  const other = '0x2222222222222222222222222222222222222222';
  const app = '0x3333333333333333333333333333333333333333';
  const evs = [
    { app, event: 'Transfer', block: 5, logIndex: 0, tx: tx(9), time: T0, args: { from: ZERO, to: W, tokenId: '7' } },
    { app, event: 'Transfer', block: 6, logIndex: 0, tx: tx(10), time: T0, args: { from: ZERO, to: other, tokenId: '8' } },
    { app, event: 'Transfer', block: 7, logIndex: 0, tx: tx(11), time: T0, args: { from: other, to: W, tokenId: '9' } },
  ];
  const g = C.collectedGroups(C.collectedOf(evs, W), { media: {} });
  assert.equal(g.length, 1);
  assert.equal(g[0].count, '1 piece');
  assert.equal(g[0].pieces[0].name, '#7');
  assert.equal(g[0].pieces[0].src, null);
});

test('build and live entries merge without counting a mint twice', () => {
  const a = C.collectedOf(doors(3), W);
  assert.equal(C.mergeCollected(a, a, C.collectedOf(doors(4), W)).length, 4);
});

test('the strip has exactly 30 squares, today at the right, and the count equals the ink squares', () => {
  const now = Date.UTC(2026, 11, 17, 12) / 1000;
  const today = C.dayOf(now);
  const days = [today, today - 1, today - 5, today - 29, today - 30, today - 400];
  const s = C.stripDays(days, now);
  assert.equal(s.length, 30);
  assert.equal(s[29].day, today);
  assert.equal(s[0].day, today - 29);
  assert.equal(s.filter((d) => d.on).length, 4); // today - 30 and older fall outside the strip
  assert.equal(C.stripDays([], now).filter((d) => d.on).length, 0);
  assert.equal(C.dayOf(Date.UTC(2026, 11, 17, 23, 59) / 1000), C.dayOf(Date.UTC(2026, 11, 17, 0, 0) / 1000)); // UTC days
});

test('since words and the open door', () => {
  const now = Date.UTC(2026, 11, 17) / 1000;
  assert.equal(C.sinceWords(Date.UTC(2026, 11, 2, 5) / 1000, now), '2 dec');
  assert.equal(C.sinceWords(Date.UTC(2025, 10, 2) / 1000, now), '2 nov 2025');
  assert.equal(C.openDoor(now), 17);
  assert.equal(C.openDoor(Date.UTC(2026, 11, 25) / 1000), null);
  assert.equal(C.openDoor(Date.UTC(2026, 10, 5) / 1000), null);
});

test('the collected tab has its own route', () => {
  assert.equal(parseRoute(`#/profile/${W}?view=collected`).view, 'collected');
  assert.equal(parseRoute(`#/profile/${W}`).view, 'latest');
});

// ---------- review round on the collected tab ----------
const OTHER = '0x946406805023f1b268f3cc9190eb9ff91a566973';
const REG = '0x2222222222222222222222222222222222222222';

test('a mint attributed to the wallet (its minter) counts, whoever received it, and once', () => {
  const ev = { app: REG, event: 'Transfer', person: W, block: 900, logIndex: 4, tx: tx(9), time: T0, args: { from: ZERO, to: OTHER, tokenId: '8' }, tokenId: '8' };
  const list = C.collectedOf([ev, { ...ev }], W);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, '8');
  assert.equal(C.collectedOf([ev], OTHER).length, 1); // the recipient keeps it too
  assert.equal(C.collectedOf([{ ...ev, person: OTHER }], W).length, 0); // neither minter nor recipient
  assert.equal(C.mergeCollected(C.collectedOf([ev], W), C.collectedOf([ev], W)).length, 1);
});

test('apps whose newest pieces share a block are ordered by log index', () => {
  const sv = { app: SV, event: 'Transfer', block: 500, logIndex: 10, tx: tx(50), time: T0, args: { from: ZERO, to: W, tokenId: '60' }, tokenId: '60' };
  const dl = { app: DAILY, event: 'TransferSingle', block: 500, logIndex: 20, tx: tx(51), time: T0, args: { from: ZERO, to: W, id: '70', value: '1' }, tokenId: '70' };
  assert.deepEqual(C.collectedGroups(C.collectedOf([sv, dl], W)).map((g) => g.app), [DAILY, SV]);
  assert.deepEqual(C.collectedGroups(C.collectedOf([{ ...sv, logIndex: 30 }, dl], W)).map((g) => g.app), [SV, DAILY]);
});

test('a fixed set keeps its size when no piece brings metadata', () => {
  const list = C.collectedOf(doors(1), W);
  assert.equal(C.collectedGroups(list).at(0).count, '1 door');
  assert.equal(C.collectedGroups(list, { setOf: (a) => (a === SV ? 24 : null) }).at(0).count, '1 door of 24');
});

test('the open door follows the calendar\'s one season (1 to 24 december 2026)', () => {
  assert.equal(C.openDoor(Date.UTC(2026, 11, 1, 0, 0, 1) / 1000), 1);
  assert.equal(C.openDoor(Date.UTC(2026, 11, 24, 23, 59) / 1000), 24);
  assert.equal(C.openDoor(Date.UTC(2027, 11, 17, 1, 10) / 1000), null);
  assert.equal(C.openDoor(Date.UTC(2025, 11, 17) / 1000), null);
});

test('a long piece name is kept whole', () => {
  const x = { c: REG, id: '3' };
  assert.equal(C.pieceName(x, { [`mint:${REG}:3`]: { text: 'The Same Beads, Another Thread\nmore' } }).name, 'The Same Beads, Another Thread');
});
