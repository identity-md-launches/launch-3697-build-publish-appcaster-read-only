// appcaster event reader: browser and Node, no dependencies, read-only JSON-RPC.
// readEvents({apps, abis, fromBlock, toBlock, rpcUrl}) scans an inclusive block range
// with eth_getLogs over the app addresses (no topic filter; decoded here) and returns normalized events, newest first:
//   {app, block, logIndex, tx, time, event, args, person, tokenId}
// It throws (RangeMissingError) rather than returning a partial result when a range cannot be read.

import { eventIndex, decodeLog, eventTopic } from './codec/abi.mjs';

export const DEFAULT_RPC = 'https://rpc.mevblocker.io';
/** The second public node: a call the first leaves unanswered for NODE_WAIT_MS (or refuses with a network or server error) is asked here. */
export const SECOND_RPC = 'https://ethereum-rpc.publicnode.com';
export const NODE_WAIT_MS = 5000;
export const MAX_WINDOW = 10000;
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const HIDDEN = new Set(['Approval', 'ApprovalForAll', 'Transfer', 'BatchMetadataUpdate', 'MetadataUpdate']);

export class RangeMissingError extends Error {
  constructor(from, to, cause) {
    super(`could not read blocks ${from}-${to}: ${cause && cause.message ? cause.message : cause}`);
    this.name = 'RangeMissingError';
    this.fromBlock = from;
    this.toBlock = to;
    this.cause = cause;
  }
}

class RpcError extends Error {
  constructor(message, { code = null, status = null, rangeLimit = false } = {}) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.status = status;
    this.rangeLimit = rangeLimit;
  }
}

const RANGE_LIMIT = /range|too many|limit|exceed|too large|response size|more than|max(imum)? (block|result)/i;

const isRangeLimit = (msg) => RANGE_LIMIT.test(msg) && !/rate.?limit|too many requests|throttl/i.test(msg);

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const toHex = (n) => '0x' + n.toString(16);

let rpcId = 0;

// JSON-RPC batches (the browser turns them on with setRpcBatching): calls other than eth_getLogs made
// within BATCH_MS of each other to the same node travel as one array and are matched back by id.
// eth_getLogs stays alone so a range error still splits only its own window.
let batching = false;
const BATCH_MS = 12;
const BATCH_MAX = 60;
const queues = new Map(); // `${rpcUrl}` -> {fetchImpl, calls: [{id, method, params, resolve, reject}], timer}
export function setRpcBatching(on) { batching = Boolean(on); }
export function isRpcBatching() { return batching; }
export const rpcStats = { posts: 0, calls: 0 };

function settle(call, body) {
  if (!body || typeof body !== 'object') return call.reject(new RpcError(`${call.method}: missing result`));
  if (body.error) {
    const msg = String(body.error.message || 'rpc error');
    const e = new RpcError(`${call.method}: ${msg}`, { code: body.error.code ?? null, rangeLimit: isRangeLimit(msg) });
    e.data = body.error.data;
    return call.reject(e);
  }
  if (!('result' in body)) return call.reject(new RpcError(`${call.method}: missing result`));
  call.resolve(body.result);
}

async function flush(rpcUrl) {
  const q = queues.get(rpcUrl); if (!q) return;
  queues.delete(rpcUrl);
  if (q.timer) clearTimeout(q.timer);
  const calls = q.calls;
  if (calls.length === 1) {
    const c = calls[0];
    try { c.resolve(await single(rpcUrl, c.method, c.params, q.fetchImpl)); } catch (e) { c.reject(e); }
    return;
  }
  rpcStats.posts++;
  let res;
  try {
    const f = q.fetchImpl; // called bare: window.fetch refuses a receiver other than window
    res = await f(rpcUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(calls.map((c) => ({ jsonrpc: '2.0', id: c.id, method: c.method, params: c.params }))),
    });
  } catch (e) {
    for (const c of calls) c.reject(new RpcError(`${c.method}: network error: ${e && e.message ? e.message : e}`));
    return;
  }
  let body = null;
  try { body = res.ok ? await res.json() : null; } catch { body = null; }
  if (!res.ok || !Array.isArray(body)) {
    for (const c of calls) c.reject(new RpcError(`${c.method}: ${res.ok ? 'batch answered without a list' : `HTTP ${res.status}`}`, { status: res.ok ? null : res.status }));
    return;
  }
  const byId = new Map(body.map((b) => [b && b.id, b]));
  for (const c of calls) settle(c, byId.get(c.id));
}

