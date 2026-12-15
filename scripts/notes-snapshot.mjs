// The notes known at build time: every Note log of the Sidenotes contract from its deploy block up to the build's
// block, with the time of each block that holds one. Written to site/notes.json and copied to dist/data/notes.json,
// so the feed draws them with its first rows; the browser then reads only notes newer than these.
// node scripts/notes-snapshot.mjs <toBlock>     (fresh.mjs runs it with every build)
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SIDENOTES = '0x6225e2eacdf209fa4c28c14e645135176b805898';
export const DEPLOY_BLOCK = 26631398;
export const TOPIC = '0x94d608d7839641065dab138f6f1de153b120f8e2ab086f1b58f7a91c50e0197c';
const RPC = process.env.RPC_URL || 'https://rpc.mevblocker.io';
const SEL_LAST_GLOBAL = '0x4313c30f'; // lastGlobal()
const word = (d, i) => parseInt(String(d).replace(/^0x/, '').substr(i * 64, 64), 16);
const hex = (n) => `0x${n.toString(16)}`;

async function rpc(method, params) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || 'rpc error');
      return j.result;
    } catch (e) { if (i >= 3) throw e; await new Promise((ok) => setTimeout(ok, 1000 * (i + 1))); }
  }
}

/** Reads the Note logs up to toBlock; returns { toBlock, logs, times }. */
export async function notesSnapshot(toBlock, ask = rpc) {
  // the contract's own index, as the browser reads it: lastGlobal() names the newest note's block and every Note
  // names the block of the one before it, so each read asks for one block (nodes that refuse log ranges still answer)
  const logs = [];
  let b = word(await ask('eth_call', [{ to: SIDENOTES, data: SEL_LAST_GLOBAL }, hex(toBlock)]), 0);
  for (let steps = 0; b >= DEPLOY_BLOCK && steps < 5000; steps++) {
    const got = (await ask('eth_getLogs', [{ address: SIDENOTES, fromBlock: hex(b), toBlock: hex(b), topics: [TOPIC] }])) || [];
    got.sort((x, y) => parseInt(x.logIndex, 16) - parseInt(y.logIndex, 16));
    for (const l of got) logs.push({ blockNumber: l.blockNumber, logIndex: l.logIndex, transactionHash: l.transactionHash, topics: l.topics, data: l.data });
    const prev = got.length ? word(got[0].data, 4) : 0;
    if (!(prev < b)) break;
    b = prev;
  }
  logs.sort((a, b) => parseInt(b.blockNumber, 16) - parseInt(a.blockNumber, 16) || parseInt(b.logIndex, 16) - parseInt(a.logIndex, 16));
  const times = {};
  for (const b of [...new Set(logs.map((l) => parseInt(l.blockNumber, 16)))]) {
    const blk = await ask('eth_getBlockByNumber', [hex(b), false]);
    if (blk?.timestamp) times[b] = parseInt(blk.timestamp, 16);
  }
  return { toBlock, logs, times };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const toBlock = Number(process.argv[2]);
  if (!Number.isSafeInteger(toBlock) || toBlock < DEPLOY_BLOCK) { console.error('notes-snapshot: give the build block'); process.exit(1); }
  try {
    const d = await notesSnapshot(toBlock);
    await writeFile(path.join(ROOT, 'site/notes.json'), `${JSON.stringify(d)}\n`);
    console.log(`notes: ${d.logs.length} Note logs up to block ${toBlock}`);
  } catch (e) { console.error(`notes-snapshot: ${e.message}`); process.exit(1); }
}
