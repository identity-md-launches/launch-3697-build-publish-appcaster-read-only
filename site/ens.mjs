// ENS names for wallets, checked both ways, by read-only eth_call on Ethereum mainnet.
// A wallet gets a name only when its reverse record names it and that name's forward
// address record points back at the same wallet. Everything else is left out and the
// page shows the shortened address. No other identity source is consulted.
import { keccak256 } from './codec/keccak.mjs';
import { rpcCall, DEFAULT_RPC } from './chain.mjs';
import { ens_normalize as ensNormalize } from './vendor/ens-normalize.mjs';

// ENS Registry (with fallback), Ethereum mainnet.
// Source: https://docs.ens.domains/learn/deployments ("Mainnet (ENSv1)", ENS Registry).
export const ENS_REGISTRY = '0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e';

// 4-byte selectors: keccak256 of the signature, first 4 bytes.
export const SEL_RESOLVER = '0x0178b8bf'; // resolver(bytes32)
export const SEL_NAME = '0x691f3431'; // name(bytes32)
export const SEL_ADDR = '0x3b3b57de'; // addr(bytes32)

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

export function reverseNode(address) {
  return namehash(address.toLowerCase().slice(2) + '.addr.reverse');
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

function call(rpcUrl, fetchImpl, to, selector, node) {
  return rpcCall(rpcUrl, 'eth_call', [{ to, data: selector + node.slice(2) }, 'latest'], fetchImpl);
}

/**
 * Resolve one wallet. Returns the verified name, or null when there is none.
 * Throws when a call fails, so the caller can leave just this wallet out.
 */
export async function resolveOne(address, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch } = {}) {
  const addr = address.toLowerCase();
  const rnode = reverseNode(addr);
  const rres = wordToAddress(await call(rpcUrl, fetchImpl, ENS_REGISTRY, SEL_RESOLVER, rnode));
  if (rres === ZERO) return null;
  const name = normalizeName(decodeString(await call(rpcUrl, fetchImpl, rres, SEL_NAME, rnode)));
  if (!name) return null;
  const fnode = namehash(name);
  const fres = wordToAddress(await call(rpcUrl, fetchImpl, ENS_REGISTRY, SEL_RESOLVER, fnode));
  if (fres === ZERO) return null;
  const forward = wordToAddress(await call(rpcUrl, fetchImpl, fres, SEL_ADDR, fnode));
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
export async function lookupName(name, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch } = {}) {
  const n = normalizeName(String(name ?? ''));
  if (!n) return { status: 'invalid', name: String(name ?? '').trim() };
  const node = namehash(n);
  const res = wordToAddress(await call(rpcUrl, fetchImpl, ENS_REGISTRY, SEL_RESOLVER, node));
  if (res === ZERO) return { status: 'none', name: n };
  const addr = wordToAddress(await call(rpcUrl, fetchImpl, res, SEL_ADDR, node));
  return addr === ZERO ? { status: 'none', name: n } : { status: 'found', name: n, address: addr };
}
