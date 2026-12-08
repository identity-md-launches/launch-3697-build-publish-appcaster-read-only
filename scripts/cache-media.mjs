#!/usr/bin/env node
// appcaster picture cache (build time).
//
// Reads site/apps.json (contract-keyed catalogue) and site/events.json (snapshot),
// fetches each app's previewUrl and each NFT mint's tokenURI image, and writes small
// local versions under site/media/ plus site/media.json:
//
//   { "preview:<app>": {src,text}, "mint:<app>:<id>": {src,text} }
//
// src is a relative URL ("media/<sha256>.<ext>", relative to site/) or null; text is
// plain text (app name, or token name/description) or null. A missing/failed preview
// gets no entry, so the renderer shows a name tile. Rerunnable: entries with a cached
// file are kept, failed ones are retried, unreferenced cache files are removed.
//
// Usage: node scripts/cache-media.mjs [--site DIR] [--rpc URL] [--max-mints N]
//        [--concurrency N] [--refresh] [--offline] [--no-prune] [--report FILE] [--budget-mb N]
import { readFile, writeFile, mkdir, readdir, unlink, stat, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSmall, makeSmallWith } from './media/image.mjs';

/** sharp is optional: used when the build environment has it installed, never required. */
async function loadSharp() {
  try {
    const m = await import('sharp');
    return m.default ?? m;
  } catch {
    return null;
  }
}
import { fetchUri } from './media/fetch.mjs';
import { expandSnapshot } from '../site/lib/snapfile.mjs';
import { makeRpc, readTokenUri, parseMetadata, findMints, cleanText, DEFAULT_RPC } from './media/token.mjs';

export const LIMITS = {
  imageBytes: 8 * 1024 * 1024, // download cap per image
  metadataBytes: 512 * 1024, // download cap per metadata document
  timeoutMs: 20000, // per request
  maxDim: 480, // longest side of a cached app preview
  mintDim: 320, // longest side of a cached mint picture
  smallBytes: 160 * 1024, // cap for a kept-as-is JPEG/GIF/WebP
  totalBytes: 5 * 1024 * 1024, // whole media directory budget (the export must stay small)
};

const CACHE_FILE_RE = /^[0-9a-f]{64}\.(png|jpg|gif|webp)$/;
const ADDR_RE = /^0x[0-9a-f]{40}$/;

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new Error(`cannot parse ${path}: ${e.message}`);
  }
}

async function fileSize(path) {
  try { return (await stat(path)).size; } catch { return 0; }
}

async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

function normaliseApps(apps) {
  const map = apps && typeof apps === 'object' && !Array.isArray(apps) && apps.apps && typeof apps.apps === 'object' ? apps.apps : apps;
  const out = {};
  if (Array.isArray(map)) {
    for (const a of map) if (a && typeof a.address === 'string') out[a.address.toLowerCase()] = a;
  } else if (map && typeof map === 'object') {
    for (const [k, v] of Object.entries(map)) if (v && typeof v === 'object') out[k.toLowerCase()] = v;
  }
  return Object.fromEntries(Object.entries(out).filter(([k]) => ADDR_RE.test(k)));
}

/**
 * Build the media cache. All network access goes through `fetchImpl` and `rpc`,
 * so tests can inject fakes. Returns {media, stats}.
 */
