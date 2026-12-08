// Offline tests for the appcaster event reader and snapshot runner.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readEvents, ZERO_ADDRESS, rpcCall, normalizeLog } from '../site/chain.mjs';
import { eventIndex } from '../site/codec/abi.mjs';
import { keccak256, eventTopic } from '../site/codec/abi.mjs';
import { runSnapshot, EMPTY_SNAPSHOT } from '../scripts/snapshot.mjs';
import { expandSnapshot } from '../site/lib/snapfile.mjs';
// events.json is written in the compact table form; expandSnapshot restores the full form.
const readSnap = async (f) => expandSnapshot(JSON.parse(await readFile(f, 'utf8')));

// ---- fixtures ------------------------------------------------------------

const WISH_APP = '0x1111111111111111111111111111111111111111';
const NFT_APP = '0x2222222222222222222222222222222222222222';
const NO_ABI_APP = '0x3333333333333333333333333333333333333333';
const ALICE = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BOB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const CONTRIBUTED = {
  type: 'event', name: 'Contributed', anonymous: false,
  inputs: [
    { name: 'contributor', type: 'address', indexed: true },
    { name: 'amount', type: 'uint256', indexed: false },
    { name: 'wish', type: 'string', indexed: false },
  ],
};
const TRANSFER = {
  type: 'event', name: 'Transfer', anonymous: false,
  inputs: [
    { name: 'from', type: 'address', indexed: true },
    { name: 'to', type: 'address', indexed: true },
    { name: 'tokenId', type: 'uint256', indexed: true },
  ],
};
const APPROVAL = {
  type: 'event', name: 'Approval', anonymous: false,
  inputs: [
    { name: 'owner', type: 'address', indexed: true },
    { name: 'approved', type: 'address', indexed: true },
    { name: 'tokenId', type: 'uint256', indexed: true },
  ],
};
const PING = { type: 'event', name: 'Ping', anonymous: false, inputs: [{ name: 'n', type: 'uint8', indexed: false }] };

const ABIS = {
  [WISH_APP]: [CONTRIBUTED, PING, { type: 'function', name: 'contribute', inputs: [], outputs: [] }],
  [NFT_APP]: [TRANSFER, APPROVAL],
};
const APPS = {
  [WISH_APP]: { name: 'changeme', launchBlock: 100 },
  [NFT_APP]: { name: 'fivewords', launchBlock: 5000 },
  [NO_ABI_APP]: { name: 'mystery', launchBlock: 50 },
};

const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const addrWord = (a) => a.slice(2).padStart(64, '0');
function encodeUintString(amount, text) {
  const bytes = new TextEncoder().encode(text);
  const hex = Buffer.from(bytes).toString('hex');
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64 || 0, '0');
  return '0x' + word(amount) + word(64) + word(bytes.length) + padded;
}
const tx = (n) => '0x' + n.toString(16).padStart(64, '0');

function mkLog(address, block, logIndex, txn, topics, data = '0x') {
  return {
    address, blockNumber: '0x' + block.toString(16), logIndex: '0x' + logIndex.toString(16),
    transactionHash: tx(txn), topics, data, removed: false,
  };
}

const WISH = 'a bigger moon 🌙 <b>not html</b>';
const LOGS = [
  mkLog(WISH_APP, 150, 0, 1, [eventTopic(CONTRIBUTED), '0x' + addrWord(ALICE)], encodeUintString(5, WISH)),
  // mint: Transfer from zero to BOB, token 4242
  mkLog(NFT_APP, 15000, 3, 2, [eventTopic(TRANSFER), '0x' + addrWord(ZERO_ADDRESS), '0x' + addrWord(BOB), '0x' + word(4242)]),
  // ordinary transfer: hidden
  mkLog(NFT_APP, 15000, 4, 3, [eventTopic(TRANSFER), '0x' + addrWord(BOB), '0x' + addrWord(ALICE), '0x' + word(4242)]),
  // approval: hidden
  mkLog(NFT_APP, 15001, 0, 4, [eventTopic(APPROVAL), '0x' + addrWord(BOB), '0x' + addrWord(ALICE), '0x' + word(4242)]),
  // event with no address field: person is the app
  mkLog(WISH_APP, 25000, 1, 5, [eventTopic(PING)], '0x' + word(7)),
  // log from an app without ABI
  mkLog(NO_ABI_APP, 25000, 2, 6, [keccak256('Something()')]),
];

