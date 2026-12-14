#!/usr/bin/env node
// Build-time snapshot: every app event from the earliest relevant deployment through the chain's newest
// finalized block, written to site/events.json = {fromBlock, toBlock, blockHash, toTime, scanned, events}.
// A completed snapshot is extended: only the blocks after its cutoff are read, and an app it did not scan yet
// (a new launch, a newly verified ABI) is read from its own launch block. --full reads everything again.
// The build (vite.config.ts) runs this before every split, so an export is never older than its build.
//
//   node scripts/snapshot.mjs [--full] [--to <block>] [--from <block>] [--rpc <url>]
//                             [--apps site/apps.json] [--abis site/abis.json] [--out site/events.json]
//
// Without --to the cutoff is the chain's "finalized" block. The file is written only after a
// complete scan whose cutoff hash is unchanged afterwards. With no inputs, or a failed scan, a
// previous completed snapshot is kept; if there is none, an empty snapshot with null coverage is
// written. Exit code: 0 when the snapshot is complete (or honestly empty for lack of inputs), 1 on
// a failed scan.

import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readEvents, getBlock, rpcCall, DEFAULT_RPC, newestFirst } from '../site/chain.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const EMPTY_SNAPSHOT = Object.freeze({ fromBlock: null, toBlock: null, blockHash: null, events: [] });

/** Every node call gives up after 45 seconds, so a request that never answers is retried instead of hanging the build. */
const bounded = (f) => (url, init = {}) => f(url, { ...init, signal: AbortSignal.timeout(45000) });

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error(`${file}: ${e.message}`);
  }
}

function isCompleteSnapshot(s) {
  return !!s && Number.isSafeInteger(s.fromBlock) && Number.isSafeInteger(s.toBlock)
    && typeof s.blockHash === 'string' && Array.isArray(s.events);
}

async function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(value, null, 1) + '\n');
  await rename(tmp, file);
}

