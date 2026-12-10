#!/usr/bin/env node
// Build-time: give every cached swarm result (site/results.json) what the feed needs to tie it to
// the rest of the page without guessing:
//   job  the explorer job id the result names (result.json "jobId"): a "the swarm made a picture" work
//        row of the same job is the same work and is not shown twice
//   img  the image's own address (ipfs://<cid>/<path>), the address a token's tokenURI names when the
//        painting is the token's picture: the feed compares pictures by this, never by the cached file
//   w, h the cached file's width and height, so the row reserves the picture's space before it loads
// Read-only: result.json from an IPFS gateway, the cached file's header with sharp.
// node scripts/result-ids.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const GATEWAYS = ['https://imd-ipfs.xyz/ipfs/', 'https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/'];
const CID_PATH_RE = /^ipfs:\/\/(?:ipfs\/)?((?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,}))\/(.+)$/;
const SAFE = /^[A-Za-z0-9._\-/]+$/;
const lc = (s) => String(s ?? '').toLowerCase();

async function getJson(p) {
  let last;
  for (const g of GATEWAYS) {
    try { const r = await fetch(g + p, { signal: AbortSignal.timeout(20000) }); if (r.ok) return await r.json(); last = new Error(`HTTP ${r.status}`); } catch (e) { last = e; }
  }
  throw last;
}

const results = JSON.parse(await readFile(join(SITE, 'results.json'), 'utf8'));
const events = JSON.parse(await readFile(join(SITE, 'events.json'), 'utf8')).events || [];
const sharp = (await import('sharp')).default;
const uri = new Map();
for (const e of events) { const t = lc(e?.tx); if (results[t] && !uri.has(t) && typeof e?.args?.uri === 'string') uri.set(t, e.args.uri.trim()); }
let n = 0;
for (const [tx, r] of Object.entries(results)) {
  try { const m = await sharp(join(SITE, r.src)).metadata(); if (m.width && m.height) { r.w = m.width; r.h = m.height; } } catch { /* no local file */ }
  const m = (uri.get(tx) || '').match(CID_PATH_RE);
  if (!m || !SAFE.test(m[2])) continue;
  try {
    const j = await getJson(`${m[1]}/${m[2]}`);
    if (typeof j.jobId === 'string' && /^[0-9a-f-]{36}$/.test(j.jobId)) r.job = j.jobId;
    const f = (Array.isArray(j.files) ? j.files : []).find((x) => x && typeof x.path === 'string' && SAFE.test(x.path) && !x.path.includes('..') && /^image\//.test(String(x.mediaType || '')));
    const base = m[2].includes('/') ? m[2].slice(0, m[2].lastIndexOf('/') + 1) : '';
    if (f) r.img = `ipfs://${m[1]}/${base}${f.path}`;
    n++;
  } catch (e) { console.error(`result ${tx}: ${e.message}`); }
}
await writeFile(join(SITE, 'results.json'), `${JSON.stringify(results, null, 1)}\n`);
console.log(`result ids: ${n} of ${Object.keys(results).length} results read`);
