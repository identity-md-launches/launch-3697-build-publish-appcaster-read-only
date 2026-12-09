#!/usr/bin/env node
// Add one app's event ABI to site/abis.json and backfill its logs into the existing snapshot
// (site/events.json), from the app's launch block to the snapshot's own cutoff block. The
// cutoff, its hash and every other event stay as they are. Read-only eth_getLogs/eth_getBlock.
//   node scripts/backfill.mjs --app 0x... [--abi path/to/abi.json] [--rpc URL]
import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvents, newestFirst, DEFAULT_RPC } from '../site/chain.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (f) => JSON.parse(await readFile(f, 'utf8'));
async function writeJsonAtomic(file, value, indent) {
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, (indent == null ? JSON.stringify(value) : JSON.stringify(value, null, indent)) + '\n');
  await rename(tmp, file);
}

export async function backfill({ app, abiFile = null, rpcUrl = DEFAULT_RPC, fetch: fetchImpl = globalThis.fetch, log = console.error } = {}) {
  const a = String(app || '').toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error('--app must be a contract address');
  const apps = await readJson(path.join(ROOT, 'site/apps.json'));
  const entry = Object.entries(apps).find(([k]) => k.toLowerCase() === a)?.[1];
  if (!entry || !Number.isSafeInteger(entry.launchBlock)) throw new Error(`${a} is not a catalogued app with a launch block`);
  const abisFile = path.join(ROOT, 'site/abis.json');
  const abis = await readJson(abisFile);
  if (abiFile) {
    const raw = await readJson(abiFile);
    const abi = Array.isArray(raw) ? raw : raw?.abi;
    if (!Array.isArray(abi) || !abi.some((i) => i?.type === 'event')) throw new Error(`${abiFile} has no event ABI`);
    abis[a] = abi;
    await writeJsonAtomic(abisFile, abis);
    log(`backfill: ABI for ${a} added (${abi.filter((i) => i.type === 'event').length} events)`);
  }
  if (!Array.isArray(abis[a])) throw new Error(`no ABI for ${a} in site/abis.json`);
  const outFile = path.join(ROOT, 'site/events.json');
  const snap = await readJson(outFile);
  const from = Math.max(entry.launchBlock, snap.fromBlock);
  log(`backfill: scanning ${a} blocks ${from}-${snap.toBlock}`);
  const found = await readEvents({ apps: [a], abis: { [a]: abis[a] }, fromBlock: from, toBlock: snap.toBlock, rpcUrl, fetch: fetchImpl, retries: 6, retryDelayMs: 1000 });
  const kept = snap.events.filter((e) => String(e.app).toLowerCase() !== a);
  snap.events = [...kept, ...found].sort(newestFirst);
  await writeJsonAtomic(outFile, snap, 1);
  log(`backfill: ${found.length} events for ${a}; snapshot now ${snap.events.length} events`);
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) {
    const m = /^--(app|abi|rpc)$/.exec(argv[i]);
    if (!m || i + 1 >= argv.length) { console.error(`unknown or incomplete argument: ${argv[i]}`); process.exit(2); }
    args[m[1]] = argv[i + 1];
  }
  backfill({ app: args.app, abiFile: args.abi ? path.resolve(args.abi) : null, rpcUrl: args.rpc || DEFAULT_RPC })
    .catch((e) => { console.error(`backfill failed: ${e.message}`); process.exit(1); });
}
