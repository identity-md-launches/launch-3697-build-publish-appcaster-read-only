// Fix pass on notes: a note's replies, the people behind notes, times read after the notes, a split block range
// drawn half by half, the fresh-snapshot rule, the notes filter that always stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addNotes, repliesOf, notePeople, notesBy, readTimes, noteTime, _store, SIDENOTES, ZERO_ID } from '../site/notes.mjs';
import { readEvents, eventTopic } from '../site/chain.mjs';
import { FRESH_SNAPSHOT, availableFilters, HOME_FILTERS } from '../site/home.mjs';

const A = `0x${'a'.repeat(40)}`; const B = `0x${'b'.repeat(40)}`; const C = `0x${'c'.repeat(40)}`;
const id = (n) => `0x${n.toString(16).padStart(64, '0')}`;
const target = `eip155:1:${SIDENOTES}`;
const note = (n, author, block, { parent = ZERO_ID, kind = 0 } = {}) => ({ id: id(n), author, parent, kind, target, text: `note ${n}`, block, logIndex: 0, tx: id(n + 9000) });

test('a note\'s replies are its replies only (and replies to them), never the note itself or other notes on the thing', () => {
  addNotes([
    note(1, A, 100), // the note
    note(2, B, 101, { parent: id(1) }), // a reply to it
    note(3, C, 102, { parent: id(2) }), // a reply to the reply
    note(4, B, 103), // another note on the same thing
    note(5, C, 104, { parent: id(1), kind: 1 }), // a like: not a reply
  ]);
  assert.deepEqual(repliesOf(id(1)).map((n) => n.id), [id(2), id(3)]);
  assert.deepEqual(repliesOf(id(4)), [], 'a note with no replies reads "reply"');
});

test('the people behind notes: notes, replies, likes and hides all count for the wallet that wrote them', () => {
  const people = notePeople();
  assert.deepEqual(people.map((r) => [r.addr, r.count]), [[C, 2], [B, 2], [A, 1]]);
  assert.deepEqual(people[0].apps, [[SIDENOTES, 2]]);
  const mine = notesBy(C);
  assert.equal(mine.events, 2, 'a like is one of its Sidenotes events');
  assert.deepEqual(mine.rows.map((r) => r.note.id), [id(3)], 'only notes and replies are rows');
});

test('times are read after the notes are drawn, each block on its own: a slow block holds back no other', async () => {
  let release; const slow = new Promise((r) => { release = r; });
  const ask = async (m, [hex]) => (parseInt(hex, 16) === 100 ? slow.then(() => ({ timestamp: '0x10' })) : { timestamp: '0x20' });
  const all = readTimes(ask);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(noteTime(_store.byId.get(id(2))), 0x20, 'a fast block has its time');
  assert.equal(noteTime(_store.byId.get(id(1))), null, 'the slow one is still being read');
  release(); await all;
  assert.equal(noteTime(_store.byId.get(id(1))), 0x10);
  assert.match(readFileSync(new URL('../site/notes.mjs', import.meta.url), 'utf8'), /if \(addNotes\(ns\)\) \{ changed\(\); readTimes\(\); \}/, 'the walk does not wait for times');
});

test('a split block range gives each half its rows as that half answers', async () => {
  const abi = [{ type: 'event', name: 'Ping', anonymous: false, inputs: [{ name: 'n', type: 'uint256', indexed: false }] }];
  const app = `0x${'1'.repeat(40)}`;
  const topic = eventTopic(abi[0]);
  let releaseHigh; const high = new Promise((r) => { releaseHigh = r; });
  const parts = [];
  const answer = async (call) => {
    if (call.method === 'eth_getLogs') {
      const a = parseInt(call.params[0].fromBlock, 16); const b = parseInt(call.params[0].toBlock, 16);
      if (b - a + 1 > 50) return { jsonrpc: '2.0', id: call.id, error: { code: -32600, message: 'query exceeds max block range 50' } };
      if (a > 50) await high; // the upper half is slow
      return { jsonrpc: '2.0', id: call.id, result: [{ address: app, topics: [topic], data: `0x${'0'.repeat(63)}1`, blockNumber: `0x${a.toString(16)}`, logIndex: '0x0', transactionHash: id(a) }] };
    }
    if (call.method === 'eth_getBlockByNumber') return { jsonrpc: '2.0', id: call.id, result: { timestamp: '0x5', number: call.params[0] } };
    return { jsonrpc: '2.0', id: call.id, result: null };
  };
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const out = Array.isArray(body) ? await Promise.all(body.map(answer)) : await answer(body);
    return { ok: true, status: 200, json: async () => out, text: async () => JSON.stringify(out) };
  };
  const done = readEvents({ apps: [app], abis: { [app]: abi }, fromBlock: 1, toBlock: 100, fetch, rpcUrl: 'https://rpc.test', retries: 0, retryDelayMs: 1, onPart: (p) => parts.push(p) });
  for (let i = 0; i < 50 && !parts.length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(parts.length, 1, 'the half that answered is out before the slow half');
  assert.equal(parts[0].from, 1);
  assert.equal(parts[0].events.length, 1);
  releaseHigh();
  const all = await done;
  assert.equal(all.length, 2, 'the whole range is still returned at the end');
  assert.equal(parts.length, 2);
});

test('a snapshot under three hours old draws its rows at once', () => {
  assert.equal(FRESH_SNAPSHOT, 3 * 3600);
  assert.match(readFileSync(new URL('../site/home.mjs', import.meta.url), 'utf8'), /clock\(\) - newestAt\(\) > FRESH_SNAPSHOT\) state\.wait = 'head'/);
});

test('the notes filter stays when there are no notes', () => {
  const groups = [{ kind: 'tx' }];
  const offered = availableFilters(HOME_FILTERS, groups, (g, k) => k === 'notes' || k === 'all');
  assert.ok(offered.some((f) => f.key === 'notes'));
  assert.match(readFileSync(new URL('../site/home.mjs', import.meta.url), 'utf8'), /k === 'notes' \|\| filterFeed/);
});

test('footer and description', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta name="description" content="a feed of what people make and mint in ethereum imd apps, with public notes\.">/);
  assert.match(html, /<p>wallet only for posting notes<\/p>/);
  assert.doesNotMatch(html, /read-only/);
});
