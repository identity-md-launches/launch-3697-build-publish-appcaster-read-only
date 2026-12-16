// node --test tests/live.test.mjs   offline: every request goes to a fake fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  live, register, readNewLaunches, launchesToNewApps, decodeAbiString, imageSrc, gatewayUrl,
  fromMetadata, mintMedia, walletsOnScreen, readNames, keepLaunch,
} from '../site/live.mjs';
import { eventTopic } from '../site/chain.mjs';

const KNOWN = '0x' + '1'.repeat(40);
const NFT = '0x' + 'a'.repeat(40);
const NEW = '0x' + 'b'.repeat(40);
const P = '0x' + 'c'.repeat(40);
const Q = '0x' + 'd'.repeat(40);
const ZERO = '0x' + '0'.repeat(40);
const TX = '0x' + 'e'.repeat(64);
const RPC = 'https://rpc.mevblocker.io';
const API = 'https://api.imd.fun';
const ABIS_URL = 'https://site.example/abis.json';

const transferAbi = { type: 'event', name: 'Transfer', anonymous: false, inputs: [
  { name: 'from', type: 'address', indexed: true }, { name: 'to', type: 'address', indexed: true },
  { name: 'tokenId', type: 'uint256', indexed: true }] };
const ABIS = { [NFT]: [transferAbi] };
const T = eventTopic(transferAbi);
const word = (h) => '0x' + h.replace(/^0x/, '').padStart(64, '0');
const hex = (n) => '0x' + n.toString(16);

function abiString(s) {
  const b = Buffer.from(s, 'utf8');
  const len = b.length.toString(16).padStart(64, '0');
  const data = b.toString('hex').padEnd(Math.ceil(b.length / 32) * 64, '0');
  return '0x' + '20'.padStart(64, '0') + len + data;
}

const json = (body, status = 200, type = 'application/json') => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (k) => (k.toLowerCase() === 'content-type' ? type : null) },
  json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

const LAUNCHES = { launches: [
  { launchNumber: 20, status: 'live', chainId: 1, kind: 'evm_contracts', sourceRepoUrl: 'https://github.com/x/launch-20-newthing',
    createdAt: '2026-12-07T00:00:00Z', artifacts: [{ name: 'NewThing', address: NEW.toUpperCase().replace('0X', '0x'), txHash: TX, blockNumber: 150 }] },
  { launchNumber: 19, status: 'live', chainId: 11155111, kind: 'evm_contracts', artifacts: [{ name: 'Sepolia', address: '0x' + '2'.repeat(40) }] },
  { launchNumber: 18, status: 'live', chainId: 1, kind: 'custom_token', artifacts: [{ name: 'Tok', address: '0x' + '3'.repeat(40) }] },
  { launchNumber: 17, status: 'parked', chainId: 1, kind: 'evm_contracts', artifacts: [{ name: 'Parked', address: '0x' + '4'.repeat(40) }] },
  { launchNumber: 10, status: 'live', chainId: 1, kind: 'evm_contracts', artifacts: [{ name: 'Known', address: KNOWN }] },
] };

