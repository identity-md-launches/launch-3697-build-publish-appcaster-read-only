// Review fixes: the index walk (one block a read), the cost line from notes only, issue rows, profile wording, update titles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten } from '../site/home.mjs';
import { groupFeed, profileParts, updTitle, readsAlone } from '../site/feed.mjs';
import { readNotes, costLine, _store, _walk, rowSubject, SIDENOTES, TOPIC, ZERO_ID } from '../site/notes.mjs';

const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const str = (s) => { const b = Buffer.from(s); let h = b.toString('hex'); while (h.length % 64) h += '0'; return word(b.length) + h; };
const B0 = 26632000;
// one Note log: kind, block, prevGlobalBlock (word 4 of the data)
const log = (id, kind, block, prevGlobal, parent = ZERO_ID) => {
  const t = str(`eip155:1:${SIDENOTES}`);
  return { address: SIDENOTES, topics: [TOPIC, `0x${word(id)}`, `0x${'0'.repeat(24)}${'a'.repeat(40)}`, '0x00'], blockNumber: `0x${block.toString(16)}`, logIndex: '0x0', transactionHash: `0x${word(id + 5000)}`,
    data: `0x${parent.replace(/^0x/, '')}${word(kind)}${word(0)}${word(0)}${word(prevGlobal)}${word(id)}${word(256)}${word(256 + t.length / 2)}${t}${str(kind ? '' : `note ${id}`)}` };
};
// four events, newest last: notes at B0+10 and B0+20, a like at B0+30, a hide at B0+40
const chain = new Map([[B0 + 10, [log(1, 0, B0 + 10, 0)]], [B0 + 20, [log(2, 0, B0 + 20, B0 + 10)]], [B0 + 30, [log(3, 1, B0 + 30, B0 + 20, `0x${word(1)}`)]], [B0 + 40, [log(4, 2, B0 + 40, B0 + 30, `0x${word(2)}`)]]]);
const cents = { 1: 5, 2: 19, 3: 9, 4: 500 }; // receipt cost of each event's transaction, in cents at $2,000 / ETH
let failAt = null; const asked = [];
const ask = async (method, params) => {
  asked.push(method);
  if (method === 'eth_call' && params[0].data === '0x4313c30f') return `0x${word(B0 + 40)}`;
  if (method === 'eth_call') return `0x${word(1)}${word(2000n * 10n ** 8n)}${word(0)}${word(Math.floor(Date.now() / 1000))}${word(1)}`;
  if (method === 'eth_getLogs') {
    const a = parseInt(params[0].fromBlock, 16); const b = parseInt(params[0].toBlock, 16);
    if (b - a + 1 > 10) throw Object.assign(new Error('eth_getLogs is limited to a 10 block range'), { code: -32600 });
    if (failAt === a) { failAt = null; throw new Error('node down'); }
    return chain.get(a) || [];
  }
  if (method === 'eth_getTransactionReceipt') {
    const id = Number(BigInt(params[0]) - 5000n);
    // gas 100,000 at a price giving the wanted cents: cents / 100 / 2000 ETH = wei / 1e18
    const wei = BigInt(Math.round(cents[id] * 1e18 / 100 / 2000));
    return { status: '0x1', gasUsed: '0x186a0', effectiveGasPrice: `0x${(wei / 100000n).toString(16)}` };
  }
  if (method === 'eth_getBlockByNumber') return { timestamp: '0x1' };
  throw new Error(`unexpected ${method}`);
};

test('notes are read one block at a time from lastGlobal along prevGlobalBlock; a failed read is retried from its cursor', async () => {
  failAt = B0 + 20;
  await readNotes(ask);
  assert.deepEqual(_store.notes.map((n) => n.block), [B0 + 40, B0 + 30], 'the blocks read before the failure are kept');
  assert.equal(_walk.gaps[0].from, B0 + 20, 'the cursor stays on the block that failed');
  assert.notEqual(_store.state, 'live');
  await readNotes(ask);
  assert.deepEqual(_store.notes.map((n) => n.block), [B0 + 40, B0 + 30, B0 + 20, B0 + 10]);
  assert.equal(_store.state, 'live');
  assert.equal(_walk.gaps.length, 0);
  // a pass with nothing new asks only lastGlobal
  const before = asked.filter((m) => m === 'eth_getLogs').length;
  await readNotes(ask);
  assert.equal(asked.filter((m) => m === 'eth_getLogs').length, before);
});
test('likes and hides are not counted toward the cost line: two notes give the gas-only line', () => {
  assert.equal(costLine(), 'posting costs gas · public forever');
});
test('a third note brings the range, from notes only', async () => {
  chain.set(B0 + 50, [log(6, 0, B0 + 50, B0 + 40)]); cents[6] = 12;
  _walk.top = B0 + 40;
  const ask2 = async (m, p) => (m === 'eth_call' && p[0].data === '0x4313c30f' ? `0x${word(B0 + 50)}` : ask(m, p));
  await readNotes(ask2);
  assert.equal(costLine(), 'recent notes cost 5 to 19 cents · public forever');
});

const read = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(read('apps.json'), read('written.json'));
test('an issue publication row is about the issue token (issue id = token id)', () => {
  const DAILY = '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5';
  const it = { kind: 'tx', tx: '0x42e0', app: DAILY, mints: [], events: [{ app: DAILY, event: 'IssuePublished', args: { issueId: '53' } }, { app: DAILY, event: 'URI', args: { id: '53' } }] };
  assert.equal(rowSubject(it, apps), `eip155:1:${DAILY}/53`);
});
test('a subscriber profile says what it got and from whom; the feed keeps the delivery sentence', () => {
  const W = '0xa4ad5765f70cb2349bf674271c0fbeb9f4375717';
  const evs = JSON.parse(readFileSync(new URL('../dist/data/wallet/a4.json', import.meta.url)))[W].events.filter((e) => e.tx === '0xca4c7a8e863db470d7bdf94cdfd379a34088cfcb6dd605901d85bc6a872b352d');
  const g = groupFeed(evs.map((e) => ({ ...e, kind: 'event' })), apps).find((x) => x.kind === 'tx');
  const text = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.name || p.wallet)).join('');
  assert.match(text(g.parts), /delivered/);
  assert.match(text(profileParts(g, apps, { wallet: W })), /^0xa4ad\S+ got (issue #\d+|#53) of IMD Daily from Paper Route$/);
  assert.equal(profileParts(g, apps, { wallet: '0x047f606fd5b2baa5f5c6c4ab8958e45cb6b054b7' }), null, 'not this wallet\'s copy in these events');
});
test('update titles: fragments are dropped, whole short ones kept', () => {
  assert.equal(updTitle('Build a playful'), '');
  assert.equal(updTitle('Change the page title to'), '');
  assert.equal(updTitle('Change the site as follows.'), '');
  assert.equal(updTitle('A design pass.'), 'A design pass');
  assert.equal(updTitle('Paper Route'), 'Paper Route');
  assert.equal(readsAlone('# IMD PICKS'), false);
});
