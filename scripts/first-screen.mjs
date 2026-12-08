#!/usr/bin/env node
// Derive the home preview from a completed snapshot, never by rescanning chain.
// node scripts/first-screen.mjs [--events site/events.json] [--apps site/apps.json]
//   [--written site/written.json] [--out site/first-screen.json] [--limit 50]
//   [--cutoff-time <verified cutoff block timestamp, for old snapshots without toTime>]
// Events/history are read only; output is compact JSON with relative asset references
// still supplied by the ordinary apps/media manifests and existing renderers.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  appsAtCutoff, buildFeed, catalogueKey, normalizeSnapshot, num, overlayWritten,
  snapshotTime, visibleEvents,
} from '../site/home.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIRST_SCREEN_LIMIT = 50;
const WEEK = 7 * 24 * 60 * 60;

export function buildFirstScreen({ apps = {}, written = {}, snapshot, limit = FIRST_SCREEN_LIMIT, fullBytes = null, cutoffTime = null } = {}) {
  const snap = normalizeSnapshot(snapshot);
  if (!snap) throw new Error('first-screen: snapshot must have an events array');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new Error('first-screen: limit must be 1–200');
  const catalogue = overlayWritten(apps, written);
  const asOf = num(snap.toTime) ?? num(cutoffTime) ?? snapshotTime(snap, catalogue);
  const atCutoff = appsAtCutoff(catalogue, snap.toBlock, asOf);
  const events = snap.events.filter((e) => e && (snap.toBlock == null || (num(e.block) != null && num(e.block) <= snap.toBlock)));
  const feed = buildFeed(atCutoff, events);
  // Retain the original event records, not their rendered/copy-edited form.
  const keys = new Set(feed.slice(0, limit).filter((e) => e.kind === 'event')
    .map((e) => `${e.block}:${e.tx}:${e.logIndex}:${e.app.toLowerCase()}`));
  const newest = visibleEvents(events).filter((e) => keys.has(`${e.block}:${e.tx}:${e.logIndex}:${e.app.toLowerCase()}`));
  const times = new Map();
  for (const e of visibleEvents(events)) {
    const t = num(e.time); const a = e.app.toLowerCase();
    if (t == null || t < asOf - WEEK || t > asOf + 3600) continue;
    if (!times.has(a)) times.set(a, new Map());
    const app = times.get(a); app.set(t, (app.get(t) || 0) + 1);
  }
  const activity = Object.fromEntries([...times].sort(([a], [b]) => a.localeCompare(b))
    .map(([a, counts]) => [a, [...counts].sort(([a], [b]) => a - b)]));
  return {
    version: 1, fromBlock: snap.fromBlock, toBlock: snap.toBlock, blockHash: snap.blockHash,
    asOf, timeBasis: num(snap.toTime) != null || num(cutoffTime) != null ? 'block' : 'latest-recorded',
    catalogueKey: catalogueKey(catalogue), fullBytes, totalEvents: snap.events.length,
    totalItems: feed.length, limit, activity, events: newest,
  };
}

async function optionalJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}

export async function writeFirstScreen({
  eventsFile = path.join(ROOT, 'site/events.json'), appsFile = path.join(ROOT, 'site/apps.json'),
  writtenFile = path.join(path.dirname(appsFile), 'written.json'),
  outFile = path.join(path.dirname(eventsFile), 'first-screen.json'),
  limit = FIRST_SCREEN_LIMIT, cutoffTime = null,
} = {}) {
  const [source, apps, written] = await Promise.all([readFile(eventsFile), optionalJson(appsFile), optionalJson(writtenFile)]);
  const first = buildFirstScreen({ snapshot: JSON.parse(source), apps, written, limit, cutoffTime, fullBytes: source.byteLength });
  const bytes = JSON.stringify(first) + '\n';
  const tmp = `${outFile}.tmp-${process.pid}`;
  await writeFile(tmp, bytes); await rename(tmp, outFile);
  return { first, bytes: Buffer.byteLength(bytes), fullBytes: source.byteLength };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = {};
  const flags = { '--events': 'eventsFile', '--apps': 'appsFile', '--written': 'writtenFile', '--out': 'outFile', '--limit': 'limit', '--cutoff-time': 'cutoffTime' };
  for (let i = 2; i < process.argv.length; i++) {
    const k = flags[process.argv[i]];
    if (!k || !process.argv[i + 1]) throw new Error(`unknown or incomplete argument: ${process.argv[i]}`);
    const v = process.argv[++i]; options[k] = k === 'limit' || k === 'cutoffTime' ? Number(v) : path.resolve(v);
  }
  const { first, bytes, fullBytes } = await writeFirstScreen(options);
  console.log(JSON.stringify({ bytes, fullBytes, toBlock: first.toBlock, blockHash: first.blockHash, asOf: first.asOf,
    timeBasis: first.timeBasis, rows: Math.min(first.limit, first.totalItems), totalItems: first.totalItems }));
}