// fake world: logs per block, tokenURIs, metadata
function world({ latest = 205, failLaunches = false, failLogs = false, tokenUris = {}, http = {} } = {}) {
  const calls = [];
  const logs = [
    { address: NFT, blockNumber: hex(201), logIndex: '0x0', transactionHash: TX, topics: [T, word(ZERO), word(P), word('7')], data: '0x' },
    { address: NFT, blockNumber: hex(203), logIndex: '0x1', transactionHash: TX, topics: [T, word(ZERO), word(Q), word('8')], data: '0x' },
    { address: NFT, blockNumber: hex(204), logIndex: '0x0', transactionHash: TX, topics: [T, word(P), word(Q), word('7')], data: '0x' }, // plain transfer: hidden
    { address: NFT, blockNumber: hex(150), logIndex: '0x5', transactionHash: TX, topics: [T, word(ZERO), word(P), word('1')], data: '0x' }, // before snapshot
  ];
  const fetch = async (url, init = {}) => {
    if (url === RPC) {
      const { method, params } = JSON.parse(init.body);
      calls.push(method);
      if (method === 'eth_getBlockByNumber') {
        const n = params[0] === 'latest' ? latest : parseInt(params[0], 16);
        return json({ jsonrpc: '2.0', id: 1, result: { number: hex(n), hash: '0x' + 'f'.repeat(64), timestamp: hex(1_800_000_000 + n) } });
      }
      if (method === 'eth_getLogs') {
        calls.push(`getLogs ${parseInt(params[0].fromBlock, 16)}-${parseInt(params[0].toBlock, 16)}`);
        if (failLogs) return json({ error: 'boom' }, 503);
        const a = parseInt(params[0].fromBlock, 16); const b = parseInt(params[0].toBlock, 16);
        return json({ jsonrpc: '2.0', id: 1, result: logs.filter((l) => parseInt(l.blockNumber, 16) >= a && parseInt(l.blockNumber, 16) <= b) });
      }
      if (method === 'eth_call') {
        const id = String(BigInt('0x' + params[0].data.slice(10)));
        if (params[0].data.startsWith('0xc87b56dd') && tokenUris[id]) return json({ jsonrpc: '2.0', id: 1, result: abiString(tokenUris[id]) });
        return json({ jsonrpc: '2.0', id: 1, error: { code: 3, message: 'execution reverted' } });
      }
      return json({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'no' } });
    }
    calls.push(`GET ${url}`);
    if (url.startsWith(`${API}/launches`)) return failLaunches ? json({ error: 'down' }, 502) : json(LAUNCHES);
    if (url === ABIS_URL) return json(ABIS);
    if (http[url]) return http[url]();
    return json('not found', 404, 'text/plain');
  };
  return { fetch, calls };
}

const baseState = () => ({ apps: { [KNOWN]: { name: 'Known', launchNumber: 10 }, [NFT]: { name: 'Mintr', launchNumber: 9, launchBlock: 100 } },
  events: [], media: {}, names: null, snapTo: 200 });
const noEns = async () => { throw new Error('should not be needed'); };

test('launch filter: live, chain 1, not custom_token, missing from apps.json', () => {
  const out = launchesToNewApps(LAUNCHES.launches, { [KNOWN]: {} });
  assert.deepEqual(Object.keys(out), [NEW]);
  assert.equal(out[NEW].name, 'NewThing');
  assert.equal(out[NEW].launchNumber, 20);
  assert.equal(out[NEW].launchBlock, 150);
  assert.equal(out[NEW].launchTx, TX);
  assert.equal(out[NEW].launchTime, Date.parse('2026-12-07T00:00:00Z') / 1000);
  assert.equal(keepLaunch({ status: 'live', chainId: 1, kind: 'custom_token' }), false);
});

test('launch paging stops at known launches, and follows before= when a full page is all new', async () => {
  const urls = [];
  const page = (from) => Array.from({ length: 500 }, (_, i) => ({ launchNumber: from - i, status: 'live', chainId: 1, kind: 'x',
    artifacts: [{ name: 'n' + (from - i), address: '0x' + (from - i).toString(16).padStart(40, '0') }] }));
  const fetch = async (url) => { urls.push(url); return json({ launches: url.includes('before=') ? page(500) : page(1000) }); };
  const out = await readNewLaunches({ k: { launchNumber: 300 } }, { fetch });
  assert.deepEqual(urls, [`${API}/launches?limit=500`, `${API}/launches?limit=500&before=501`]);
  assert.equal(Object.keys(out).length, 1000);
});

