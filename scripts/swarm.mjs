// Build-time: which feed transactions the swarm delivered. The Intake contract emits
// Completed(bytes32 indexed requestId, uint8 status, bytes32 resultHash, string uri, bool delivered)
// in the transaction that delivers a job's result to the app that ordered it. Every Completed log
// whose transaction also holds an app event in site/events.json is kept as
//   completed: { "<tx>": "<requestId>" }, and the Requested transaction of that id as
//   requests:  { "<requestId>": "<tx>" } (the job on the explorer).
// site/deliveries.json: { "<tx>": "<swarm job id>" }, the job each of those deliveries answers, read from the
// result the Completed log names (result.json "jobId", or an oracle attestation's panelJobId). A result no
// gateway answers is left out, reported, and asked again by the next build: it never stops the build.
// Read-only eth_getLogs in 10,000-block windows. RPC from $RPC_URL, default https://rpc.mevblocker.io.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { keccak256 } from '../site/codec/keccak.mjs';
import { completedUri, readJobOf } from '../site/deliveries.mjs';

const root = resolve(import.meta.dirname, '..');
const RPC = process.env.RPC_URL || 'https://rpc.mevblocker.io';
const INTAKE = '0xa43e6f75ee006411f79ac1c84120606c2330de82';
const FROM = 26164897;
const T_COMPLETED = keccak256('Completed(bytes32,uint8,bytes32,string,bool)');
const T_REQUESTED = keccak256('Requested(bytes32,address,bytes32,bytes,address,bytes4,address,uint256)');
let id = 0;
async function rpc(method, params) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } catch (e) { if (i === 3) throw e; await new Promise((s) => setTimeout(s, 1000 * (i + 1))); }
  }
}
const snap = JSON.parse(await readFile(resolve(root, 'site/events.json'), 'utf8'));
const toBlock = Number(snap.toBlock);
const txs = new Set(snap.events.map((e) => String(e.tx).toLowerCase()));
const completed = {}; const requested = {}; const uris = {};
for (let b = FROM; b <= toBlock; b += 10000) {
  const logs = await rpc('eth_getLogs', [{ address: INTAKE, fromBlock: '0x' + b.toString(16), toBlock: '0x' + Math.min(toBlock, b + 9999).toString(16), topics: [[T_COMPLETED, T_REQUESTED]] }]);
  for (const l of logs) {
    const tx = l.transactionHash.toLowerCase(); const rid = l.topics[1].toLowerCase();
    if (l.topics[0] === T_COMPLETED && txs.has(tx)) { completed[tx] = rid; uris[tx] = completedUri(l.data); }
    if (l.topics[0] === T_REQUESTED) requested[rid] = tx;
  }
}
const requests = {};
for (const rid of Object.values(completed)) if (requested[rid]) requests[rid] = requested[rid];
await writeFile(resolve(root, 'site/swarm.json'), JSON.stringify({ contract: INTAKE, fromBlock: FROM, toBlock, completed, requests }) + '\n');
console.log('completed in feed txs', Object.keys(completed).length, 'with request tx', Object.keys(requests).length);
const OUT = resolve(root, 'site/deliveries.json');
const had = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{}'));
const jobs = Object.fromEntries(Object.entries(had).filter(([tx]) => completed[tx]));
const todo = Object.keys(completed).filter((tx) => !jobs[tx]); let at = 0; let failed = 0;
const save = () => writeFile(OUT, `${JSON.stringify(Object.fromEntries(Object.entries(jobs).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);
const until = Date.now() + 240000; // a slow gateway never holds a build: the rest is read by the next one
await Promise.all(Array.from({ length: 6 }, async () => {
  while (at < todo.length && Date.now() < until) { const tx = todo[at++]; const id = await readJobOf(uris[tx]); if (id) jobs[tx] = id; else { failed++; console.error(`delivery ${tx}: no job read from ${uris[tx] || 'an empty address'}`); } }
}));
await save();
console.log('deliveries with their swarm job', Object.keys(jobs).length, 'not read', failed + todo.length - Math.min(at, todo.length));
