// Wallet or contract, for addresses first seen after the snapshots were classified.
// The same rule as scripts/contracts.mjs: an address with no code, an EIP-7702 delegated
// account (0xef0100…), a Safe (getThreshold() answers) or an ERC-4337 account (entryPoint()
// answers) is a wallet; any other address with code is a contract and is never ranked as a
// person. Read-only eth_getCode / eth_call against the latest block. Until an address has a
// verdict it is left out of the rankings (the page says it is still checking); a failed read,
// including a rate-limited one, is never a verdict and is retried after RETRY_MS.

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

/**
 * True only for an answer that settles "this contract does not have that function": an EVM
 * revert (JSON-RPC code 3, or a message saying the execution reverted / hit an invalid opcode).
 * Rate limits (-32005, 429 text), timeouts, internal errors and transport failures are not
 * verdicts: they leave the address unknown, to be asked again.
 */
export function isRevert(e) {
  if (e?.status != null) return false; // an HTTP error is the provider's, not the contract's
  if (e?.code === 3) return true; // EIP-1474 execution error: the call reverted
  const msg = String(e?.message ?? '');
  if (/rate.?limit|limit exceeded|too many|capacity|time.?out|timed out|unavailable|throttl|quota/i.test(msg)) return false;
  if (e?.code === -32005) return false; // EIP-1474 limit exceeded
  return /execution reverted|\brevert|invalid opcode|vm execution error/i.test(msg);
}

/**
 * Decide one address. Throws while undecided: a network or provider failure (also a JSON-RPC
 * rate-limit error) on any check that could still make it a wallet. 'contract' is returned only
 * when both wallet checks concluded: each call reverted or answered nothing.
 */
export async function classifyAddress(addr, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch } = {}) {
  const code = lc(await rpcCall(rpcUrl, 'eth_getCode', [addr, 'latest'], fetchImpl));
  if (code === '0x' || code === '') return 'wallet';
  if (code.startsWith('0xef0100') && code.length === 2 + 46) return 'wallet';
  let unsure = null;
  for (const data of [SEL_THRESHOLD, SEL_ENTRYPOINT]) {
    try {
      if (answers(await rpcCall(rpcUrl, 'eth_call', [{ to: addr, data }, 'latest'], fetchImpl))) return 'wallet';
    } catch (e) {
      if (!isRevert(e)) unsure = unsure || e; // try the other check; it may still prove a wallet
    }
  }
  if (unsure) throw unsure;
  return 'contract';
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const a = queue.shift();
    running++;
    classifyAddress(a, options)
      .then((v) => { verdicts.set(a, v); failedAt.delete(a); fresh = true; })
      .catch(() => { failedAt.set(a, Date.now()); retryAfterDeadline(a); /* unknown: asked again after RETRY_MS */ })
      .finally(() => {
        queued.delete(a); running--;
        if (!queue.length && !running && fresh) { fresh = false; try { listener?.(); } catch { /* redraw is best effort */ } }
        pump();
      });
  }
}

// After a failed check, each address gets its own retry once its own deadline (RETRY_MS after
// its failure) has passed: it is queued again directly, so it never waits on another
// address's timer or on a redraw, and the page's "checking" note ends with a verdict.
const retryTimers = new Map();
function retryAfterDeadline(a) {
  if (retryTimers.has(a) || typeof globalThis.setTimeout !== 'function') return;
  const t = globalThis.setTimeout(() => {
    retryTimers.delete(a);
    if (verdicts.has(a) || queued.has(a)) return;
    failedAt.delete(a); // its deadline passed: ask again now
    queued.add(a); queue.push(a); pump();
  }, RETRY_MS + 50);
  t?.unref?.();
  retryTimers.set(a, t);
}

/** How many of these addresses have no verdict yet (being checked, or waiting to be asked again). */
export function pendingOf(addrs) {
  let n = 0;
  for (const x of addrs || []) if (!verdicts.has(lc(x))) n++;
  return n;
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
export function resetVerdicts() { for (const t of retryTimers.values()) globalThis.clearTimeout?.(t); retryTimers.clear(); verdicts.clear(); queued.clear(); failedAt.clear(); queue = []; fresh = false; }