/** One JSON-RPC call. Throws RpcError; rangeLimit marks errors that a smaller window may fix. */
export function rpcCall(rpcUrl, method, params, fetchImpl = globalThis.fetch, second = rpcUrl === DEFAULT_RPC ? SECOND_RPC : null) {
  if (!second || second === rpcUrl) return rpcCall1(rpcUrl, method, params, fetchImpl);
  return withSecond(() => rpcCall1(rpcUrl, method, params, fetchImpl), () => rpcCall1(second, method, params, fetchImpl), NODE_WAIT_MS);
}
/** Runs first(); when it has not answered after waitMs, or fails with anything but a range limit, runs second() too: the first answer wins. */
export function withSecond(first, second, waitMs = NODE_WAIT_MS) {
  return new Promise((resolve, reject) => {
    let done = false; let asked = false; let fails = 0; let firstErr = null;
    const ok = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const bad = (e, isFirst) => {
      if (done) return;
      if (isFirst) firstErr = e;
      if (isFirst && e && e.rangeLimit) { done = true; clearTimeout(timer); reject(e); return; }
      if (++fails >= (asked ? 2 : 1) && (asked || !isFirst)) { done = true; clearTimeout(timer); reject(firstErr || e); return; }
      if (isFirst && !asked) ask();
    };
    const ask = () => { if (asked || done) return; asked = true; clearTimeout(timer); second().then(ok, (e) => bad(e, false)); };
    const timer = setTimeout(ask, waitMs);
    first().then(ok, (e) => bad(e, true));
  });
}
function rpcCall1(rpcUrl, method, params, fetchImpl = globalThis.fetch) {
  rpcStats.calls++;
  if (!batching || method === 'eth_getLogs') return single(rpcUrl, method, params, fetchImpl);
  return new Promise((resolve, reject) => {
    let q = queues.get(rpcUrl);
    if (!q) { q = { fetchImpl, calls: [], timer: null }; queues.set(rpcUrl, q); q.timer = setTimeout(() => flush(rpcUrl), BATCH_MS); }
    q.calls.push({ id: ++rpcId, method, params, resolve, reject });
    if (q.calls.length >= BATCH_MAX) flush(rpcUrl);
  });
}

async function single(rpcUrl, method, params, fetchImpl = globalThis.fetch) {
  rpcStats.posts++;
  let res;
  try {
    res = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
    });
  } catch (e) {
    throw new RpcError(`${method}: network error: ${e && e.message ? e.message : e}`);
  }
  if (!res.ok) {
    let text = '';
    try { text = await res.text(); } catch { /* ignore */ }
    throw new RpcError(`${method}: HTTP ${res.status} ${text.slice(0, 200)}`.trim(), {
      status: res.status,
      rangeLimit: res.status === 413 || (method === 'eth_getLogs' && res.status >= 500) || (res.status !== 429 && isRangeLimit(text)),
    });
  }
  let body;
  try { body = await res.json(); } catch (e) { throw new RpcError(`${method}: invalid JSON response`); }
  if (body && body.error) {
    const msg = String(body.error.message || 'rpc error');
    throw new RpcError(`${method}: ${msg}`, { code: body.error.code ?? null, rangeLimit: isRangeLimit(msg) });
  }
  if (!body || !('result' in body)) throw new RpcError(`${method}: missing result`);
  return body.result;
}

async function withRetries(fn, { retries, retryDelayMs, canSplit = true }) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e && e.rangeLimit && canSplit) throw e; // a smaller window is the fix, not a retry
      if (attempt < retries) await sleep(retryDelayMs * 2 ** attempt);
    }
  }
  throw last;
}

function lower(a) {
  return typeof a === 'string' ? a.toLowerCase() : a;
}

function toBlockNumber(v, name) {
  const n = typeof v === 'string' && v.startsWith('0x') ? parseInt(v, 16) : Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw new TypeError(`${name} must be a non-negative integer block number`);
  return n;
}