test('live: new launches, events after toBlock, mint pictures, names; calls in order', async () => {
  const w = world({ tokenUris: {
    7: 'data:application/json;base64,' + Buffer.from(JSON.stringify({ name: 'Seven', image: 'ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/7.png' })).toString('base64'),
    8: 'data:application/json,' + encodeURIComponent(JSON.stringify({ name: 'Eight <b>x</b>', description: 'a poem' })),
  } });
  const state = baseState();
  let asked = null;
  const out = await live(state, { fetch: w.fetch, abisUrl: ABIS_URL,
    loadEns: async () => ({ resolveNames: async (addrs, o) => { asked = { addrs, o }; return new Map([[P, 'alice.eth'], [Q, '<script>']]); } }) });

  assert.equal(out.fromBlock, 201);
  assert.equal(out.toBlock, 205);
  assert.deepEqual(Object.keys(out.apps), [NEW]);
  assert.deepEqual(out.events.map((e) => [e.block, e.tokenId, e.person]), [[203, '8', Q], [201, '7', P]]);
  assert.equal(out.events[0].time, 1_800_000_203);
  assert.deepEqual(out.media[`mint:${NFT}:7`], { src: 'https://imd-ipfs.xyz/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/7.png', text: 'Seven', remote: true, lazy: true });
  assert.deepEqual(out.media[`mint:${NFT}:8`], { src: null, text: 'Eight <b>x</b>\na poem', remote: false, lazy: true });
  assert.deepEqual(out.names, { [P]: 'alice.eth' }); // invalid name dropped
  assert.deepEqual(asked.addrs, [Q, P]);
  assert.deepEqual(asked.o, { rpcUrl: RPC });
  assert.equal(state.liveTo, 205);
  // the transactions behind new events are read once (sender, and Intake as recipient), and the
  // addresses they name are checked for code; those reads sit between the block reads and the mints
  assert.ok(w.calls.includes('eth_getTransactionByHash'));
  const order = w.calls.filter((c) => /^(GET|getLogs|eth_call)/.test(c) || c === 'eth_getBlockByNumber');
  assert.ok(order.includes(`GET ${API}/launches?limit=500`));
  assert.ok(order.indexOf('eth_getBlockByNumber') < order.indexOf('getLogs 201-205'), 'the chain head first');
  assert.ok(order.indexOf('getLogs 201-205') < order.indexOf('eth_call'), 'pictures after the events');  for (const c of w.calls) assert.ok(!/send|sign|balance|Transaction$/i.test(c), c);
});

test('null toBlock reads from the first launch block with an ABI; second call starts after the first', async () => {
  const w = world();
  const state = { ...baseState(), snapTo: null };
  const out = await live(state, { fetch: w.fetch, abisUrl: ABIS_URL, loadEns: async () => ({}) });
  assert.equal(out.fromBlock, 100);
  assert.ok(out.events.some((e) => e.block === 150));
  const w2 = world({ latest: 210 });
  const out2 = await live(state, { fetch: w2.fetch, loadEns: async () => ({}) });
  assert.equal(out2.fromBlock, 206);
  assert.ok(!w2.calls.includes(`GET ${ABIS_URL}`), 'abis kept from the first call');
});

test('a failed launches read keeps the events and says so', async () => {
  const w = world({ failLaunches: true });
  const out = await live(baseState(), { fetch: w.fetch, abisUrl: ABIS_URL, loadEns: noEns });
  assert.equal(out.events.length, 2);
  assert.match(out.launchError, /HTTP 502/);
});

test('failed events read throws instead of returning a partial result', async () => {
  const w = world({ failLogs: true });
  const state = baseState();
  const p = live(state, { fetch: w.fetch, abisUrl: ABIS_URL, loadEns: noEns });
  await assert.rejects(p, (e) => e.name === 'RangeMissingError');
  assert.equal(state.liveTo, undefined);
});

test('failed abis.json or latest block throws', async () => {
  const w = world();
  await assert.rejects(live(baseState(), { fetch: w.fetch, abisUrl: 'https://site.example/missing.json', loadEns: noEns }), /HTTP 404/);
  await assert.rejects(live(baseState(), { fetch: w.fetch, abisUrl: ABIS_URL, loadEns: noEns,
    getBlock: async () => { throw new Error('rpc down'); } }), /rpc down/);
});

