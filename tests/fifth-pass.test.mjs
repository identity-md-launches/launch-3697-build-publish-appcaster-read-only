// Revision findings after the third pass: rate-limited wallet checks, regrouping after lazy
// pictures. Offline. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, overlayWritten } from '../site/home.mjs';
import { groupFeed, mergePeople, groupsSig } from '../site/feed.mjs';
import { topUsers, rankBuilders } from '../site/views.mjs';
import { setWalletOptions, onVerdicts, resetVerdicts, verdictOf, classifyAddress, isRevert, RETRY_MS } from '../site/wallets.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(R('apps.json'), R('written.json'));
const SWARM = '0xa6c835f3791bea91820267155e1291b752128376';
const SAFE = '0x9999999999999999999999999999999999999999';
const tx = (n) => '0x' + n.toString(16).padStart(64, '0');
const word = (n) => '0x' + n.toString(16).padStart(64, '0');

// A Safe whose first getThreshold() is rate limited (HTTP 200, JSON-RPC -32005); entryPoint() reverts.
function rateLimitedSafe(calls) {
  let threshold = 0;
  return async (_url, opts) => {
    const q = JSON.parse(opts.body);
    const ok = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }));
    const err = (code, message) => new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, error: { code, message } }));
    if (q.method === 'eth_getCode') return ok(q.params[0] === SAFE ? '0x' + '60'.repeat(300) : '0x');
    if (q.params[0].data === '0xe75235b8') { calls.push('threshold'); return ++threshold === 1 ? err(-32005, 'rate limit exceeded') : ok(word(2)); }
    calls.push('entryPoint');
    return err(3, 'execution reverted');
  };
}
const settle = () => new Promise((done) => { onVerdicts(done); setTimeout(done, 1000); });

test('a rate limit is not a revert: only an EVM revert rules a wallet check out', () => {
  assert.equal(isRevert({ code: 3, message: 'execution reverted' }), true);
  assert.equal(isRevert({ code: -32000, message: 'execution reverted' }), true);
  assert.equal(isRevert({ code: -32005, message: 'rate limit exceeded' }), false);
  assert.equal(isRevert({ code: -32000, message: 'too many requests' }), false);
  assert.equal(isRevert({ code: -32603, message: 'internal error' }), false);
  assert.equal(isRevert({ code: null, status: 429, message: 'eth_call: HTTP 429' }), false);
  assert.equal(isRevert({ code: null, message: 'eth_call: network error: fetch failed' }), false);
});

test('a rate-limited Safe stays unknown (never cached as a contract) and is ranked after the retry', async () => {
  resetVerdicts();
  const calls = [];
  const fetch = rateLimitedSafe(calls);
  await assert.rejects(classifyAddress(SAFE, { fetch, rpcUrl: 'http://stub' }), /rate limit/);
  assert.equal(await classifyAddress(SAFE, { fetch, rpcUrl: 'http://stub' }), 'wallet');

  resetVerdicts(); calls.length = 0;
  setWalletOptions({ fetch: rateLimitedSafe(calls), rpcUrl: 'http://stub' });
  const now = 1796800000;
  const st = { apps, events: [], orders: [{ tx: tx(1), i: 0, block: 26590087, time: now - 60, payer: SAFE }], now };
  const first = rankBuilders(st, 'day');
  assert.equal(first.length, 0);
  assert.equal(first.checking, 1); // the page says it is still checking, not "no one ordered"
  await settle(); onVerdicts(null);
  assert.equal(verdictOf(SAFE), null); // the rate limit left it unknown
  const again = rankBuilders(st, 'day');
  assert.equal(again.length, 0);
  assert.equal(again.checking, 1);
  // a later request after RETRY_MS asks again (a tab switch, or the timed redraw)
  const realNow = Date.now;
  Date.now = () => realNow() + RETRY_MS + 1000;
  try {
    rankBuilders(st, 'day');
    await settle(); onVerdicts(null);
  } finally { Date.now = realNow; }
  assert.equal(verdictOf(SAFE), 'wallet');
  const ranked = rankBuilders(st, 'day');
  assert.deepEqual(ranked.map((r) => [r.addr, r.count]), [[SAFE, 1]]);
  assert.equal(ranked.checking, 0);
  assert.deepEqual(calls.filter((c) => c === 'threshold').length, 2);
  setWalletOptions({}); resetVerdicts();
});

test('top users: a rate-limited Safe is pending ("checking"), then ranked', async () => {
  resetVerdicts();
  setWalletOptions({ fetch: rateLimitedSafe([]), rpcUrl: 'http://stub' });
  const now = 1796800000;
  const feed = [{ kind: 'event', app: SWARM, person: SAFE, time: now - 60, block: 26590100 }];
  const c = { apps, now, events: [] };
  assert.equal(topUsers(c, feed, 'week').checking, 1);
  await settle(); onVerdicts(null);
  assert.equal(topUsers(c, feed, 'week').checking, 1);
  const realNow = Date.now;
  Date.now = () => realNow() + RETRY_MS + 1000;
  try { topUsers(c, feed, 'week'); await settle(); onVerdicts(null); } finally { Date.now = realNow; }
  assert.deepEqual(topUsers(c, feed, 'week').map((r) => r.addr), [SAFE]);
  setWalletOptions({}); resetVerdicts();
});

test('a picture that resolves later changes the grouping signature the page compares', () => {
  const A = '0x1111111111111111111111111111111111111111';
  const B = '0x2222222222222222222222222222222222222222';
  const ev = (who, n, id) => [
    { app: SWARM, block: 100 - n, logIndex: 1, tx: tx(n), time: 1796700000 - n * 60, event: 'Taken', args: { wallet: who, day: '7' }, person: who },
    { app: SWARM, block: 100 - n, logIndex: 2, tx: tx(n), time: 1796700000 - n * 60, event: 'Transfer', args: { from: '0x' + '0'.repeat(40), to: who, tokenId: String(id) }, tokenId: String(id), person: who },
  ];
  const items = buildFeed({}, [...ev(A, 1, 991), ...ev(B, 2, 993)]);
  const before = mergePeople(groupFeed(items, apps), apps, {});
  assert.equal(before.length, 2); // pictures unknown: never merged
  const media = { [`mint:${SWARM}:991`]: { src: 'https://img.example/pic.png' }, [`mint:${SWARM}:993`]: { src: 'https://img.example/pic.png' } };
  const after = mergePeople(groupFeed(items, apps), apps, media);
  assert.equal(after.length, 1);
  assert.notEqual(groupsSig(before), groupsSig(after)); // home.mjs redraws when this differs
});