/** Normalize one raw log into an appcaster event, or null if it is hidden or undecodable. */
export function normalizeLog(log, index, time = null) {
  if (!log || log.removed) return null;
  const decoded = decodeLog(index, log);
  if (!decoded) return null;
  const app = lower(log.address);
  const inputs = decoded.item.inputs || [];
  const addrPos = inputs.findIndex((p) => p.type === 'address');
  let person = addrPos >= 0 ? decoded.values[addrPos] : app;
  let tokenId = null;

  if (HIDDEN.has(decoded.name)) {
    if (decoded.name !== 'Transfer') return null;
    // a mint is Transfer(from = zero, to, tokenId)
    const addrs = inputs.map((p, i) => (p.type === 'address' ? i : -1)).filter((i) => i >= 0);
    if (addrs.length < 2 || decoded.values[addrs[0]] !== ZERO_ADDRESS) return null;
    person = decoded.values[addrs[1]]; // the recipient
    const idPos = inputs.findIndex((p, i) => i > addrs[1] && /^uint\d*$/.test(p.type));
    // only an indexed id is an NFT id (ERC-721); an ERC-20 amount is not
    if (idPos >= 0 && inputs[idPos].indexed) tokenId = decoded.values[idPos];
  } else {
    const idPos = inputs.findIndex((p) => /^(_?tokenId|_?id)$/i.test(p.name || '') && /^uint\d*$/.test(p.type));
    if (idPos >= 0) tokenId = decoded.values[idPos];
  }

  return {
    app,
    block: toBlockNumber(log.blockNumber, 'blockNumber'),
    logIndex: toBlockNumber(log.logIndex, 'logIndex'),
    tx: lower(log.transactionHash),
    time,
    event: decoded.name,
    args: decoded.args,
    person: lower(person) || app,
    tokenId,
  };
}

/** Compare for newest first. */
export function newestFirst(a, b) {
  return b.block - a.block || b.logIndex - a.logIndex;
}

/**
 * Read and normalize events for all apps over the inclusive range [fromBlock, toBlock].
 * apps: contract-keyed map (or array of addresses). abis: contract-keyed map of ABI arrays.
 * Options: fetch, window (<= 10000), retries, retryDelayMs, concurrency, blockTimes (Map cache),
 * onProgress({from, to, done, total}).
 */
