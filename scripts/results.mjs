#!/usr/bin/env node
// The picture a swarm job made, for the feed row of the transaction that delivered it.
//
// For every snapshot event in a transaction where the Intake completed a job (site/swarm.json)
// and whose arguments carry the job's result (args.uri, an ipfs://…/result.json), read that
// result, take its first image file (mediaType image/*, e.g. artifacts/poster.png) and keep a
// small copy in site/media/results/. site/results.json maps the transaction to it:
//   { "<tx>": { "src": "media/results/<sha256>.webp", "name": "poster", "app": "0x…" } }
// A result with no image file gets no entry: nothing is invented and nothing is shown.
//
// usage: node scripts/results.mjs [--refresh]
import { readFile, writeFile, mkdir, readdir, unlink, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boundedGet } from './media/fetch.mjs';
import { makeSmall, makeSmallWith } from './media/image.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const OUT_DIR = join(SITE, 'media', 'results');
const OUT_JSON = join(SITE, 'results.json');
const GATEWAYS = ['https://imd-ipfs.xyz/ipfs/', 'https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/'];
const CID_PATH_RE = /^ipfs:\/\/(?:ipfs\/)?((?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,}))\/(.+)$/;
const SAFE_PATH_RE = /^[A-Za-z0-9._\-/]+$/;
const FILE_RE = /^[0-9a-f]{64}\.(png|jpg|gif|webp)$/;

const lc = (s) => String(s ?? '').toLowerCase();

async function sharpOrNull() {
  try { const m = await import('sharp'); return m.default ?? m; } catch { return null; }
}

async function getFirst(paths, opts) {
  let last;
  for (const g of GATEWAYS) {
    try { return await boundedGet(g + paths, opts); } catch (e) { last = e; }
  }
  throw last ?? new Error('no gateway');
}

/** The image files a result lists, in its own order. Pure, for tests. */
export function resultImages(result) {
  const files = Array.isArray(result?.files) ? result.files : [];
  return files.filter((f) => f && typeof f.path === 'string' && SAFE_PATH_RE.test(f.path) && !f.path.includes('..') &&
    /^image\/(png|jpeg|webp|gif)$/i.test(String(f.mediaType || '')));
}

/** Snapshot deliveries: one per transaction, {tx, app, cid, path}. Pure, for tests. */
export function deliveries(events, completed) {
  const out = new Map();
  for (const e of events || []) {
    const tx = lc(e?.tx);
    if (!completed?.[tx] || out.has(tx)) continue;
    const m = typeof e?.args?.uri === 'string' ? e.args.uri.trim().match(CID_PATH_RE) : null;
    if (!m || !SAFE_PATH_RE.test(m[2])) continue;
    out.set(tx, { tx, app: lc(e.app), cid: m[1], path: m[2] });
  }
  return [...out.values()];
}

async function main() {
  const refresh = process.argv.includes('--refresh');
  const events = JSON.parse(await readFile(join(SITE, 'events.json'), 'utf8')).events || [];
  const swarm = JSON.parse(await readFile(join(SITE, 'swarm.json'), 'utf8'));
  let previous = {};
  if (!refresh) { try { previous = JSON.parse(await readFile(OUT_JSON, 'utf8')); } catch { /* first run */ } }
  const sharp = await sharpOrNull();
  await mkdir(OUT_DIR, { recursive: true });
  const out = {}; const used = new Set();
  const list = deliveries(events, swarm.completed);
  let made = 0; let none = 0; let failed = 0; let reused = 0;
  for (const d of list) {
    const old = previous[d.tx];
    if (old && typeof old.src === 'string') {
      const f = old.src.replace(/^media\/results\//, '');
      try { if (FILE_RE.test(f) && (await stat(join(OUT_DIR, f))).size > 0) { out[d.tx] = old; used.add(f); reused++; continue; } } catch { /* fetch again */ }
    }
    try {
      const got = await getFirst(`${d.cid}/${d.path}`, { maxBytes: 512 * 1024, timeoutMs: 20000 });
      const result = JSON.parse(got.buf.toString('utf8'));
      if (result?.state && result.state !== 'completed') { none++; continue; }
      const imgs = resultImages(result);
      if (!imgs.length) { none++; continue; }
      const f = imgs[0];
      const base = d.path.includes('/') ? d.path.slice(0, d.path.lastIndexOf('/') + 1) : '';
      const pic = await getFirst(`${d.cid}/${base}${f.path}`, { maxBytes: 8 * 1024 * 1024, timeoutMs: 30000 });
      const opts = { maxDim: 640, maxBytes: 200 * 1024 - 1 };
      const small = sharp ? await makeSmallWith(sharp, pic.buf, opts) : makeSmall(pic.buf, opts);
      if (small.error) throw new Error(small.error);
      const name = `${createHash('sha256').update(small.buf).digest('hex')}.${small.ext}`;
      await writeFile(join(OUT_DIR, name), small.buf);
      used.add(name);
      out[d.tx] = { src: `media/results/${name}`, name: String(f.name || 'result').slice(0, 40), app: d.app };
      made++;
    } catch (e) {
      failed++;
      console.error(`result ${d.tx}: ${e.message}`);
    }
  }
  for (const f of await readdir(OUT_DIR)) if (FILE_RE.test(f) && !used.has(f)) await unlink(join(OUT_DIR, f));
  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
  await writeFile(OUT_JSON, `${JSON.stringify(sorted, null, 1)}\n`);
  console.log(`results: ${list.length} deliveries with a result, ${made} pictures cached, ${reused} reused, ${none} without an image, ${failed} failed`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
