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

export const INTAKE = '0xa43e6f75ee006411f79ac1c84120606c2330de82';
export const INTAKE_BLOCK = 26164897;
export const TOPIC_REQUESTED = keccak256('Requested(bytes32,address,bytes32,bytes,address,bytes4,address,uint256)');
export const TOPIC_PAID = keccak256('Paid(bytes32,address,address,uint256)');
export const TEXT_MAX = 140; // characters of the ask shown
export const WINDOW = 10000; // blocks per eth_getLogs
export const LIVE_WINDOWS = 12; // the browser reads at most this many windows past the snapshot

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
    const logs = await rpcCall(rpcUrl, 'eth_getLogs', [{ address: INTAKE, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics: [[TOPIC_REQUESTED, TOPIC_PAID]] }], fetchImpl);
    for (const l of logs || []) { const o = orderFromLog(l); if (o) out.push(o); }
  }
  return out;
}

/** One order per transaction (a transaction is one job ordered), newest first. */
export function uniqueOrders(list) {
  const byTx = new Map();
  for (const o of list || []) {
    if (!o || !o.tx) continue;
    const prev = byTx.get(o.tx);
    if (!prev || (!prev.kind && o.kind)) byTx.set(o.tx, o);
  }
  return [...byTx.values()].sort((a, b) => (b.block - a.block) || ((b.i ?? 0) - (a.i ?? 0)));
}

/**
 * The bundled snapshot (./intake.json) plus orders since it, read live from the chain.
 * Resolves {orders, contracts:Set, toBlock, live:boolean}. A failed live read keeps the snapshot.
 */
export async function loadOrders({ fetch: fetchImpl = globalThis.fetch, rpcUrl = DEFAULT_RPC, url = './intake.json' } = {}) {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`intake.json: HTTP ${res.status}`);
  const snap = await res.json();
  const orders = Array.isArray(snap.orders) ? snap.orders.slice() : [];
  const contracts = new Set((snap.contracts || []).map(lc));
  let toBlock = Number(snap.toBlock) || INTAKE_BLOCK; let live = false;
  try {
    const head = await getBlock('latest', { rpcUrl, fetch: fetchImpl });
    const from = Math.max(toBlock + 1, head.number - LIVE_WINDOWS * WINDOW + 1);
    if (from <= head.number) {
      const fresh = await readOrders(from, head.number, { rpcUrl, fetch: fetchImpl });
      const times = new Map();
      for (const b of [...new Set(fresh.map((o) => o.block))].slice(-40)) {
        try { times.set(b, (await getBlock(b, { rpcUrl, fetch: fetchImpl, retries: 1 })).time); } catch { /* time unknown */ }
      }
      for (const o of fresh) orders.push({ ...o, time: times.get(o.block) ?? (head.time - (head.number - o.block) * 12) });
    }
    toBlock = head.number; live = true;
  } catch { /* keep the snapshot */ }
  return { orders: uniqueOrders(orders), contracts, toBlock, live };
}
