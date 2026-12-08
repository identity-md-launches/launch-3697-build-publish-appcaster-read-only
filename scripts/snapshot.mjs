#!/usr/bin/env node
// Build-time snapshot: scan every app event from the earliest relevant deployment through a
// fixed confirmed block and write site/events.json = {fromBlock, toBlock, blockHash, events}.
//
//   node scripts/snapshot.mjs [--to <block>] [--from <block>] [--rpc <url>]
//                             [--apps site/apps.json] [--abis site/abis.json] [--out site/events.json]
//                             [--first-screen site/first-screen.json] [--written site/written.json]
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
import { writeFirstScreen } from './first-screen.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const EMPTY_SNAPSHOT = Object.freeze({ fromBlock: null, toBlock: null, blockHash: null, events: [] });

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

    log(`snapshot: scanning ${relevant.length} apps, blocks ${from}-${cutoff.number}`);
    const events = await readEvents({
      apps: relevant,
      abis: lowerAbis,
      fromBlock: from,
      toBlock: cutoff.number,
      rpcUrl,
      fetch: fetchImpl,
      retries: 6,
      retryDelayMs: 1000,
      ...readOptions,
    });

    const check = await getBlock(cutoff.number, rpcOpts);
    if (check.hash !== cutoff.hash) {
      return keepOrEmpty('failed', `cutoff hash changed during scan (${cutoff.hash} -> ${check.hash})`);
    }
    const snapshot = { fromBlock: from, toBlock: cutoff.number, blockHash: cutoff.hash, toTime: cutoff.time, events: events.sort(newestFirst) };
    await writeJsonAtomic(outFile, snapshot);
    log(`snapshot: wrote ${events.length} events, blocks ${from}-${cutoff.number}`);
    return { status: 'complete', snapshot, reason: null };
  } catch (e) {
    return keepOrEmpty('failed', `scan failed: ${e.message}`);
  }
}

// Always derive the preview from the file actually retained/written by the scan,
// including a kept prior snapshot and honestly empty snapshots. Full history is
// never truncated to make the companion file. A failed companion write reports
// failure while preserving the completed historical file.
export async function runSnapshot(options = {}) {
  const result = await scanSnapshot(options);
  try {
    const outFile = options.outFile || path.join(ROOT, 'site/events.json');
    const preview = await writeFirstScreen({
      eventsFile: outFile,
      appsFile: options.appsFile || path.join(ROOT, 'site/apps.json'),
      writtenFile: options.writtenFile,
      outFile: options.firstScreenFile || path.join(path.dirname(outFile), 'first-screen.json'),
    });
    (options.log || console.error)(`first-screen: ${preview.bytes} bytes; full ${preview.fullBytes} bytes; cutoff ${result.snapshot.toBlock}`);
    return { ...result, firstScreen: preview.first, firstScreenBytes: preview.bytes, fullBytes: preview.fullBytes };
  } catch (e) {
    const reason = `first-screen write failed: ${e.message}`;
    (options.log || console.error)(reason);
    return { ...result, status: 'failed', reason };
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--(to|from|rpc|apps|abis|out|first-screen|written)$/.exec(argv[i]);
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
    firstScreenFile: args['first-screen'] ? path.resolve(args['first-screen']) : undefined,
    writtenFile: args.written ? path.resolve(args.written) : undefined,
    rpcUrl: args.rpc || DEFAULT_RPC,
    toBlock: args.to ?? null,
    fromBlock: args.from ?? null,
  });
  console.log(JSON.stringify({
    status: result.status,
    fromBlock: result.snapshot.fromBlock,
    toBlock: result.snapshot.toBlock,
    blockHash: result.snapshot.blockHash,
    events: result.snapshot.events.length,
    firstScreenBytes: result.firstScreenBytes ?? null,
    fullBytes: result.fullBytes ?? null,
    reason: result.reason,
  }));
  process.exitCode = result.status === 'complete' || result.status === 'empty' ? 0 : 1;
}
