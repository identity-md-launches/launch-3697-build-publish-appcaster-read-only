// Fix pass on notes: a note's replies, the people behind notes, times read after the notes, a split block range
// drawn half by half, the fresh-snapshot rule, the notes filter that always stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addNotes, repliesOf, notePeople, notesBy, readTimes, noteTime, rowSubject, _store, SIDENOTES, ZERO_ID } from '../site/notes.mjs';
import { readEventsChunked } from '../site/live.mjs';
import { readEvents, eventTopic } from '../site/chain.mjs';
import { FRESH_SNAPSHOT, availableFilters, HOME_FILTERS, captureFocus, restoreFocus } from '../site/home.mjs';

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

test('the build\'s rows are drawn at once: no placeholder rows, newer rows wait behind "N new · show"', () => {
  assert.equal(FRESH_SNAPSHOT, 3 * 3600);
  const src = readFileSync(new URL('../site/home.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /state\.wait = 'head'/);
  assert.match(src, /\$\{freshN\} new · show/);
});

test('the notes filter stays when there are no notes, and in a feed with no rows at all', () => {
  const keep = ['all', 'notes'];
  assert.deepEqual(availableFilters(HOME_FILTERS, [], () => false, keep).map((f) => f.key), keep);
  assert.ok(availableFilters(HOME_FILTERS, [{ kind: 'tx' }], () => false, keep).some((f) => f.key === 'notes'));
  assert.deepEqual(availableFilters(HOME_FILTERS, [], () => false).map((f) => f.key), ['all'], 'the other lists keep their rule');
  assert.match(readFileSync(new URL('../site/home.mjs', import.meta.url), 'utf8'), /availableFilters\(HOME_FILTERS, all, .*\['all', 'notes'\]\)/);
});

// a node that refuses a wide range as "-32602 invalid argument 0" (not as a range limit): live.mjs splits it itself
const refusing = (held, asked = []) => async ({ fromBlock, toBlock }) => {
  asked.push(`${fromBlock}-${toBlock}`);
  if (toBlock - fromBlock + 1 > 50) throw new Error(`could not read blocks ${fromBlock}-${toBlock}: eth_getLogs: -32602 invalid argument 0`);
  if (held[fromBlock]) await held[fromBlock];
  return [{ block: fromBlock, logIndex: 0, tx: id(fromBlock) }];
};
for (const [slow, quick] of [[51, 1], [1, 51]]) {
  test(`a window refused as an invalid argument gives each half its rows as it answers (blocks from ${slow} slow)`, async () => {
    let release; const held = { [slow]: new Promise((r) => { release = r; }) };
    const parts = []; const asked = [];
    const done = readEventsChunked(refusing(held, asked), { fromBlock: 1, toBlock: 100, onPart: (p) => parts.push(p) });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(asked, ['1-100', '1-50', '51-100']);
    assert.deepEqual(parts.map((p) => p.events.map((e) => e.block)), [[quick]], 'out while the other half is still held');
    release();
    const all = await done;
    assert.deepEqual(all.map((e) => e.block), [51, 1], 'newest first, each once');
    assert.equal(all.readTo, 100); assert.equal(all.error, null);
    assert.equal(parts.length, 2);
  });
}
test('a half that fails ends the cursor before it; what the other half read is kept', async () => {
  const bad = (from) => async ({ fromBlock, toBlock }) => {
    if (toBlock - fromBlock + 1 > 50) throw new Error('eth_getLogs: -32602 invalid argument 0');
    if (fromBlock === from) throw new Error('eth_getLogs: network error: offline');
    return [{ block: fromBlock, logIndex: 0, tx: id(fromBlock) }];
  };
  const high = await readEventsChunked(bad(51), { fromBlock: 1, toBlock: 100 });
  assert.equal(high.readTo, 50); assert.match(high.error.message, /offline/); assert.deepEqual(high.map((e) => e.block), [1]);
  await assert.rejects(readEventsChunked(bad(1), { fromBlock: 1, toBlock: 100 }), /offline/, 'nothing read from the start: the pass fails');
  const later = await readEventsChunked(bad(101), { fromBlock: 1, toBlock: 200, chunk: 200 });
  assert.equal(later.readTo, 100); assert.deepEqual(later.map((e) => e.block), [151, 51, 1]);
});
test('rows the reader already gave out part by part are not given out again', async () => {
  const parts = [];
  const readEv = async ({ fromBlock, toBlock, onPart }) => {
    if (toBlock - fromBlock + 1 > 50) throw new Error('eth_getLogs: -32602 invalid argument 0');
    const ev = { block: fromBlock, logIndex: 0, tx: id(fromBlock) };
    onPart({ from: fromBlock, to: toBlock, events: [ev] });
    return [ev];
  };
  await readEventsChunked(readEv, { fromBlock: 1, toBlock: 100, onPart: (p) => parts.push(p.from) });
  assert.deepEqual(parts.sort((a, b) => a - b), [1, 51]);
});

test('a site row is about its app when the site belongs to an app (token, app, then site), else its site; a swarm work row is about its job', () => {
  const app = `0x${'f'.repeat(40)}`; const job = '303dfad5-73d8-40ac-8684-9e28084d206e';
  assert.equal(rowSubject({ kind: 'swarmrow', k: 'upd', host: 'christmastree.imd.site', app, job }, { [app]: { name: 'x' } }), `eip155:1:${app}`);
  assert.equal(rowSubject({ kind: 'swarmrow', k: 'new', host: 'a.imd.site', job }, {}), 'https://a.imd.site');
  assert.equal(rowSubject({ kind: 'swarmrow', k: 'pic', orderer: app, job }, {}), `imd:job:${job}`);
});

test('focus goes back to a control by its data-focus key when its words and class changed', () => {
  const button = (key, text, cls) => ({ tagName: 'BUTTON', className: cls, textContent: text, focused: false, getAttribute: (k) => (k === 'data-focus' ? key : null), focus() { this.focused = true; } });
  const was = button('notes-tab:notes', 'notes · 1', 'tab on');
  const doc = { activeElement: was };
  const root = { ownerDocument: doc, contains: (e) => e === was };
  const seen = captureFocus(root);
  doc.activeElement = null;
  const next = [button('notes-tab:activity', 'activity', 'tab'), button('notes-tab:notes', 'notes · 2', 'tab on')];
  assert.equal(restoreFocus(root, seen, { querySelectorAll: (s) => (s === 'button' ? next : []) }), next[1]);
  assert.ok(next[1].focused);
});

test('footer and description', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta name="description" content="a feed of what people make and mint in ethereum imd apps, with public notes\.">/);
  assert.match(html, /<p>wallet only for posting notes<\/p>/);
  assert.doesNotMatch(html, /read-only/);
});
