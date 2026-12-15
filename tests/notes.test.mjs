// Sidenotes: encoding matches sidenotes.js 1.1, decoding of a real log, what shows, the cost line, the second node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePost, decodeNote, addNotes, noteShows, likesOf, costWords, bytesOf, _store, ZERO_ID } from '../site/notes.mjs';
import { withSecond } from '../site/chain.mjs';

test('post() calldata is the same as sidenotes.js encodePost', () => {
  // encodePost("hi", "t", 0x0, 0) from sidenotes.js 1.1
  assert.equal(encodePost('hi', 't', ZERO_ID, 0), '0xa117a895' + '0'.repeat(62) + '80' + '0'.repeat(62) + 'c0' + '0'.repeat(64) + '0'.repeat(64)
    + '0'.repeat(63) + '2' + '6869' + '0'.repeat(60) + '0'.repeat(63) + '1' + '74' + '0'.repeat(62));
});

const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const str = (s) => { const b = Buffer.from(s); let h = b.toString('hex'); while (h.length % 64) h += '0'; return word(b.length) + h; };
const log = (id, author, kind, parent, target, text, block) => {
  const t = str(target);
  return { topics: ['0x94', `0x${word(id)}`, `0x${'0'.repeat(24)}${author}`, '0x00'], blockNumber: `0x${block.toString(16)}`, logIndex: '0x0', transactionHash: `0x${word(id + 1000)}`,
    data: `0x${parent.replace(/^0x/, '')}${word(kind)}${word(0)}${word(0)}${word(0)}${word(id)}${word(256)}${word(256 + t.length / 2)}${t}${str(text)}` };
};
test('notes decode; a hide by its author stops a note showing; likes count once per author', () => {
  const A = 'a'.repeat(40); const B = 'b'.repeat(40);
  const n1 = decodeNote(log(1, A, 0, ZERO_ID, 'eip155:1:0x6225e2eacdf209fa4c28c14e645135176b805898', '<b>hi</b> https://x.y', 100));
  assert.equal(n1.text, '<b>hi</b> https://x.y');
  assert.equal(n1.author, `0x${A}`);
  const l1 = decodeNote(log(2, B, 1, n1.id, n1.target, '', 101));
  const l2 = decodeNote(log(3, B, 1, n1.id, n1.target, '', 102));
  const hideByOther = decodeNote(log(4, B, 2, n1.id, n1.target, '', 103));
  addNotes([n1, l1, l2, hideByOther]);
  assert.equal(likesOf(n1.id).size, 1);
  assert.equal(noteShows(n1), true);
  assert.equal(noteShows(l1), false);
  addNotes([decodeNote(log(5, A, 2, n1.id, n1.target, '', 104))]);
  assert.equal(noteShows(n1), false);
  assert.equal(_store.notes.length, 5);
});
test('the cost line: a range from 3 or more receipts, else gas only', () => {
  assert.equal(costWords([4.6, 12, 19.2]), 'recent notes cost 5 to 19 cents · public forever');
  assert.equal(costWords([4.6, 12]), 'posting costs gas · public forever');
  assert.equal(costWords([120, 150, 130]), 'recent notes cost $1.20 to $1.50 · public forever');
  assert.equal(bytesOf('é'), 2);
});
test('a node call unanswered after the wait goes to the second node', async () => {
  const slow = () => new Promise((r) => setTimeout(() => r('first'), 200));
  assert.equal(await withSecond(slow, async () => 'second', 20), 'second');
  assert.equal(await withSecond(async () => 'first', async () => 'second', 20), 'first');
  assert.equal(await withSecond(async () => { throw new Error('down'); }, async () => 'second', 1000), 'second');
  const range = Object.assign(new Error('range'), { rangeLimit: true });
  await assert.rejects(withSecond(async () => { throw range; }, async () => 'second', 1000), /range/);
});