test('missing ens.mjs leaves names out, everything else still returned', async () => {
  const w = world({ tokenUris: { 7: 'data:text/plain,hello' } });
  const out = await live(baseState(), { fetch: w.fetch, abisUrl: ABIS_URL,
    loadEns: () => import('../site/does-not-exist-ens.mjs') });
  assert.deepEqual(out.names, {});
  assert.equal(out.events.length, 2);
  assert.equal(out.media[`mint:${NFT}:7`].text, 'hello');
});

test('failing ens.mjs (throws, or no export) leaves names out', async () => {
  assert.deepEqual(await readNames([P], { loadEns: async () => ({ resolveNames: async () => { throw new Error('x'); } }) }), {});
  assert.deepEqual(await readNames([P], { loadEns: async () => ({}) }), {});
  assert.deepEqual(await readNames([P], { loadEns: async () => ({ resolveNames: async () => ({ [P.toUpperCase().replace('0X', '0x')]: 'Bob.eth', [Q]: 'q.eth' }) }) }), { [P]: 'bob.eth' });
});

test('wallets on screen: at most 40, distinct, no apps, no zero, newest first', () => {
  const evs = Array.from({ length: 60 }, (_, i) => ({ person: '0x' + (i + 1).toString(16).padStart(40, '0'), args: { from: ZERO, to: NFT } }));
  const w = walletsOnScreen(evs, { [NFT]: {} });
  assert.equal(w.length, 40);
  assert.equal(w[0], '0x' + '1'.padStart(40, '0'));
  assert.ok(!w.includes(ZERO) && !w.includes(NFT));
});

test('images only: https, ipfs via gateway, bounded data:image; nothing else', () => {
  assert.equal(imageSrc('https://x.example/a.png'), 'https://x.example/a.png');
  assert.equal(imageSrc('ipfs://ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG'), 'https://imd-ipfs.xyz/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG');
  assert.equal(imageSrc('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  for (const bad of ['javascript:alert(1)', 'http://x.example/a.png', 'data:text/html,<script>', 'https://localhost/a.png',
    'https://127.0.0.1/a.png', 'https://x.example/a".png', 'data:image/png;base64,' + 'A'.repeat(600000)]) {
    assert.equal(imageSrc(bad), null, bad);
  }
  assert.equal(gatewayUrl('ar://' + 'a'.repeat(43)), 'https://arweave.net/' + 'a'.repeat(43));
  const svg = fromMetadata({ image_data: '<svg xmlns="http://www.w3.org/2000/svg"><text>hi &amp; bye</text></svg>' });
  assert.ok(svg.src.startsWith('data:image/svg+xml'));
  assert.equal(svg.text, 'hi & bye');
});

test('mint media from https metadata, a direct image, and failures (never throws)', async () => {
  const w = world({
    tokenUris: { 1: 'https://meta.example/1', 2: 'https://meta.example/2', 3: 'https://meta.example/3', 4: 'javascript:alert(1)' },
    http: {
      'https://meta.example/1': () => json({ name: 'One', image: 'https://img.example/1' }),
      'https://meta.example/2': () => json('', 200, 'image/png'),
      'https://meta.example/3': () => { throw new Error('network'); },
    },
  });
  assert.deepEqual(await mintMedia(NFT, '1', { fetch: w.fetch }), { src: 'https://img.example/1', text: 'One', remote: true, lazy: true });
  assert.deepEqual(await mintMedia(NFT, '2', { fetch: w.fetch }), { src: 'https://meta.example/2', text: null, remote: true, lazy: true });
  assert.equal(await mintMedia(NFT, '3', { fetch: w.fetch }), null);
  assert.equal(await mintMedia(NFT, '4', { fetch: w.fetch }), null);
  assert.equal(await mintMedia(NFT, '5', { fetch: w.fetch }), null); // reverts
});

