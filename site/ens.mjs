// ENS names for wallets, checked both ways, by read-only eth_call on Ethereum mainnet through the
// ENS Universal Resolver (ENSv1 and ENSv2 names, with EIP-3668 CCIP-Read). A wallet gets a name only
// when its primary (reverse) name resolves forwards to the same wallet. Everything else is left out
// and the page shows the shortened address. No other identity source is consulted.
import { keccak256 } from './codec/keccak.mjs';
import { DEFAULT_RPC, rpcCall, isRpcBatching } from './chain.mjs';
import { ens_normalize as ensNormalize } from './vendor/ens-normalize.mjs';

// ENS Universal Resolver, Ethereum mainnet: the one entry point for ENSv1 and ENSv2 names
// (names registered since ENSv2, October 2026, are only reachable through it).
// Source: https://docs.ens.domains/resolvers/universal ("0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe").
export const UNIVERSAL_RESOLVER = '0xeeeeeeee14d718c2b47d9923deab1335e144eeee';

// 4-byte selectors: keccak256 of the signature, first 4 bytes.
export const SEL_RESOLVE = '0x9061b923'; // resolve(bytes name, bytes data) -> (bytes, address)
export const SEL_REVERSE = '0x5d78a217'; // reverse(bytes addr, uint256 coinType) -> (string, address, address)
export const SEL_ADDR = '0x3b3b57de'; // addr(bytes32)
export const ERR_OFFCHAIN = '0x556f1830'; // OffchainLookup(address,string[],bytes,bytes4,bytes), EIP-3668
// Universal Resolver errors that mean "this name has no address record": not a failed read.
export const NO_RECORD = new Set([
  '0x77209fe8', // ResolverNotFound(bytes)
  '0x1e9535f2', // ResolverNotContract(bytes,address)
  '0x7b1c461b', // UnsupportedResolverProfile(bytes4)
  '0x95c0c752', // ResolverError(bytes)
  '0xef9c03ce', // ReverseAddressMismatch(string,bytes)
]);
export const COIN_ETH = 60;
export const MAX_CCIP = 4; // EIP-3668 round trips allowed per call

export const BATCH = 4; // wallets asked at a time

const ZERO = '0x' + '0'.repeat(40);
const ADDRESS_RE = /^0x[0-9a-f]{40}$/;

// lowercase address -> verified name, or null when ENS gives none (or it did not verify)
const cache = new Map();

export function clearCache() {
  cache.clear();
}

function hexToBytes(hex) {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** EIP-137 namehash of an already normalized name. */
export function namehash(name) {
  let node = new Uint8Array(32);
  if (!name) return '0x' + '0'.repeat(64);
  const labels = name.split('.');
  for (let i = labels.length - 1; i >= 0; i--) {
    const label = hexToBytes(keccak256(labels[i]));
    const buf = new Uint8Array(64);
    buf.set(node, 0);
    buf.set(label, 32);
    node = hexToBytes(keccak256(buf));
  }
  return '0x' + Array.from(node, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * ENSIP-15 normalization (adraffy/ens-normalize): "Café.eth" -> "café.eth". null when the name
 * is not a valid ENS name, or has fewer than two labels. Used for forward lookups (search) and
 * for reverse records alike.
 */
export function normalizeName(name) {
  if (typeof name !== 'string') return null;
  const raw = name.trim();
  if (!raw || raw.length > 255) return null;
  let n;
  try { n = ensNormalize(raw); } catch { return null; }
  if (!n || n.length > 255 || n.split('.').length < 2) return null;
  return n;
}


function wordToAddress(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]*$/.test(hex)) throw new Error('bad eth_call result');
  const h = hex.slice(2);
  if (h.length === 0) return ZERO; // no code or empty return: no record
  if (h.length < 64) throw new Error('short eth_call result');
  return ('0x' + h.slice(24, 64)).toLowerCase();
}

/** Decode an ABI-encoded `string` return value; '' when empty. */
export function decodeString(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]*$/.test(hex)) throw new Error('bad eth_call result');
  const h = hex.slice(2);
  if (h.length === 0) return '';
  if (h.length < 128) throw new Error('short eth_call result');
  const off = parseInt(h.slice(0, 64), 16) * 2;
  if (!Number.isSafeInteger(off) || off + 64 > h.length) throw new Error('bad string offset');
  const len = parseInt(h.slice(off, off + 64), 16);
  if (!Number.isSafeInteger(len) || off + 64 + len * 2 > h.length) throw new Error('bad string length');
  const bytes = hexToBytes(h.slice(off + 64, off + 64 + len * 2));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