/** First block at which `address` has code, by binary search on eth_getCode (needs archive state). */
export async function findDeploymentBlock(address, toBlock, { rpcUrl, fetch: fetchImpl }) {
  const hasCode = async (b) => {
    const code = await rpcCall(rpcUrl, 'eth_getCode', [address, '0x' + b.toString(16)], fetchImpl);
    return typeof code === 'string' && code !== '0x' && code !== '0x0';
  };
  if (!(await hasCode(toBlock))) return null;
  let lo = 0;
  let hi = toBlock;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (await hasCode(mid)) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/**
 * Run a snapshot. Returns {status, snapshot, reason} where status is
 * 'complete' | 'empty' (no inputs) | 'kept' (failed, prior snapshot kept) | 'failed' (empty written).
 */
async function scanSnapshot({
  appsFile = path.join(ROOT, 'site/apps.json'),
  abisFile = path.join(ROOT, 'site/abis.json'),
  outFile = path.join(ROOT, 'site/events.json'),
  rpcUrl = DEFAULT_RPC,
  fetch: fetchImpl = globalThis.fetch,
  toBlock = null,
  fromBlock = null,
  full = false,
  log = console.error,
  readOptions = {},
} = {}) {
  const prior = await readJson(outFile).catch(() => null);
  const keepOrEmpty = async (status, reason) => {
    log(`snapshot: ${reason}`);
    if (isCompleteSnapshot(prior)) {
      log(`snapshot: keeping prior snapshot ${prior.fromBlock}-${prior.toBlock} (${prior.events.length} events)`);
      return { status: status === 'empty' ? 'empty' : 'kept', snapshot: prior, reason };
    }
    await writeJsonAtomic(outFile, EMPTY_SNAPSHOT);
    return { status: status === 'empty' ? 'empty' : 'failed', snapshot: { ...EMPTY_SNAPSHOT }, reason };
  };

  let apps;
  let abis;
  try {
    apps = (await readJson(appsFile)) || {};
    abis = (await readJson(abisFile)) || {};
  } catch (e) {
    return keepOrEmpty('failed', `cannot read inputs: ${e.message}`);
  }
  const lowerAbis = {};
  for (const [k, v] of Object.entries(abis)) lowerAbis[k.toLowerCase()] = v;
  const relevant = Object.keys(apps).map((a) => a.toLowerCase())
    .filter((a) => Array.isArray(lowerAbis[a]) && lowerAbis[a].some((i) => i && i.type === 'event'));
  if (!relevant.length) return keepOrEmpty('empty', 'no apps with verified event ABIs; nothing to scan');

  const rpcOpts = { rpcUrl, fetch: fetchImpl, retries: readOptions.retries ?? 6, retryDelayMs: readOptions.retryDelayMs ?? 1000 };
  try {
    const cutoff = await getBlock(toBlock == null ? 'finalized' : Number(toBlock), rpcOpts);
    log(`snapshot: cutoff block ${cutoff.number} ${cutoff.hash}`);

    let from = fromBlock == null ? null : Number(fromBlock);
    if (from == null) {
      const appByLower = {};
      for (const [k, v] of Object.entries(apps)) appByLower[k.toLowerCase()] = v;
      const starts = [];
      for (const a of relevant) {
        let b = appByLower[a] && Number.isSafeInteger(appByLower[a].launchBlock) ? appByLower[a].launchBlock : null;
        if (b == null) {
          b = await findDeploymentBlock(a, cutoff.number, rpcOpts);
          log(`snapshot: ${a} has no launchBlock; deployment found at ${b}`);
        }
        if (b != null) starts.push(b);
      }
      if (!starts.length) return keepOrEmpty('empty', 'no relevant app is deployed at the cutoff');
      from = Math.min(...starts);
    }
    if (from > cutoff.number) return keepOrEmpty('empty', `earliest deployment ${from} is after cutoff ${cutoff.number}`);

    const read = (list, a, b) => {
      log(`snapshot: scanning ${list.length} apps, blocks ${a}-${b}`);
      return readEvents({ apps: list, abis: lowerAbis, fromBlock: a, toBlock: b, rpcUrl, fetch: fetchImpl, retries: 6, retryDelayMs: 1000, ...readOptions });
    };
    // extend the prior snapshot when it is this chain's (its cutoff hash is still the same) and says what it scanned
    const extend = !full && fromBlock == null && isCompleteSnapshot(prior) && Array.isArray(prior.scanned) && prior.fromBlock <= from
      && prior.toBlock <= cutoff.number && (await getBlock(prior.toBlock, rpcOpts)).hash === prior.blockHash;
    let events;
    if (extend) {
      from = prior.fromBlock;
      const had = new Set(prior.scanned); const now = new Set(relevant);
      const fresh = relevant.filter((a) => !had.has(a));
      const parts = [prior.events.filter((e) => now.has(String(e.app).toLowerCase()))];
      if (fresh.length) {
        const starts = fresh.map((a) => (Object.entries(apps).find(([k]) => k.toLowerCase() === a)?.[1]?.launchBlock) ?? from);
        const a = Math.max(from, Math.min(...starts));
        if (a <= prior.toBlock) parts.push(await read(fresh, a, prior.toBlock));
      }
      if (prior.toBlock < cutoff.number) parts.push(await read(relevant, prior.toBlock + 1, cutoff.number));
      const seen = new Map();
      for (const e of parts.flat()) seen.set(`${e.tx}:${e.logIndex}`, e);
      events = [...seen.values()];
      log(`snapshot: ${events.length - prior.events.length} new events since block ${prior.toBlock}`);
    } else events = await read(relevant, from, cutoff.number);

    const check = await getBlock(cutoff.number, rpcOpts);
    if (check.hash !== cutoff.hash) {
      return keepOrEmpty('failed', `cutoff hash changed during scan (${cutoff.hash} -> ${check.hash})`);
    }
    const snapshot = { fromBlock: from, toBlock: cutoff.number, blockHash: cutoff.hash, toTime: cutoff.time, scanned: relevant, events: events.sort(newestFirst) };
    await writeJsonAtomic(outFile, snapshot);
    log(`snapshot: wrote ${events.length} events, blocks ${from}-${cutoff.number}`);
    return { status: 'complete', snapshot, reason: null };
  } catch (e) {
    return keepOrEmpty('failed', `scan failed: ${e.message}`);
  }
}

export const runSnapshot = scanSnapshot;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--full') { out.full = true; continue; }
    const m = /^--(to|from|rpc|apps|abis|out)$/.exec(argv[i]);
    if (!m || i + 1 >= argv.length) throw new Error(`unknown or incomplete argument: ${argv[i]}`);
    out[m[1]] = argv[++i];
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  const result = await runSnapshot({
    appsFile: args.apps ? path.resolve(args.apps) : undefined,
    abisFile: args.abis ? path.resolve(args.abis) : undefined,
    outFile: args.out ? path.resolve(args.out) : undefined,
    rpcUrl: args.rpc || process.env.RPC_URL || DEFAULT_RPC,
    fetch: bounded(globalThis.fetch),
    full: Boolean(args.full),
    toBlock: args.to ?? null,
    fromBlock: args.from ?? null,
  });
  console.log(JSON.stringify({
    status: result.status,
    fromBlock: result.snapshot.fromBlock,
    toBlock: result.snapshot.toBlock,
    blockHash: result.snapshot.blockHash,
    events: result.snapshot.events.length,
    reason: result.reason,
  }));
  process.exitCode = result.status === 'complete' || result.status === 'empty' ? 0 : 1;
}
