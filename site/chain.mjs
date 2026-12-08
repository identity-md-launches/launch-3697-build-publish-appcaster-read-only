// appcaster event reader: browser and Node, no dependencies, read-only JSON-RPC.
// readEvents({apps, abis, fromBlock, toBlock, rpcUrl}) scans an inclusive block range
// with eth_getLogs over all app addresses at once and returns normalized events, newest first:
//   {app, block, logIndex, tx, time, event, args, person, tokenId}
// It throws (RangeMissingError) rather than returning a partial result when a range cannot be read.

import { eventIndex, decodeLog, eventTopic } from './codec/abi.mjs';

export const DEFAULT_RPC = 'https://rpc.mevblocker.io';
export const MAX_WINDOW = 10000;
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const HIDDEN = new Set(['Approval', 'ApprovalForAll', 'Transfer']);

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
  constructor(message, { code = null, status = null, rangeLimit = false, aborted = false } = {}) {
    super(message);
    this.name = 'RpcError';
    this.aborted = aborted;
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

/** One JSON-RPC call. Throws RpcError; rangeLimit marks errors that a smaller window may fix. */
export async function rpcCall(rpcUrl, method, params, fetchImpl = globalThis.fetch, { timeoutMs = 0, signal = null } = {}) {
  if (signal && signal.aborted) throw new RpcError(`${method}: aborted`, { aborted: true });
  // every request can be aborted: by the caller's deadline (signal) or by its own timeout
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs) : null;
  const onAbort = () => ctrl.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  let res;
  try {
    res = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
      signal: ctrl.signal,
    });
  } catch (e) {
    if (signal && signal.aborted) throw new RpcError(`${method}: aborted`, { aborted: true });
    if (timedOut) throw new RpcError(`${method}: no answer within ${timeoutMs} ms`);
    throw new RpcError(`${method}: network error: ${e && e.message ? e.message : e}`);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
  if (!res.ok) {
    let text = '';
    try { text = await res.text(); } catch { /* ignore */ }
    throw new RpcError(`${method}: HTTP ${res.status} ${text.slice(0, 200)}`.trim(), {
      status: res.status,
      rangeLimit: res.status === 413 || res.status === 504 || (res.status !== 429 && isRangeLimit(text)),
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

async function withRetries(fn, { retries, retryDelayMs }) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e && (e.rangeLimit || e.aborted)) throw e; // a smaller window is the fix, not a retry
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
    // an ERC-1155 mint is TransferSingle(operator, from = zero, to, id, value): the person is the recipient
    if (decoded.name === 'TransferSingle' && lower(decoded.args && decoded.args.from) === ZERO_ADDRESS && decoded.args.to) {
      person = decoded.args.to;
    }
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
 * Every address in `apps` goes into each eth_getLogs filter; only apps with an event ABI are decoded.
 * Options: fetch, window (<= 10000), retries, retryDelayMs, concurrency, blockTimes (Map cache),
 * timeoutMs (per request), signal (AbortSignal for the whole read), onProgress({from, to, done, total}).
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
  timeoutMs = 0,
  signal = null,
  onProgress = null,
} = {}) {
  const from = toBlockNumber(fromBlock, 'fromBlock');
  const to = toBlockNumber(toBlock, 'toBlock');
  if (from > to) return [];
  const maxWindow = Math.max(1, Math.min(MAX_WINDOW, Math.floor(window) || MAX_WINDOW));
  const appList = (Array.isArray(apps) ? apps : Object.keys(apps || {})).map(lower);
  const abiMap = {};
  for (const [k, v] of Object.entries(abis || {})) abiMap[lower(k)] = v;

  // All app addresses go into the log filter together. The ABI indexes only gate decoding:
  // logs of apps without a verified event ABI are returned by the node but not shown.
  const indexes = new Map();
  const topics = new Set();
  for (const a of new Set(appList)) {
    const abi = abiMap[a];
    if (!Array.isArray(abi)) continue;
    const idx = eventIndex(abi);
    if (!idx.size) continue;
    indexes.set(a, idx);
    for (const [t, items] of idx) {
      if (items.some((it) => it.name !== 'Approval' && it.name !== 'ApprovalForAll')) topics.add(t);
    }
  }
  if (!indexes.size || !topics.size) return [];
  const addresses = [...new Set(appList)].filter((a) => /^0x[0-9a-f]{40}$/.test(a)).sort();
  const topic0 = [...topics].sort();
  const opts = { retries, retryDelayMs };
  const callOpts = { timeoutMs, signal };

  const logs = [];
  const total = to - from + 1;
  let done = 0;
  const getLogs = (a, b) => rpcCall(rpcUrl, 'eth_getLogs', [{
    address: addresses, topics: [topic0], fromBlock: toHex(a), toBlock: toHex(b),
  }], fetchImpl, callOpts);

  // read [a, b]; on a range limit, split and read both halves
  const readRange = async (a, b) => {
    let result;
    try {
      result = await withRetries(() => getLogs(a, b), opts);
    } catch (e) {
      if (e && e.rangeLimit && b > a) {
        const mid = a + Math.floor((b - a) / 2);
        await readRange(a, mid);
        await readRange(mid + 1, b);
        return;
      }
      throw new RangeMissingError(a, b, e);
    }
    if (!Array.isArray(result)) throw new RangeMissingError(a, b, new Error('eth_getLogs returned no list'));
    for (const log of result) logs.push(log);
    done += b - a + 1;
    if (onProgress) onProgress({ from: a, to: b, done, total });
  };

  for (let a = from; a <= to; a += maxWindow) {
    await readRange(a, Math.min(to, a + maxWindow - 1));
  }

  // decode, filter, dedupe by tx/logIndex
  const seen = new Map();
  for (const log of logs) {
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
        block = await withRetries(() => rpcCall(rpcUrl, 'eth_getBlockByNumber', [toHex(b), false], fetchImpl, callOpts), opts);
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
}

/** Latest block of a tag ('latest', 'finalized', 'safe' or a number): {number, hash, time}. */
export async function getBlock(tag, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch, retries = 3, retryDelayMs = 500, timeoutMs = 0, signal = null } = {}) {
  const param = typeof tag === 'number' ? toHex(tag) : tag;
  const block = await withRetries(() => rpcCall(rpcUrl, 'eth_getBlockByNumber', [param, false], fetchImpl, { timeoutMs, signal }), { retries, retryDelayMs });
  if (!block) throw new Error(`block ${tag} not found`);
  return {
    number: toBlockNumber(block.number, 'number'),
    hash: lower(block.hash),
    time: toBlockNumber(block.timestamp, 'timestamp'),
  };
}

export { eventTopic };