const strip = (h) => h.replace(/^0x/, '');
const word = (n) => BigInt(n).toString(16).padStart(64, '0');
function encBytes(hex) {
  const h = strip(hex);
  return word(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, '0');
}
/** ABI-encode a list of `bytes` arguments (all dynamic). */
export function encodeBytesArgs(...items) {
  let head = ''; let tail = '';
  const base = items.length * 32;
  for (const it of items) { head += word(base + tail.length / 2); tail += encBytes(it); }
  return head + tail;
}
/** DNS wire format of a normalized name, as the Universal Resolver takes it. */
export function dnsEncode(name) {
  const enc = new TextEncoder();
  let out = '0x';
  for (const label of name.split('.')) {
    const b = enc.encode(label);
    if (b.length < 1 || b.length > 255) throw new Error('bad label');
    out += b.length.toString(16).padStart(2, '0') + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return out + '00';
}

// ABI reading helpers over a 0x-less hex string; offsets in bytes
const at = (h, off) => h.slice(off * 2, off * 2 + 64);
const uintAt = (h, off) => { const v = parseInt(at(h, off), 16); if (!Number.isSafeInteger(v)) throw new Error('bad abi word'); return v; };
function bytesAt(h, off) {
  const len = uintAt(h, off);
  if ((off + 32 + len) * 2 > h.length) throw new Error('bad abi bytes');
  return '0x' + h.slice((off + 32) * 2, (off + 32 + len) * 2);
}
function stringAt(h, off) {
  return new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(bytesAt(h, off)));
}

/** Decode OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData). */
export function decodeOffchainLookup(data) {
  const h = strip(data).slice(8);
  const sender = ('0x' + at(h, 0).slice(24)).toLowerCase();
  const urlsOff = uintAt(h, 32);
  const n = uintAt(h, urlsOff);
  const urls = [];
  for (let i = 0; i < Math.min(n, 8); i++) urls.push(stringAt(h, urlsOff + 32 + uintAt(h, urlsOff + 32 + i * 32)));
  return {
    sender, urls, callData: bytesAt(h, uintAt(h, 64)),
    callback: '0x' + at(h, 96).slice(0, 8), extraData: bytesAt(h, uintAt(h, 128)),
  };
}

class CallRevert extends Error {
  constructor(data) { super('execution reverted'); this.name = 'CallRevert'; this.data = data; }
}

let rid = 0;
/** One read-only eth_call; a revert throws CallRevert carrying its data. */
async function rawCall(rpcUrl, fetchImpl, to, data) {
  if (isRpcBatching()) {
    // in the browser: one entry of the page's JSON-RPC batch
    let r;
    try { r = await rpcCall(rpcUrl, 'eth_call', [{ to, data }, 'latest'], fetchImpl); } catch (e) {
      const d = typeof e?.data === 'string' ? e.data : e?.data?.data;
      if (typeof d === 'string' && /^0x[0-9a-fA-F]{8}/.test(d)) throw new CallRevert(d.toLowerCase());
      throw e;
    }
    if (typeof r !== 'string' || !/^0x[0-9a-fA-F]*$/.test(r)) throw new Error('eth_call: bad result');
    return r;
  }
  let res;
  try {
    res = await fetchImpl(rpcUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method: 'eth_call', params: [{ to, data }, 'latest'] }),
    });
  } catch (e) { throw new Error(`eth_call: network error: ${e?.message ?? e}`); }
  if (!res.ok) throw new Error(`eth_call: HTTP ${res.status}`);
  const body = await res.json();
  if (body?.error) {
    const d = typeof body.error.data === 'string' ? body.error.data : body.error.data?.data;
    if (typeof d === 'string' && /^0x[0-9a-fA-F]{8}/.test(d)) throw new CallRevert(d.toLowerCase());
    throw new Error(`eth_call: ${body.error.message || 'rpc error'}`);
  }
  if (typeof body?.result !== 'string' || !/^0x[0-9a-fA-F]*$/.test(body.result)) throw new Error('eth_call: bad result');
  return body.result;
}

/** Ask one CCIP-Read gateway (EIP-3668): GET when the URL has {data}, else POST. */
async function askGateway(fetchImpl, url, sender, callData) {
  if (!/^https:\/\//i.test(url)) throw new Error('gateway not https');
  const filled = url.replace('{sender}', sender).replace('{data}', callData);
  const res = url.includes('{data}')
    ? await fetchImpl(filled, { method: 'GET' })
    : await fetchImpl(filled, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: callData, sender }) });
  if (!res.ok) throw new Error(`gateway HTTP ${res.status}`);
  const j = await res.json();
  if (typeof j?.data !== 'string' || !/^0x[0-9a-fA-F]*$/.test(j.data)) throw new Error('gateway bad data');
  return j.data;
}

