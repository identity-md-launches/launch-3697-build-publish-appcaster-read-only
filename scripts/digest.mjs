#!/usr/bin/env node
// Build-time digest of the snapshot, so the first screen does not wait for the full events.json:
//   site/digest.json = {toBlock, blockHash, cutoffTime, count, recent, apps, people, names}
// recent: newest visible events (full form); apps: visible event counts (total / 7 days before the
// cutoff); people: wallets ranked by visible event count with per-app counts; names: reverse ENS
// names that resolve forward to the same wallet (checked by the ENS ReverseRecords contract).
//
//   node scripts/digest.mjs [--rpc URL] [--no-ens]
import { readFile, writeFile } from 'node:fs/promises';
import { expandSnapshot } from '../site/lib/snapfile.mjs';
import { visibleEvents } from '../site/home.mjs';
import { getBlock, rpcCall, DEFAULT_RPC, eventTopic } from '../site/chain.mjs';

const root = new URL('..', import.meta.url);
const WEEK = 7 * 24 * 3600;
const RECENT = 240;
const TOP_PEOPLE = 300;
// ENS ReverseRecords: getNames(address[]) returns a name only when its forward record points back.
const REVERSE_RECORDS = '0x3671ae578e63fdf66ad4f3e12cc0c0d71ac7510c';
const ENS_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/;

const args = process.argv.slice(2);
const rpcUrl = args.includes('--rpc') ? args[args.indexOf('--rpc') + 1] : DEFAULT_RPC;
const useEns = !args.includes('--no-ens');

const apps = JSON.parse(await readFile(new URL('site/apps.json', root), 'utf8'));
const snap = expandSnapshot(JSON.parse(await readFile(new URL('site/events.json', root), 'utf8')));
let prior = {};
try { prior = JSON.parse(await readFile(new URL('site/digest.json', root), 'utf8')); } catch { /* first run */ }

const vis = visibleEvents(snap.events);
let cutoffTime = vis.reduce((m, e) => Math.max(m, e.time || 0), 0) || null;
if (snap.toBlock != null) {
  try { cutoffTime = (await getBlock(snap.toBlock, { rpcUrl })).time; } catch (e) { console.error(`digest: cutoff time from events (${e.message})`); }
}

const appStats = {};
const weekTimes = {}; // app -> timestamps of visible events in the 7 days before the cutoff (the page ages them out)
const people = new Map();
for (const e of vis) {
  const s = (appStats[e.app] ||= { total: 0, week: 0, last: 0 });
  s.total++;
  if (cutoffTime && e.time >= cutoffTime - WEEK) { s.week++; (weekTimes[e.app] ||= []).push(e.time); }
  if (e.time > s.last) s.last = e.time;
  if (!e.person || apps[e.person]) continue; // a contract is not a person
  const p = people.get(e.person) || { n: 0, apps: {} };
  p.n++;
  p.apps[e.app] = (p.apps[e.app] || 0) + 1;
  people.set(e.person, p);
}
const ranked = [...people.entries()].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1));

// ---- reverse ENS, forward-verified
const encodeGetNames = (addrs) => {
  const sel = eventTopic({ type: 'event', name: 'getNames', inputs: [{ type: 'address[]' }] }).slice(0, 10);
  const word = (n) => n.toString(16).padStart(64, '0');
  return sel + word(32) + word(addrs.length) + addrs.map((a) => a.slice(2).padStart(64, '0')).join('');
};
const decodeStrings = (hex) => {
  const b = Buffer.from(hex.slice(2), 'hex');
  const at = (o) => Number(BigInt('0x' + b.subarray(o, o + 32).toString('hex')));
  const base = at(0);
  const n = at(base);
  const out = [];
  for (let i = 0; i < n; i++) {
    const off = base + 32 + at(base + 32 + i * 32);
    const len = at(off);
    out.push(b.subarray(off + 32, off + 32 + len).toString('utf8'));
  }
  return out;
};
const names = { ...(prior.names || {}) };
if (useEns) {
  const all = [...people.keys()];
  let found = 0, failed = 0;
  for (let i = 0; i < all.length; i += 150) {
    const chunk = all.slice(i, i + 150);
    try {
      const res = await rpcCall(rpcUrl, 'eth_call', [{ to: REVERSE_RECORDS, data: encodeGetNames(chunk) }, 'latest']);
      decodeStrings(res).forEach((n, j) => {
        const name = n.toLowerCase();
        if (n && n === name && ENS_NAME.test(name)) { names[chunk[j]] = name; found++; } else delete names[chunk[j]];
      });
    } catch (e) { failed++; console.error(`digest: ENS batch ${i} failed: ${e.message}`); }
  }
  console.error(`digest: ${found} forward-verified ENS names for ${all.length} wallets (${failed} failed batches)`);
}

const digest = {
  toBlock: snap.toBlock,
  blockHash: snap.blockHash,
  cutoffTime,
  count: snap.events.length,
  visible: vis.length,
  recent: vis.slice(0, RECENT),
  apps: appStats,
  weekTimes,
  peopleTotal: people.size,
  people: ranked.slice(0, TOP_PEOPLE).map(([a, p]) => [a, p.n, p.apps]),
  names,
};
await writeFile(new URL('site/digest.json', root), JSON.stringify(digest) + '\n');

// Event-only ABIs for the apps the browser reads newer blocks for (abis.json itself is 2.7 MB).
const abis = JSON.parse(await readFile(new URL('site/abis.json', root), 'utf8'));
const slim = {};
for (const [a, abi] of Object.entries(abis)) {
  if (!apps[a.toLowerCase()] || !Array.isArray(abi)) continue;
  const evs = abi.filter((i) => i && i.type === 'event');
  if (evs.length) slim[a.toLowerCase()] = evs;
}
await writeFile(new URL('site/abi-events.json', root), JSON.stringify(slim) + '\n');
console.log(JSON.stringify({ visible: vis.length, people: people.size, names: Object.keys(names).length, cutoffTime, recent: digest.recent.length }));