test('decodeAbiString rejects malformed input', () => {
  assert.equal(decodeAbiString(abiString('héllo')), 'héllo');
  assert.equal(decodeAbiString('0x'), null);
  assert.equal(decodeAbiString('0x' + 'f'.repeat(128)), null);
});

test('newest first: one read for the last day goes to the page, then the gap in several ranges at once', async () => {
  const w = world(); const heads = []; const state = baseState();
  const out = await live(state, { fetch: w.fetch, abisUrl: ABIS_URL, loadEns: noEns, headBlocks: 2,
    onHead: (r) => heads.push([r.fromBlock, r.toBlock, r.complete, r.events.map((e) => e.block)]), onGap: (r) => heads.push(['gap', r.events.length]) });
  assert.deepEqual(w.calls.filter((c) => /^getLogs/.test(c)).slice(0, 2), ['getLogs 204-205', 'getLogs 201-203']);
  assert.deepEqual(heads, [[204, 205, false, []], ['gap', 2]]);
  assert.deepEqual(out.events.map((e) => e.block), [203, 201]);
  assert.equal(state.liveTo, 205);
});

test('register sets window.appcaster.live, shares one in-flight read, and starts a late refresh', async () => {
  let refreshed = 0;
  const win = { appcaster: { state: { loaded: true, status: { state: 'snapshot' } }, refresh: async () => { refreshed++; } } };
  register(win);
  assert.equal(typeof win.appcaster.live, 'function');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(refreshed, 1);
  const win2 = { appcaster: { state: { loaded: true, status: { state: 'live' } }, refresh: async () => { refreshed++; } } };
  register(win2);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(refreshed, 1);
});

test('a chunk the RPC refuses as "invalid argument" is halved and read again; other errors throw', async () => {
  const { readEventsChunked } = await import('../site/live.mjs');
  const asked = [];
  const readEv = async ({ fromBlock, toBlock }) => {
    asked.push(`${fromBlock}-${toBlock}`);
    if (toBlock - fromBlock + 1 > 2500) {
      const e = new Error(`could not read blocks ${fromBlock}-${toBlock}: eth_getLogs: invalid argument 0`);
      e.name = 'RangeMissingError'; throw e;
    }
    return [{ block: toBlock, logIndex: 0, tx: 't' + toBlock }];
  };
  const out = await readEventsChunked(readEv, { fromBlock: 1, toBlock: 12000, chunk: 10000 });
  assert.equal(asked[0], '1-10000');
  assert.ok(asked.includes('1-2500'));
  assert.equal(out[0].block, 12000);
  assert.ok(out.every((e, i) => i === 0 || out[i - 1].block > e.block));
  const net = async () => { throw new Error('eth_getLogs: network error: offline'); };
  await assert.rejects(readEventsChunked(net, { fromBlock: 1, toBlock: 100 }), /network error/);
  const stuck = async () => { throw new Error('eth_getLogs: invalid argument 0'); };
  await assert.rejects(readEventsChunked(stuck, { fromBlock: 1, toBlock: 1000, minChunk: 100 }), /invalid argument/);
});

test('metadata marked as JSON that cannot be parsed is a failed read: the caller keeps the picture frame', async () => {
  const w = world({
    tokenUris: { 104: 'https://meta.example/104', 105: 'https://meta.example/105' },
    http: {
      'https://meta.example/104': () => json('{"image": ', 200, 'application/json'),
      'https://meta.example/105': () => json({ name: 'No picture' }),
    },
  });
  let failed = 0;
  assert.equal(await mintMedia(NFT, '104', { fetch: w.fetch, onFail: () => { failed++; } }), null);
  assert.equal(failed, 1, 'onFail: the row keeps its reserved square (failMint)');
  // valid metadata without an image is still a text card, not a failure
  assert.deepEqual(await mintMedia(NFT, '105', { fetch: w.fetch, onFail: () => { failed++; } }), { src: null, text: 'No picture', remote: false, lazy: true });
  assert.equal(failed, 1);
});