/** eth_call that follows EIP-3668 OffchainLookup reverts (CCIP-Read), up to MAX_CCIP times. */
export async function ccipCall(rpcUrl, fetchImpl, to, data) {
  let target = to; let payload = data;
  for (let round = 0; round <= MAX_CCIP; round++) {
    try {
      return await rawCall(rpcUrl, fetchImpl, target, payload);
    } catch (e) {
      if (!(e instanceof CallRevert) || !e.data.startsWith(ERR_OFFCHAIN) || round === MAX_CCIP) throw e;
      const q = decodeOffchainLookup(e.data);
      if (q.sender !== target.toLowerCase()) throw new Error('OffchainLookup sender mismatch');
      let answer = null; let last = null;
      for (const url of q.urls) {
        try { answer = await askGateway(fetchImpl, url, q.sender, q.callData); break; } catch (err) { last = err; }
      }
      if (answer == null) throw last || new Error('no gateway answered');
      payload = q.callback + encodeBytesArgs(answer, q.extraData);
    }
  }
  throw new Error('too many offchain lookups');
}

/** Forward: the ETH address of a normalized name via the Universal Resolver; ZERO when it has none. */
export async function forwardAddress(name, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch } = {}) {
  const inner = SEL_ADDR + strip(namehash(name));
  let out;
  try {
    out = await ccipCall(rpcUrl, fetchImpl, UNIVERSAL_RESOLVER, SEL_RESOLVE + encodeBytesArgs(dnsEncode(name), inner));
  } catch (e) {
    if (e instanceof CallRevert && NO_RECORD.has(e.data.slice(0, 10))) return ZERO;
    throw e;
  }
  const h = strip(out);
  if (h.length < 128) throw new Error('short resolve result');
  return wordToAddress(bytesAt(h, uintAt(h, 0)));
}

/** Reverse: the primary name the Universal Resolver reports for an address, or '' when none. */
export async function reverseName(address, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch } = {}) {
  let out;
  try {
    out = await ccipCall(rpcUrl, fetchImpl, UNIVERSAL_RESOLVER, SEL_REVERSE + word(64) + word(COIN_ETH) + encBytes(address));
  } catch (e) {
    if (e instanceof CallRevert && NO_RECORD.has(e.data.slice(0, 10))) return '';
    throw e;
  }
  const h = strip(out);
  if (h.length < 192) throw new Error('short reverse result');
  return stringAt(h, uintAt(h, 0));
}

/**
 * Resolve one wallet, both ways through the Universal Resolver: address -> primary name, then
 * that name -> address, which must be the same wallet. Returns the name, or null when there is
 * none or it does not point back. Throws when a call fails, so the caller can leave just this
 * wallet out (and ask again later).
 */
export async function resolveOne(address, opts = {}) {
  const addr = address.toLowerCase();
  const name = normalizeName(await reverseName(addr, opts));
  if (!name) return null;
  const forward = await forwardAddress(name, opts);
  return forward === addr ? name : null;
}

/**
 * Names for wallets, checked both ways: {lowercase address: name}.
 * Wallets without a verified name, or whose lookup failed, are left out.
 */
export async function resolveNames(addresses, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch } = {}) {
  const wanted = [...new Set((addresses || [])
    .filter((a) => typeof a === 'string')
    .map((a) => a.toLowerCase())
    .filter((a) => ADDRESS_RE.test(a) && a !== ZERO))];
  const todo = wanted.filter((a) => !cache.has(a));
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const results = await Promise.allSettled(batch.map((a) => resolveOne(a, { rpcUrl, fetch: fetchImpl })));
    results.forEach((r, j) => {
      // a failure is not remembered, so a later visit asks again
      if (r.status === 'fulfilled') cache.set(batch[j], r.value);
    });
  }
  const out = {};
  for (const a of wanted) {
    const name = cache.get(a);
    if (name) out[a] = name;
  }
  return out;
}

/** True once an address's name lookup finished (a verified name or a confirmed "no name"); a failed lookup is not settled. */
export function isSettled(address) { return cache.has(String(address ?? '').toLowerCase()); }

/**
 * Forward lookup: the address an ENS name points to, or null. Used by the search box only;
 * a wallet still shows a name only when its reverse record agrees (resolveNames).
 */
export async function resolveAddress(name, opts = {}) {
  const r = await lookupName(name, opts);
  return r.status === 'found' ? r.address : null;
}

/**
 * Forward lookup with its outcome told apart, for the search box:
 *   {status:'invalid', name}            not a valid ENS name (ENSIP-15); nothing was asked
 *   {status:'none', name}               a valid name with no resolver or no address record
 *   {status:'found', name, address}     the address the name points to
 * A failed read throws, so the caller can say the lookup itself failed.
 */
export async function lookupName(name, opts = {}) {
  const n = normalizeName(String(name ?? ''));
  if (!n) return { status: 'invalid', name: String(name ?? '').trim() };
  const addr = await forwardAddress(n, opts);
  return addr === ZERO ? { status: 'none', name: n } : { status: 'found', name: n, address: addr };
}
