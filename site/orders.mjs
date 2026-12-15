// Jobs a wallet ordered from the swarm: the imd Intake contract on Ethereum mainnet.
// Source (verified on Sourcify, chain 1): Intake v2 at 0xa43e6F75ee006411F79Ac1C84120606C2330DE82,
// deployed in block 26,164,897. Two events are read:
//   Requested(bytes32 indexed requestId, address indexed payer, bytes32 indexed action, bytes body,
//             address callbackTarget, bytes4 callbackSelector, address asset, uint256 amount)
//   Paid(bytes32 indexed quoteHash, address indexed payer, address asset, uint256 amount)
// Only who, when, which transaction and (for Requested) the kind and the start of the ask are
// kept. The asset and the amount are never decoded, stored or shown. Read-only JSON-RPC.

import { keccak256 } from './codec/keccak.mjs';
import { rpcCall, getBlock, DEFAULT_RPC } from './chain.mjs';

import { INTAKE, TOPIC_REQUESTED } from './intake-ids.mjs';
export { INTAKE, TOPIC_REQUESTED };
export const INTAKE_BLOCK = 26164897;
export const TOPIC_PAID = keccak256('Paid(bytes32,address,address,uint256)');
export const TEXT_MAX = 140; // characters of the ask shown
export const WINDOW = 10000; // blocks per eth_getLogs

const lc = (a) => String(a ?? '').toLowerCase();
const hexToBytes = (h) => { const s = h.replace(/^0x/, ''); const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16); return o; };

/** The `action` topic as text: "job.open@job-1". '' when it is not printable. */
export function actionName(topic) {
  try {
    const s = new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(topic)).replace(/\0+$/, '');
    return /^[\x21-\x7e]{1,32}$/.test(s) ? s : '';
  } catch { return ''; }
}

/** The `body` (first dynamic field of the data) as UTF-8 text, or null when it cannot be read. */
export function bodyText(data) {
  try {
    const h = String(data).replace(/^0x/, '');
    const off = parseInt(h.slice(0, 64), 16) * 2;
    const len = parseInt(h.slice(off, off + 64), 16);
    if (!Number.isSafeInteger(off) || !Number.isSafeInteger(len) || off + 64 + len * 2 > h.length) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(h.slice(off + 64, off + 64 + len * 2)));
  } catch { return null; }
}

/** Plain one-line text: control characters dropped, white space collapsed, at most `max` characters. */
export function plainText(s, max = TEXT_MAX) {
  const flat = String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  const cps = Array.from(flat);
  return cps.length > max ? cps.slice(0, max).join('').trimEnd() + '…' : flat;
}

/** What kind of order an action and body are, in words, or null. */
export function orderKind(action, body) {
  const [verb] = String(action || '').split('@');
  const skill = body && typeof body === 'object' ? String(body.skill || '') : '';
  if (verb === 'goal.start') return 'goal';
  if (verb === 'job.open') return skill === 'build-website' ? 'new site' : 'job';
  if (verb === 'job.continue') return skill === 'build-website' ? 'change to a site' : 'follow-up job';
  if (verb === 'launch.open') return 'new app';
  if (verb === 'workflow.open') return 'workflow';
  if (verb === 'oracle.request' || verb === 'oracle.group') return 'oracle question';
  return null;
}

/** The ask in a body: its objective, question or request, as plain text (first 140 characters). */
export function askText(body, raw) {
  if (body && typeof body === 'object') {
    const q = Array.isArray(body.questions) ? body.questions[0]?.question : null;
    for (const v of [body.objective, body.question, body.request, q, body.title]) if (typeof v === 'string' && v.trim()) return plainText(v);
    return '';
  }
  return typeof raw === 'string' ? plainText(raw) : '';
}

/** One raw log -> {tx, block, i, payer, kind, text} (no asset, no amount), or null. */
export function orderFromLog(log) {
  const t = log?.topics || [];
  if (lc(log?.address) !== INTAKE) return null;
  const tx = lc(log.transactionHash);
  const block = parseInt(log.blockNumber, 16);
  const i = parseInt(log.logIndex, 16);
  if (!/^0x[0-9a-f]{64}$/.test(tx) || !Number.isSafeInteger(block)) return null;
  if (t[0] === TOPIC_PAID && t.length >= 3) return { tx, block, i, payer: '0x' + lc(t[2]).slice(26) };
  if (t[0] !== TOPIC_REQUESTED || t.length < 4) return null;
  const out = { tx, block, i, payer: '0x' + lc(t[2]).slice(26) };
  const action = actionName(t[3]);
  const raw = bodyText(log.data);
  if (raw != null) {
    let body = null;
    try { body = JSON.parse(raw); } catch { /* not JSON: the raw text is the ask */ }
    const kind = orderKind(action, body);
    const text = askText(body, raw);
    if (kind) out.kind = kind;
    if (text) out.text = text;
  }
  return out;
}

