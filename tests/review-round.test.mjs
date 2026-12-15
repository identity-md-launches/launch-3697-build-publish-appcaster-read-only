// The review round of the 15 dec fix pass: notes past the feed's accepted cut wait behind "N new · show" (rows,
// replies and counts alike), and the build's notes ride in data/home.json so the first draw holds them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { addNotes, decodeNote, loadBuilt, acceptNotes, accepted, setCut, cutOf, noteGroups, repliesOf, threadCount, SIDENOTES, TOPIC, ZERO_ID } from '../site/notes.mjs';

const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const str = (s) => { const b = Buffer.from(s); let h = b.toString('hex'); while (h.length % 64) h += '0'; return word(b.length) + h; };
const log = (id, block, parent = ZERO_ID) => {
  const t = str(`eip155:1:${SIDENOTES}`);
  return { address: SIDENOTES, topics: [TOPIC, `0x${word(id)}`, `0x${'0'.repeat(24)}${'b'.repeat(40)}`, '0x00'], blockNumber: `0x${block.toString(16)}`, logIndex: '0x0', transactionHash: `0x${word(id + 9000)}`,
    data: `0x${parent.replace(/^0x/, '')}${word(0)}${word(0)}${word(0)}${word(0)}${word(id)}${word(256)}${word(256 + t.length / 2)}${t}${str(`note ${id}`)}` };
};
const B = 26700000;

test('a note and a reply past the accepted cut stay out of rows, replies and counts until "N new · show" accepts them', () => {
  // the build's note is accepted; notes read later wait, whatever their block, until the visitor presses show
  loadBuilt({ toBlock: B, logs: [log(701, B)], times: {} });
  addNotes([log(702, B + 1, `0x${word(701)}`), log(703, B + 2)].map(decodeNote));
  const subject = `eip155:1:${SIDENOTES}`;
  setCut(B);
  assert.equal(cutOf(), B);
  assert.ok(noteGroups().some((g) => g.note.id === `0x${word(701)}`));
  assert.ok(!noteGroups().some((g) => g.note.id === `0x${word(703)}`), 'a newer top-level note waits');
  assert.equal(repliesOf(`0x${word(701)}`).length, 0, 'a newer reply is not in the open replies panel');
  const before = threadCount(subject);
  // the feed still counts them for "N new · show"
  assert.ok(noteGroups(null, true).some((g) => g.note.id === `0x${word(703)}`));
  assert.equal(acceptNotes(), 2); // "show" pressed: exactly the two queued notes join
  assert.equal(repliesOf(`0x${word(701)}`).length, 1);
  assert.equal(threadCount(subject), before + 2);
  // a reply read after the press from a lower block (the index is walked newest first) still waits for the next press
  addNotes([log(704, B + 1, `0x${word(701)}`)].map(decodeNote));
  assert.equal(repliesOf(`0x${word(701)}`).length, 1, 'a late, lower-block reply is not let in by the earlier press');
  assert.ok(!accepted(decodeNote(log(704, B + 1, `0x${word(701)}`))));
  assert.equal(acceptNotes(), 1);
  assert.equal(repliesOf(`0x${word(701)}`).length, 2);
  setCut(null);
});

test('the build puts its notes into data/home.json beside the first rows', { skip: !existsSync('dist/data/home.json') }, () => {
  const home = JSON.parse(readFileSync('dist/data/home.json', 'utf8'));
  const built = JSON.parse(readFileSync('site/notes.json', 'utf8'));
  assert.ok(home.notes && Array.isArray(home.notes.logs));
  assert.equal(home.notes.logs.length, built.logs.length);
});
