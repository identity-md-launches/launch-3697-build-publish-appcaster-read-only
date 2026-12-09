// Wallet or contract, for addresses first seen after the snapshots were classified.
// The same rule as scripts/contracts.mjs: an address with no code, an EIP-7702 delegated
// account (0xef0100…), a Safe (getThreshold() answers) or an ERC-4337 account (entryPoint()
// answers) is a wallet; any other address with code is a contract and is never ranked as a
// person. Read-only eth_getCode / eth_call against the latest block. Until an address has a
// verdict it is left out of the rankings; a failed read is retried on a later request.

import { rpcCall, DEFAULT_RPC } from './chain.mjs';

const SEL_THRESHOLD = '0xe75235b8'; // getThreshold() — Safe
const SEL_ENTRYPOINT = '0xb0d691fe'; // entryPoint() — ERC-4337 accounts
const CONCURRENCY = 4;

const verdicts = new Map(); // address -> 'wallet' | 'contract'
const queued = new Set();
const failedAt = new Map(); // address -> time of the last failed check (retried after RETRY_MS)
export const RETRY_MS = 30000;
let fresh = false;
let queue = [];
let running = 0;
let listener = null;
let options = {};

const lc = (a) => String(a ?? '').toLowerCase();
const answers = (r) => typeof r === 'string' && /^0x[0-9a-f]{64,}$/i.test(r) && !/^0x0*$/.test(r);

/** Called after each batch of verdicts arrives (the page redraws its rankings). */
export function onVerdicts(fn) { listener = typeof fn === 'function' ? fn : null; }
/** RPC endpoint and fetch used for the checks (tests and the page pass their own). */
export function setWalletOptions(o) { options = o && typeof o === 'object' ? o : {}; }
/** 'wallet', 'contract', or null while unknown. */
export function verdictOf(addr) { return verdicts.get(lc(addr)) ?? null; }

/** Decide one address. A network failure throws; a call that reverts just does not answer. */
export async function classifyAddress(addr, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch } = {}) {
  const code = lc(await rpcCall(rpcUrl, 'eth_getCode', [addr, 'latest'], fetchImpl));
  if (code === '0x' || code === '') return 'wallet';
  if (code.startsWith('0xef0100') && code.length === 2 + 46) return 'wallet';
  for (const data of [SEL_THRESHOLD, SEL_ENTRYPOINT]) {
    try {
      if (answers(await rpcCall(rpcUrl, 'eth_call', [{ to: addr, data }, 'latest'], fetchImpl))) return 'wallet';
    } catch (e) {
      // a JSON-RPC error (revert, no such function) means "does not answer"; a transport failure is unknown
      if (e?.code == null && !/revert/i.test(String(e?.message))) throw e;
    }
  }
  return 'contract';
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const a = queue.shift();
    running++;
    classifyAddress(a, options)
      .then((v) => { verdicts.set(a, v); failedAt.delete(a); fresh = true; })
      .catch(() => { failedAt.set(a, Date.now()); /* unknown: asked again on a later request */ })
      .finally(() => {
        queued.delete(a); running--;
        if (!queue.length && !running && fresh) { fresh = false; try { listener?.(); } catch { /* redraw is best effort */ } }
        pump();
      });
  }
}

/** Ask for verdicts on addresses not decided yet (each at most once at a time). */
export function requestVerdicts(addrs) {
  for (const x of addrs || []) {
    const a = lc(x);
    if (!/^0x[0-9a-f]{40}$/.test(a) || verdicts.has(a) || queued.has(a)) continue;
    if (Date.now() - (failedAt.get(a) ?? -Infinity) < RETRY_MS) continue;
    queued.add(a); queue.push(a);
  }
  pump();
}

/** For tests: forget every verdict. */
export function resetVerdicts() { verdicts.clear(); queued.clear(); failedAt.clear(); queue = []; fresh = false; }