/** Read Intake orders in an inclusive block range: [{tx, block, i, payer, kind?, text?}], oldest first. */
export async function readOrders(fromBlock, toBlock, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch, window = WINDOW } = {}) {
  const out = [];
  for (let from = fromBlock; from <= toBlock; from += window) {
    const to = Math.min(toBlock, from + window - 1);
    // a node that refuses the window (a range limit) is asked again in halves, down to one block
    const logsOf = async (a, b) => {
      try { return await rpcCall(rpcUrl, 'eth_getLogs', [{ address: INTAKE, fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), topics: [[TOPIC_REQUESTED, TOPIC_PAID]] }], fetchImpl) || []; } catch (e) {
        if (!(e && e.rangeLimit && b > a)) throw e;
        const mid = a + Math.floor((b - a) / 2);
        return [...await logsOf(a, mid), ...await logsOf(mid + 1, b)];
      }
    };
    for (const l of await logsOf(from, to)) { const o = orderFromLog(l); if (o) out.push(o); }
  }
  return out;
}

/** Event identity: a transaction can carry several Intake events, each its own order. */
export const orderKey = (o) => `${lc(o?.tx)}:${Number(o?.i)}`;

/**
 * Every distinct Intake event once (a Requested request or a Paid quote is one order each),
 * newest first. Repeated reads of the same event (same transaction and log index) count once.
 */
export function distinctOrders(list) {
  const byKey = new Map();
  for (const o of list || []) {
    if (!o || !o.tx || !Number.isSafeInteger(Number(o.i))) continue;
    const k = orderKey(o);
    const prev = byKey.get(k);
    if (!prev || (!prev.kind && o.kind) || (prev.time == null && o.time != null)) byKey.set(k, o);
  }
  return [...byKey.values()].sort((a, b) => (b.block - a.block) || ((b.i ?? 0) - (a.i ?? 0)));
}

/**
 * The bundled snapshot (./intake.json): {orders, contracts:Set, payers:Set, toBlock, toTime}.
 * `payers` are the addresses classified when the snapshot was made (wallet or contract);
 * `contracts` are those that are not wallets. Rendered as soon as it loads.
 */
export async function loadOrderSnapshot({ fetch: fetchImpl = globalThis.fetch, url = './intake.json' } = {}) {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`intake.json: HTTP ${res.status}`);
  const snap = await res.json();
  const orders = distinctOrders(Array.isArray(snap.orders) ? snap.orders : []);
  return {
    orders,
    contracts: new Set((snap.contracts || []).map(lc)),
    payers: new Set(orders.map((o) => lc(o.payer))),
    toBlock: Number(snap.toBlock) || INTAKE_BLOCK,
    toTime: Number(snap.toTime) || null,
  };
}

export const MAX_WINDOWS = 60; // windows read per pass before the read pauses (about 83 days of blocks)

/**
 * Read the orders after `cutoff` in consecutive windows, never skipping a block. After each
 * window `onWindow(orders, toBlock)` reports the new orders and the new contiguous cutoff.
 * Resolves {toBlock, done}: done when the head was reached, otherwise the read paused after
 * MAX_WINDOWS. A failed read throws; the cutoff already reported stays valid.
 */
export async function readSince(cutoff, onWindow, { rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch, window = WINDOW, maxWindows = MAX_WINDOWS } = {}) {
  const head = await getBlock('latest', { rpcUrl, fetch: fetchImpl });
  let to = cutoff;
  for (let k = 0; k < maxWindows && to < head.number; k++) {
    const from = to + 1;
    const end = Math.min(head.number, from + window - 1);
    const fresh = await readOrders(from, end, { rpcUrl, fetch: fetchImpl, window });
    // times: the block's own timestamp for the newest blocks, estimated from the head otherwise
    const times = new Map();
    if (head.number - end < 2 * window) {
      for (const b of [...new Set(fresh.map((o) => o.block))].slice(-20)) {
        try { times.set(b, (await getBlock(b, { rpcUrl, fetch: fetchImpl, retries: 1 })).time); } catch { /* estimated */ }
      }
    }
    to = end;
    onWindow(fresh.map((o) => ({ ...o, time: times.get(o.block) ?? (head.time - (head.number - o.block) * 12) })), to);
  }
  return { toBlock: to, head: head.number, done: to >= head.number };
}