/** Offline JSON-RPC: serves LOGS by range; `failRange(from,to)` returns an error response kind. */
function fakeRpc({ logs = LOGS, failRange = () => null, latest = 30000, hashes = {}, duplicate = false } = {}) {
  const calls = { getLogs: [], blocks: [] };
  const fetch = async (_url, init) => {
    const req = JSON.parse(init.body);
    const reply = (result) => ({ ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: req.id, result }), text: async () => '' });
    if (req.method === 'eth_getLogs') {
      const f = req.params[0];
      const from = parseInt(f.fromBlock, 16);
      const to = parseInt(f.toBlock, 16);
      calls.getLogs.push([from, to, f.address.length]);
      const fail = failRange(from, to);
      if (fail === 'http500') return { ok: false, status: 500, text: async () => 'internal error', json: async () => ({}) };
      if (fail === 'range') return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: req.id, error: { code: -32005, message: 'block range too large' } }), text: async () => '' };
      const addrs = new Set(f.address);
      const t0 = new Set(f.topics[0]);
      let out = logs.filter((l) => addrs.has(l.address) && t0.has(l.topics[0]) && parseInt(l.blockNumber, 16) >= from && parseInt(l.blockNumber, 16) <= to);
      // overlapping: the node repeats the wish log in every window
      if (duplicate) out = out.concat(logs[0]);
      return reply(out);
    }
    if (req.method === 'eth_getBlockByNumber') {
      const tag = req.params[0];
      const n = tag === 'finalized' || tag === 'latest' ? latest : parseInt(tag, 16);
      calls.blocks.push(tag);
      return reply({ number: '0x' + n.toString(16), hash: hashes[n] || '0x' + word(n + 0xabc), timestamp: '0x' + (1700000000 + n * 12).toString(16) });
    }
    if (req.method === 'eth_getCode') return reply('0x6080');
    throw new Error('unexpected method ' + req.method);
  };
  return { fetch, calls };
}

const base = { apps: APPS, abis: ABIS, rpcUrl: 'https://rpc.invalid', retryDelayMs: 0 };

// ---- reader ----------------------------------------------------------------

test('keccak256 matches known vectors', () => {
  assert.equal(keccak256(''), '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(eventTopic(TRANSFER), '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef');
});

test('reads, decodes and filters across windows, newest first', async () => {
  const rpc = fakeRpc();
  const events = await readEvents({ ...base, fromBlock: 100, toBlock: 30000, fetch: rpc.fetch });
  assert.deepEqual(events.map((e) => e.event), ['Ping', 'Transfer', 'Contributed']);
  // windows of at most 10000 blocks with every app address (including the ABI-less one) in one call
  assert.deepEqual(rpc.calls.getLogs.map(([a, b]) => [a, b]), [[100, 10099], [10100, 20099], [20100, 30000]]);
  assert.ok(rpc.calls.getLogs.every(([, , n]) => n === Object.keys(APPS).length));

  const wish = events[2];
  assert.equal(wish.args.wish, WISH); // dynamic text, kept as plain text
  assert.equal(wish.args.amount, '5');
  assert.equal(wish.person, ALICE);
  assert.equal(wish.app, WISH_APP);
  assert.equal(wish.block, 150);
  assert.equal(wish.time, 1700000000 + 150 * 12);
  assert.equal(wish.tokenId, null);

  const mint = events[1];
  assert.equal(mint.person, BOB);
  assert.equal(mint.args.to, BOB);
  assert.equal(mint.args.from, ZERO_ADDRESS);
  assert.equal(mint.tokenId, '4242');
  assert.equal(mint.logIndex, 3);
  assert.equal(mint.tx, tx(2));

  const ping = events[0];
  assert.equal(ping.person, WISH_APP);
  assert.equal(ping.args.n, '7');

  // ordinary Transfer and Approval are hidden, the app without ABI yields nothing
  assert.ok(!events.some((e) => e.tx === tx(3) || e.tx === tx(4) || e.app === NO_ABI_APP));
  // one timestamp request per block that has an event
  assert.deepEqual(rpc.calls.blocks.sort(), ['0x3a98', '0x61a8', '0x96']);
});

test('overlapping logs are deduplicated by tx/logIndex', async () => {
  const rpc = fakeRpc({ duplicate: true });
  const events = await readEvents({ ...base, fromBlock: 100, toBlock: 30000, fetch: rpc.fetch });
  assert.equal(events.filter((e) => e.event === 'Contributed').length, 1);
  assert.equal(events.length, 3);
});

test('a failed middle window fails visibly after bounded retries', async () => {
  const rpc = fakeRpc({ failRange: (a) => (a === 10100 ? 'http500' : null) });
  await assert.rejects(
    readEvents({ ...base, fromBlock: 100, toBlock: 30000, fetch: rpc.fetch, retries: 2 }),
    (e) => e.name === 'RangeMissingError' && e.fromBlock === 10100 && e.toBlock === 20099 && /10100-20099/.test(e.message),
  );
  assert.equal(rpc.calls.getLogs.filter(([a]) => a === 10100).length, 3);
  assert.ok(!rpc.calls.getLogs.some(([a]) => a === 20100), 'stops at the missing range');
});

test('range-limit errors shrink the window instead of failing', async () => {
  const rpc = fakeRpc({ failRange: (a, b) => (b - a + 1 > 2500 ? 'range' : null) });
  const events = await readEvents({ ...base, fromBlock: 100, toBlock: 30000, fetch: rpc.fetch });
  assert.equal(events.length, 3);
  assert.ok(rpc.calls.getLogs.some(([a, b]) => b - a + 1 <= 2500));
});

test('missing ABIs yield no events and no requests', async () => {
  const rpc = fakeRpc();
  const events = await readEvents({ ...base, abis: {}, fromBlock: 0, toBlock: 30000, fetch: rpc.fetch });
  assert.deepEqual(events, []);
  assert.equal(rpc.calls.getLogs.length, 0);
});

// ---- snapshot runner ---------------------------------------------------------

async function tmpFiles({ apps = APPS, abis = ABIS, prior } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'appcaster-'));
  const f = { appsFile: path.join(dir, 'apps.json'), abisFile: path.join(dir, 'abis.json'), outFile: path.join(dir, 'events.json') };
  if (apps) await writeFile(f.appsFile, JSON.stringify(apps));
  if (abis) await writeFile(f.abisFile, JSON.stringify(abis));
  if (prior) await writeFile(f.outFile, JSON.stringify(prior));
  return f;
}
const quiet = () => {};

