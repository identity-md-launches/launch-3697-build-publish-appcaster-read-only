// Build-time: who really acted, and their names.
// 1. Every address the snapshot names as an event's actor (ev.person, or the leading field of the
//    event's written sentence, e.g. {deliverer} in "{deliverer} delivered issue…") that is not an app contract is
//    asked for code (eth_getCode). An actor with code is a helper contract (multicall3, a router…),
//    not a person.
// 2. For every transaction whose actor has code, the transaction's sender (eth_getTransactionByHash
//    .from) is stored: that wallet is shown and counted instead.
// 3. ENS names (Universal Resolver, both ways, site/ens.mjs) of the wallets the site ranks highest
//    are stored, so lists show names at once; the browser refreshes them live after.
// Writes site/senders.json and site/names.json. RPC_URL (default https://rpc.mevblocker.io).
// An address or transaction an earlier run settled (events up to its toBlock) is not asked again (--full: all).
// --senders-only: write site/senders.json and leave site/names.json as it is.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { resolveNames } from '../site/ens.mjs';

const root = resolve(import.meta.dirname, '..');
const RPC = process.env.RPC_URL || 'https://rpc.mevblocker.io';
const snap = JSON.parse(await readFile(resolve(root, 'site/events.json'), 'utf8'));
const apps = JSON.parse(await readFile(resolve(root, 'site/apps.json'), 'utf8'));
const ZERO = '0x' + '0'.repeat(40);
const lc = (s) => String(s ?? '').toLowerCase();
let calls = 0;

async function batch(reqs) {
  calls += reqs.length;
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(reqs.map((q, i) => ({ jsonrpc: '2.0', id: i, ...q }))), signal: AbortSignal.timeout(60000) });
      const j = await r.json();
      if (Array.isArray(j)) { const out = []; for (const x of j) out[x.id] = x.result; return out; }
    } catch { /* retry */ }
    await new Promise((s) => setTimeout(s, 1500 * (t + 1)));
  }
  throw new Error('rpc batch failed');
}

let written = {};
try { written = JSON.parse(await readFile(resolve(root, 'site/written.json'), 'utf8')); } catch { /* none */ }
// the sentence's own actor: the leading {field} of the event's written template
const actorsOf = (e) => {
  const tpl = written?.[lc(e.app)]?.templates?.[e.event];
  const m = typeof tpl === 'string' ? /^\{([A-Za-z0-9_]+)\}/.exec(tpl) : null;
  const v = m && m[1] !== 'person' && m[1] !== 'app' ? lc(e.args?.[m[1]]) : '';
  return [lc(e.person), v].filter((a) => /^0x[0-9a-f]{40}$/.test(a));
};
const actors = new Set();
for (const e of snap.events) for (const p of actorsOf(e)) if (p !== ZERO && !apps[p]) actors.add(p);
let prevRun = null;
try { prevRun = JSON.parse(await readFile(resolve(root, 'site/senders.json'), 'utf8')); } catch { /* first run */ }
const keep = !process.argv.includes('--full') && Number.isSafeInteger(prevRun?.toBlock) && prevRun.toBlock <= snap.toBlock;
const list = [...actors];
const code = new Set(); const answered = new Set();
if (keep) {
  for (const e of snap.events) if (e.block <= prevRun.toBlock) for (const p of actorsOf(e)) answered.add(p);
  for (const a of prevRun.contracts || []) if (actors.has(lc(a))) code.add(lc(a));
}
for (const size of [100, 25, 5]) {
  const todo = list.filter((a) => !answered.has(a));
  for (let i = 0; i < todo.length; i += size) {
    const part = todo.slice(i, i + size);
    const res = await batch(part.map((a) => ({ method: 'eth_getCode', params: [a, 'latest'] })));
    part.forEach((a, k) => {
      const c = res[k];
      if (typeof c !== 'string') return; // not answered: asked again
      answered.add(a);
      if (c !== '0x' && !/^0xef0100/i.test(c)) code.add(a); // EIP-7702 wallets stay wallets
    });
  }
}
// addresses the RPC did not answer keep an earlier run's verdict for the same snapshot
if (prevRun?.toBlock === snap.toBlock) for (const a of prevRun.contracts || []) if (!answered.has(lc(a)) && actors.has(lc(a))) code.add(lc(a));
console.log('code answered', answered.size, 'of', list.length);
console.log('actors', list.length, 'with code', code.size);
const txs = [...new Set(snap.events.filter((e) => actorsOf(e).some((a) => code.has(a))).map((e) => lc(e.tx)))];
const senders = {};
if (keep) for (const t of txs) if (/^0x[0-9a-f]{40}$/.test(lc(prevRun.senders?.[t]))) senders[t] = lc(prevRun.senders[t]);
// a batch can answer some calls with an error: the missing ones are asked again, in smaller batches
for (const size of [100, 25, 5]) {
  const todo = txs.filter((t) => !senders[t]);
  for (let i = 0; i < todo.length; i += size) {
    const part = todo.slice(i, i + size);
    const res = await batch(part.map((t) => ({ method: 'eth_getTransactionByHash', params: [t] })));
    part.forEach((t, k) => { const f = lc(res[k]?.from); if (/^0x[0-9a-f]{40}$/.test(f)) senders[t] = f; });
  }
}
// calls the RPC did not answer this run keep the sender an earlier run read for the same snapshot
if (prevRun?.toBlock === snap.toBlock) for (const t of txs) if (!senders[t] && /^0x[0-9a-f]{40}$/.test(lc(prevRun.senders?.[t]))) senders[t] = lc(prevRun.senders[t]);
console.log('transactions with a contract actor', txs.length, 'senders', Object.keys(senders).length);
await writeFile(resolve(root, 'site/senders.json'), JSON.stringify({ toBlock: snap.toBlock, rpc: 'https://rpc.mevblocker.io',
  contracts: [...code].sort(), senders }) + '\n');

if (process.argv.includes('--senders-only')) process.exit(0);
// names: wallets by events (actors replaced by senders), the most active first
const count = new Map();
for (const e of snap.events) {
  let p = lc(e.person);
  if (code.has(p)) p = senders[lc(e.tx)] || null;
  if (!p || apps[p] || p === ZERO) continue;
  count.set(p, (count.get(p) || 0) + 1);
}
try { const intake = JSON.parse(await readFile(resolve(root, 'site/intake.json'), 'utf8')); for (const o of intake.orders || []) count.set(lc(o.payer), (count.get(lc(o.payer)) || 0) + 5); } catch { /* none */ }
try { const m = JSON.parse(await readFile(resolve(root, 'site/makers.json'), 'utf8')); for (const v of Object.values(m.launches || {})) count.set(v.maker, (count.get(v.maker) || 0) + 1000); } catch { /* none */ }
const MAX = Number(process.env.MAX_NAMES || 900);
const want = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX).map(([a]) => a);
const names = {};
for (let i = 0; i < want.length; i += 40) {
  try { Object.assign(names, Object.fromEntries(Object.entries(await resolveNames(want.slice(i, i + 40), { rpcUrl: RPC })).filter(([, n]) => typeof n === 'string'))); } catch { /* skip batch */ }
}
console.log('names asked', want.length, 'found', Object.keys(names).length, 'rpc batch calls', calls);
await writeFile(resolve(root, 'site/names.json'), JSON.stringify({ readAt: new Date().toISOString(), names }) + '\n');