export async function cacheMedia({
  siteDir,
  apps: appsIn,
  events: eventsIn,
  fetchImpl = globalThis.fetch,
  rpc,
  rpcUrl = DEFAULT_RPC,
  maxMints = Infinity,
  concurrency = 6,
  refresh = false,
  offline = false,
  prune = true,
  limits = LIMITS,
  sharp, // undefined: try import('sharp'); null: never use it; or an injected module
  log = () => {},
} = {}) {
  const mediaDir = join(siteDir, 'media');
  const mediaJson = join(siteDir, 'media.json');
  const apps = normaliseApps(appsIn ?? (await readJson(join(siteDir, 'apps.json'), {})));
  const snap = eventsIn ?? expandSnapshot(await readJson(join(siteDir, 'events.json'), { events: [] }));
  const events = Array.isArray(snap) ? snap : Array.isArray(snap?.events) ? snap.events : [];
  const previous = refresh ? {} : await readJson(mediaJson, {});
  rpc ??= makeRpc({ url: rpcUrl, fetchImpl, timeoutMs: limits.timeoutMs });

  const stats = { previews: 0, previewsCached: 0, mints: 0, mintsCached: 0, mintsTextOnly: 0, reused: 0, failed: [] };
  const media = {};
  let budget = limits.totalBytes;
  const stored = new Set(); // cache file names already charged to the budget

  const reusable = async (key, charge = true) => {
    const p = previous[key];
    if (!p || typeof p !== 'object') return null;
    if (p.src && typeof p.src === 'string' && CACHE_FILE_RE.test(p.src.replace(/^media\//, '')) &&
        (await exists(join(mediaDir, p.src.replace(/^media\//, ''))))) {
      const name = p.src.replace(/^media\//, '');
      if (charge && !stored.has(name)) {
        stored.add(name);
        const size = await fileSize(join(mediaDir, name)); // read before subtracting: workers run concurrently
        budget -= size;
      }
      return { src: p.src, text: p.text ?? null };
    }
    return null;
  };

  if (sharp === undefined) sharp = await loadSharp();
  if (sharp) log('using optional sharp for resizing and svg rasterising');
  const store = async (bytes, maxDim = limits.maxDim) => {
    const opts = { maxDim, maxBytes: limits.smallBytes };
    const small = sharp ? await makeSmallWith(sharp, bytes, opts) : makeSmall(bytes, opts);
    if (small.error) throw new Error(small.error);
    const name = `${createHash('sha256').update(small.buf).digest('hex')}.${small.ext}`;
    const path = join(mediaDir, name);
    if (stored.has(name)) return `media/${name}`;
    if (small.buf.length > budget) throw new Error('media directory budget exhausted');
    stored.add(name);
    if (!(await exists(path))) {
      await mkdir(mediaDir, { recursive: true });
      await writeFile(path + '.tmp', small.buf);
      await rename(path + '.tmp', path);
    }
    budget -= small.buf.length;
    return `media/${name}`;
  };

  const getImage = async (uri, maxDim) => {
    const got = await fetchUri(uri, { fetchImpl, maxBytes: limits.imageBytes, timeoutMs: limits.timeoutMs });
    return store(got.buf, maxDim); // type is decided by the bytes, never by headers
  };

  // ---- previews
  const previewJobs = Object.entries(apps)
    .filter(([, a]) => typeof a.previewUrl === 'string' && a.previewUrl.trim())
    .map(([addr, a]) => ({ addr, a }));
  stats.previews = previewJobs.length;
  await pool(previewJobs, concurrency, async ({ addr, a }) => {
    const key = `preview:${addr}`;
    const text = cleanText(a.name ?? '', 120) || null;
    const old = await reusable(key);
    if (old) { media[key] = { src: old.src, text }; stats.reused++; stats.previewsCached++; return; }
    if (offline) return;
    try {
      media[key] = { src: await getImage(a.previewUrl), text };
      stats.previewsCached++;
    } catch (e) {
      stats.failed.push(`${key}: ${e.message}`);
      log(`skip ${key}: ${e.message}`);
    }
  });

  // ---- mints: every distinct mint in the snapshot is looked up (tokenURI, then its metadata).
  // Pass 1 reads metadata for all of them. Pass 2 caches pictures within the byte budget, taking
  // apps in turn (newest mint of each app first) so one large collection cannot use up the budget.
  // Budget charges count each distinct file once (identical art shares one file).
  const seen = new Set();
  const mints = findMints(events)
    .sort((x, y) => y.block - x.block || y.logIndex - x.logIndex)
    .filter((m) => {
      const k = `mint:${m.app}:${m.tokenId}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, Number.isFinite(maxMints) ? Math.max(0, maxMints) : undefined);
  stats.mints = mints.length;
  stats.mintsBudget = 0;
  const found = new Map(); // key -> {m, text, image}
  await pool(mints, concurrency, async (m) => {
    const key = `mint:${m.app}:${m.tokenId}`;
    const old = await reusable(key, false); // charged in pass 2, in the same order as new pictures
    if (old) { found.set(key, { m, text: old.text, image: null, src: old.src }); return; }
    const prevText = previous[key] && typeof previous[key].text === 'string' ? previous[key].text : null;
    if (offline) { found.set(key, { m, text: prevText, image: null, src: null }); return; }
    let text = prevText;
    let image = null;
    try {
      const uri = await readTokenUri(rpc, m.app, m.tokenId, m.block);
      if (!uri) throw new Error('empty tokenURI');
      const meta = await fetchUri(uri, { fetchImpl, maxBytes: limits.metadataBytes, timeoutMs: limits.timeoutMs });
      const parsed = parseMetadata(meta.buf, meta.type);
      if (parsed.text) text = parsed.text;
      if (parsed.image) image = parsed.image;
      else if (parsed.directImage) image = uri; // tokenURI points straight at the picture
      else if (typeof parsed.imageData === 'string' && parsed.imageData.trim()) {
        image = `data:image/svg+xml;base64,${Buffer.from(parsed.imageData).toString('base64')}`;
      }
      if (!image) stats.failed.push(`${key}: metadata has no image`);
    } catch (e) {
      stats.failed.push(`${key}: ${e.message}`);
      log(`token unavailable ${key}: ${e.message}`);
    }
    found.set(key, { m, text, image, src: null });
  });

  // pass 2: round-robin across apps, newest first within each app
  const queues = new Map();
  for (const m of mints) {
    const key = `mint:${m.app}:${m.tokenId}`;
    const f = found.get(key);
    if (!f || (!f.src && !f.image)) continue;
    if (!queues.has(m.app)) queues.set(m.app, []);
    queues.get(m.app).push(key);
  }
  const order = [];
  for (let round = 0, more = true; more; round++) {
    more = false;
    for (const q of queues.values()) if (round < q.length) { order.push(q[round]); more = true; }
  }
  const byImage = new Map(); // image uri -> src (identical art is stored once)
  let full = false;
  await pool(order, concurrency, async (key) => {
    const f = found.get(key);
    if (f.src) { // cached by an earlier run: keep it while it fits the budget
      const name = f.src.replace(/^media\//, '');
      if (stored.has(name)) return;
      const size = await fileSize(join(mediaDir, name));
      if (full || size > budget) { full = true; f.src = null; stats.mintsBudget++; return; }
      stored.add(name);
      budget -= size;
      return;
    }
    if (byImage.has(f.image)) { f.src = byImage.get(f.image); return; }
    if (full) { stats.mintsBudget++; return; }
    try {
      f.src = await getImage(f.image, limits.mintDim);
      byImage.set(f.image, f.src);
    } catch (e) {
      if (/budget/.test(e.message)) { full = true; stats.mintsBudget++; return; }
      stats.failed.push(`${key}: image: ${e.message}`);
      log(`image unavailable ${key}: ${e.message}`);
    }
  });
  for (const [key, f] of found) {
    if (!f.src && !f.text) continue;
    // a picture keeps a short caption for its alt text; a text card keeps the token's name line
    const text = f.text ? (f.src ? cleanText(f.text, 160) : cleanText(f.text.split('\n')[0], 100)) : null;
    media[key] = { src: f.src || null, text: text || null };
    if (f.src) stats.mintsCached++; else stats.mintsTextOnly++;
  }

  stats.bytes = limits.totalBytes - budget;
  const sorted = Object.fromEntries(Object.keys(media).sort().map((k) => [k, media[k]]));
  await mkdir(siteDir, { recursive: true });
  await writeFile(mediaJson, JSON.stringify(sorted) + '\n');

  if (prune && (await exists(mediaDir))) {
    const used = new Set(Object.values(sorted).map((v) => v.src).filter(Boolean).map((s) => s.replace(/^media\//, '')));
    for (const f of await readdir(mediaDir)) {
      if ((CACHE_FILE_RE.test(f) && !used.has(f)) || f.endsWith('.tmp')) await unlink(join(mediaDir, f));
    }
  }
  return { media: sorted, stats };
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--site') o.siteDir = resolve(argv[++i]);
    else if (a === '--rpc') o.rpcUrl = argv[++i];
    else if (a === '--max-mints') o.maxMints = Number(argv[++i]);
    else if (a === '--concurrency') o.concurrency = Number(argv[++i]);
    else if (a === '--refresh') o.refresh = true;
    else if (a === '--offline') o.offline = true;
    else if (a === '--no-prune') o.prune = false;
    else if (a === '--report') o.report = resolve(argv[++i]);
    else if (a === '--budget-mb') o.limits = { ...LIMITS, totalBytes: Math.round(Number(argv[++i]) * 1024 * 1024) };
    else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const opts = { siteDir: join(root, 'site'), ...parseArgs(process.argv.slice(2)) };
  cacheMedia({ ...opts, log: (m) => console.error(m) })
    .then(({ media, stats }) => {
      const { failed, ...rest } = stats;
      const byReason = {};
      for (const f of failed) {
        const r = f.replace(/^[^ ]+: /, '').replace(/0x[0-9a-f]{6,}|\d{3,}/gi, '…').slice(0, 90);
        byReason[r] = (byReason[r] || 0) + 1;
      }
      const report = { entries: Object.keys(media).length, ...rest, failed: failed.length, failedByReason: byReason, failures: failed };
      if (opts.report) return writeFile(opts.report, JSON.stringify(report, null, 1) + '\n').then(() => report);
      return report;
    })
    .then((report) => {
      const { failures, ...summary } = report;
      console.log(JSON.stringify(summary, null, 1));
    })
    .catch((e) => {
      console.error(e.stack || e.message);
      process.exit(1);
    });
}