export async function readEvents({
  apps,
  abis,
  fromBlock,
  toBlock,
  rpcUrl = DEFAULT_RPC,
  fetch: fetchImpl = globalThis.fetch,
  window = MAX_WINDOW,
  retries = 3,
  retryDelayMs = 500,
  concurrency = 6,
  blockTimes = new Map(),
  onProgress = null,
  onPart = null,
  abiAddresses = null,
} = {}) {
  const from = toBlockNumber(fromBlock, 'fromBlock');
  const to = toBlockNumber(toBlock, 'toBlock');
  if (from > to) return [];
  const maxWindow = Math.max(1, Math.min(MAX_WINDOW, Math.floor(window) || MAX_WINDOW));
  const appList = (Array.isArray(apps) ? apps : Object.keys(apps || {})).map(lower);
  const abiMap = {};
  if (typeof abis !== 'function') for (const [k, v] of Object.entries(abis || {})) abiMap[lower(k)] = v;

  // Apps without a verified ABI yield no decoded events, so they are not queried. The filter names
  // addresses only: a topic list of every app event (over a thousand signatures) is rejected by the
  // provider even for one block (-32602), so logs are decoded and filtered here instead.
  // `abis` is a contract-keyed map, or a function (addresses with logs) -> Promise<map> so a page
  // fetches only the ABIs of contracts that actually logged something (opts.abiAddresses lists
  // which contracts have one).
  const lazyAbis = typeof abis === 'function';
  let indexes = new Map();
  const indexOf = (a, abi) => {
    if (!Array.isArray(abi)) return;
    const idx = eventIndex(abi);
    if (idx.size) indexes.set(a, idx);
  };
  let addresses;
  if (lazyAbis) {
    const have = new Set((Array.isArray(abiAddresses) ? abiAddresses : []).map(lower));
    addresses = [...new Set(appList)].filter((a) => have.has(a)).sort();
  } else {
    for (const a of new Set(appList)) indexOf(a, abiMap[a]);
    addresses = [...indexes.keys()].sort();
  }
  if (!addresses.length) return [];
  const opts = { retries, retryDelayMs };
  const ADDR_BATCH = 300; // a bounded address list per request

  const logs = [];
  const total = to - from + 1;
  let done = 0;
  const getLogs = async (a, b) => {
    const out = [];
    for (let i = 0; i < addresses.length; i += ADDR_BATCH) {
      const r = await rpcCall(rpcUrl, 'eth_getLogs', [{
        address: addresses.slice(i, i + ADDR_BATCH), fromBlock: toHex(a), toBlock: toHex(b),
      }], fetchImpl);
      if (!Array.isArray(r)) return r;
      out.push(...r);
    }
    return out;
  };

  // logs -> events: the ABIs of the contracts that logged (fetched once), decoded, filtered, deduped by tx/logIndex, timed
  const decode = async (list) => {
    if (lazyAbis) {
      const logged = [...new Set(list.filter((l) => l && !l.removed).map((l) => lower(l.address)))].filter((a) => addresses.includes(a) && !indexes.has(a));
      if (logged.length) {
        const got = (await abis(logged)) || {};
        for (const [k, v] of Object.entries(got)) indexOf(lower(k), v);
      }
    }
    const seen = new Map();
    for (const log of list) {
      const app = lower(log.address);
      const idx = indexes.get(app);
      if (!idx) continue;
      const block = toBlockNumber(log.blockNumber, 'blockNumber');
      if (block < from || block > to) continue;
      const ev = normalizeLog(log, idx);
      if (!ev) continue;
      const key = `${ev.tx}:${ev.logIndex}`;
      if (seen.has(key)) continue;
      if (log.blockTimestamp != null && !blockTimes.has(block)) {
        blockTimes.set(block, toBlockNumber(log.blockTimestamp, 'blockTimestamp'));
      }
      seen.set(key, ev);
    }
    const events = [...seen.values()];
    // timestamps, one request per block
    const missing = [...new Set(events.map((e) => e.block))].filter((b) => !blockTimes.has(b));
    let next = 0;
    const worker = async () => {
      while (next < missing.length) {
        const b = missing[next++];
        let block;
        try {
          block = await withRetries(() => rpcCall(rpcUrl, 'eth_getBlockByNumber', [toHex(b), false], fetchImpl), opts);
        } catch (e) {
          throw new RangeMissingError(b, b, e);
        }
        if (!block || block.timestamp == null) throw new RangeMissingError(b, b, new Error('block not found'));
        blockTimes.set(b, toBlockNumber(block.timestamp, 'timestamp'));
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, missing.length)) }, worker));
    for (const e of events) e.time = blockTimes.get(e.block);
    return events.sort(newestFirst);
  };

  // read [a, b]; on a range limit, split and read both halves at once. Once a range has been split, each piece's
  // rows go to onPart as that piece answers, so a slow half never holds back the rows of the half that answered.
  const readRange = async (a, b, split = false) => {
    let result;
    try {
      // a single block cannot shrink further: an error there gets the bounded retries instead
      result = await withRetries(() => getLogs(a, b), { ...opts, canSplit: b > a });
    } catch (e) {
      if (e && e.rangeLimit && b > a) {
        const mid = a + Math.floor((b - a) / 2);
        await Promise.all([readRange(a, mid, true), readRange(mid + 1, b, true)]);
        return;
      }
      throw new RangeMissingError(a, b, e);
    }
    if (!Array.isArray(result)) throw new RangeMissingError(a, b, new Error('eth_getLogs returned no list'));
    for (const log of result) logs.push(log);
    done += b - a + 1;
    if (onProgress) onProgress({ from: a, to: b, done, total });
    if (split && typeof onPart === 'function') {
      const part = await decode(result).catch(() => null);
      if (part && part.length) { try { onPart({ from: a, to: b, events: part }); } catch { /* the whole range is returned at the end */ } }
    }
  };

  for (let a = from; a <= to; a += maxWindow) {
    await readRange(a, Math.min(to, a + maxWindow - 1));
  }

  return decode(logs);
}

/** Latest block of a tag ('latest', 'finalized', 'safe' or a number): {number, hash, time}. */
export async function getBlock(tag, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch, retries = 3, retryDelayMs = 500 } = {}) {
  const param = typeof tag === 'number' ? toHex(tag) : tag;
  const block = await withRetries(() => rpcCall(rpcUrl, 'eth_getBlockByNumber', [param, false], fetchImpl), { retries, retryDelayMs });
  if (!block) throw new Error(`block ${tag} not found`);
  return {
    number: toBlockNumber(block.number, 'number'),
    hash: lower(block.hash),
    time: toBlockNumber(block.timestamp, 'timestamp'),
  };
}

export { eventTopic };