test('snapshot writes a complete, newest-first scan from the earliest relevant deployment', async () => {
  const files = await tmpFiles();
  const rpc = fakeRpc({ latest: 30000 });
  const r = await runSnapshot({ ...files, rpcUrl: 'https://rpc.invalid', fetch: rpc.fetch, log: quiet, readOptions: { retryDelayMs: 0 } });
  assert.equal(r.status, 'complete');
  const out = (await readSnap(files.outFile));
  assert.equal(out.fromBlock, 100); // NO_ABI_APP (block 50) is not relevant
  assert.equal(out.toBlock, 30000);
  assert.equal(out.blockHash, '0x' + word(30000 + 0xabc));
  assert.deepEqual(out.events.map((e) => e.block), [25000, 15000, 150]);
});

test('snapshot with no inputs writes an honest empty snapshot', async () => {
  const files = await tmpFiles({ apps: null, abis: null });
  const r = await runSnapshot({ ...files, fetch: fakeRpc().fetch, log: quiet });
  assert.equal(r.status, 'empty');
  assert.deepEqual((await readSnap(files.outFile)), EMPTY_SNAPSHOT);
});

test('snapshot keeps a prior completed snapshot when the scan fails', async () => {
  const prior = { fromBlock: 1, toBlock: 2, blockHash: '0x' + word(9), events: [] };
  const files = await tmpFiles({ prior });
  const rpc = fakeRpc({ failRange: (a) => (a === 10100 ? 'http500' : null) });
  const r = await runSnapshot({ ...files, fetch: rpc.fetch, log: quiet, readOptions: { retries: 0, retryDelayMs: 0 } });
  assert.equal(r.status, 'kept');
  assert.deepEqual((await readSnap(files.outFile)), prior);
});

test('snapshot without a prior one writes empty on failure, including a changed cutoff hash', async () => {
  const files = await tmpFiles();
  let n = 0;
  const rpc = fakeRpc();
  const fetch = async (url, init) => {
    const req = JSON.parse(init.body);
    // second lookup of the cutoff block returns a different hash (reorg)
    if (req.method === 'eth_getBlockByNumber' && req.params[0] === '0x7530' && ++n === 2) {
      return { ok: true, status: 200, json: async () => ({ id: req.id, result: { number: '0x7530', hash: '0x' + word(1), timestamp: '0x1' } }), text: async () => '' };
    }
    return rpc.fetch(url, init);
  };
  const r = await runSnapshot({ ...files, toBlock: 30000, fetch, log: quiet, readOptions: { retryDelayMs: 0 } });
  assert.equal(r.status, 'failed');
  assert.match(r.reason, /hash changed/);
  assert.deepEqual((await readSnap(files.outFile)), EMPTY_SNAPSHOT);
});

test('a request that never answers is aborted by its timeout and by the caller signal', async () => {
  const stalled = (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  await assert.rejects(rpcCall('https://rpc.invalid', 'eth_blockNumber', [], stalled, { timeoutMs: 30 }), /no answer within 30 ms/);
  const ctrl = new AbortController();
  const p = rpcCall('https://rpc.invalid', 'eth_blockNumber', [], stalled, { signal: ctrl.signal });
  ctrl.abort();
  await assert.rejects(p, (e) => e.aborted === true);
});

test('an ERC-1155 TransferSingle mint names the recipient and the token id', () => {
  const abi = [{ type: 'event', name: 'TransferSingle', anonymous: false, inputs: [
    { name: 'operator', type: 'address', indexed: true }, { name: 'from', type: 'address', indexed: true },
    { name: 'to', type: 'address', indexed: true }, { name: 'id', type: 'uint256', indexed: false },
    { name: 'value', type: 'uint256', indexed: false }] }];
  const idx = eventIndex(abi);
  const topic = [...idx.keys()][0];
  const pad = (a) => '0x' + a.slice(2).padStart(64, '0');
  const log = { address: NFT_APP, blockNumber: '0x10', logIndex: '0x1', transactionHash: '0x' + 'ab'.repeat(32),
    topics: [topic, pad(BOB), pad(ZERO_ADDRESS), pad(ALICE)], data: '0x' + (47).toString(16).padStart(64, '0') + '1'.padStart(64, '0') };
  const ev = normalizeLog(log, idx);
  assert.equal(ev.event, 'TransferSingle');
  assert.equal(ev.person, ALICE);
  assert.equal(ev.tokenId, '47');
});
