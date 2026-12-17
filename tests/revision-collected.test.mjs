// Review round on the collected tab: the empty profile waits for the first index walk to reach the build's notes,
// IMD Daily counts issues whatever a token's title prints, dated orders and jobs mark the activity strip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readNotes, loadBuilt, _store, _walk, SIDENOTES, TOPIC, ZERO_ID } from '../site/notes.mjs';
import * as C from '../site/collected.mjs';
import { activityOf } from '../site/views-profile.mjs';

const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const str = (s) => { const b = Buffer.from(s); let h = b.toString('hex'); while (h.length % 64) h += '0'; return word(b.length) + h; };
const B0 = 26646700;
const log = (id, block, prevGlobal) => {
  const t = str(`eip155:1:${SIDENOTES}`);
  return { address: SIDENOTES, topics: [TOPIC, `0x${word(id)}`, `0x${'0'.repeat(24)}${'b'.repeat(40)}`, '0x00'], blockNumber: `0x${block.toString(16)}`, logIndex: '0x0', transactionHash: `0x${word(id + 7000)}`,
    data: `0x${ZERO_ID.replace(/^0x/, '')}${word(0)}${word(0)}${word(0)}${word(prevGlobal)}${word(id)}${word(256)}${word(256 + t.length / 2)}${t}${str(`note ${id}`)}` };
};

test('with the build\'s notes loaded, the store is not "live" until the walk reaches them; a failed walk is flagged', async () => {
  loadBuilt({ toBlock: B0 + 30, logs: [log(1, B0 + 10, 0)], times: { [B0 + 10]: 1 } });
  assert.equal(_store.builtTo, B0 + 30);
  assert.notEqual(_store.state, 'live', 'the build\'s file alone does not settle a wallet with no notes in it');
  // the first lastGlobal fails: the walk is flagged failed (the profile shows "notes could not be read" and a retry)
  await readNotes(async () => { throw new Error('node down'); });
  assert.equal(_walk.failed, true);
  assert.notEqual(_store.state, 'live');
  // the next pass finds a newer note (block B0 + 31) and walks down to the build's notes: then it is live
  let release; const gate = new Promise((r) => { release = r; });
  const ask = async (m, p) => {
    if (m === 'eth_call' && p[0].data === '0x4313c30f') { await gate; return `0x${word(B0 + 31)}`; }
    if (m === 'eth_call') return `0x${word(1)}${word(2000n * 10n ** 8n)}${word(0)}${word(1)}${word(1)}`;
    if (m === 'eth_getLogs') return parseInt(p[0].fromBlock, 16) === B0 + 31 ? [log(2, B0 + 31, B0 + 10)] : [];
    if (m === 'eth_getBlockByNumber') return { timestamp: '0x2' };
    if (m === 'eth_getTransactionReceipt') return { status: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1' };
    throw new Error(m);
  };
  const run = readNotes(ask);
  assert.notEqual(_store.state, 'live', 'still checking while lastGlobal is pending');
  release(); await run;
  assert.equal(_store.state, 'live');
  assert.equal(_walk.failed, false);
  assert.ok(_store.notes.some((n) => n.block === B0 + 31), 'the newer note is in before the profile settles');
});

test('IMD Daily counts issues even when its tokens\' titles print no issue number', () => {
  const DAILY = '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5';
  const e = [{ app: DAILY, c: DAILY, id: '2', b: 20, t: 1, n: 1, tx: '0x2', li: 0 }, { app: DAILY, c: DAILY, id: '1', b: 10, t: 1, n: 1, tx: '0x1', li: 0 }];
  const media = { [`mint:${DAILY}:2`]: { text: 'The IMD Daily | October 22, 2026' }, [`mint:${DAILY}:1`]: { text: 'The IMD Daily — October 21, 2026' } };
  const daily = C.collectedGroups(e, { media, kindOf: () => 'issue' });
  assert.equal(daily[0].count, '2 issues');
  assert.deepEqual(daily[0].pieces.map((p) => p.name), ['The IMD Daily | October 22, 2026', 'The IMD Daily — October 21, 2026'], 'the titles are kept');
  // without the app's kind: issues with and without a printed number are still issues; other apps stay "pieces"
  const mixed = C.collectedGroups(e, { media: { ...media, [`mint:${DAILY}:2`]: { text: 'The IMD Daily | Issue #49' } } });
  assert.equal(mixed[0].count, '2 issues');
  assert.equal(C.collectedGroups(e, { media })[0].count, '2 pieces');
});

test('dated orders and jobs mark the strip and the first day; event totals are untouched', () => {
  const now = Date.UTC(2026, 11, 17, 1, 35) / 1000;
  const c = { now, pre: { wallet: {} }, apps: {} };
  const orders = [now - 86 * 60, now - 3 * 86400, Date.UTC(2026, 9, 11, 12) / 1000];
  const a = activityOf(c, '0x00856bd495941f3b95da5b7e374c76d822c9059e', [], [], [], [...orders, null, undefined, '']);
  assert.equal(a.strip.length, 30);
  assert.equal(a.strip.filter((d) => d.on).length, 2, 'today and three days ago; 11 oct is outside the 30 days');
  assert.equal(a.strip[29].on, true, '17 dec (UTC) is ink');
  assert.equal(a.first, Date.UTC(2026, 9, 11, 12) / 1000);
  assert.equal(C.sinceWords(a.first, now), '11 oct');
  assert.equal(activityOf(c, '0x00856bd495941f3b95da5b7e374c76d822c9059e', [], [], []).strip.filter((d) => d.on).length, 0);
});
