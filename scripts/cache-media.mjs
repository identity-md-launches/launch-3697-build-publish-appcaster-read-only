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
//        [--concurrency N] [--refresh] [--offline] [--no-prune]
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
  maxDim: 480, // longest side of a cached version
  smallBytes: 160 * 1024, // cap for a kept-as-is JPEG/GIF/WebP
  totalBytes: 80 * 1024 * 1024, // whole media directory budget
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
  maxMints = 400,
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

  const reusable = async (key) => {
    const p = previous[key];
    if (!p || typeof p !== 'object') return null;
    if (p.src && typeof p.src === 'string' && CACHE_FILE_RE.test(p.src.replace(/^media\//, '')) &&
        (await exists(join(mediaDir, p.src.replace(/^media\//, ''))))) return { src: p.src, text: p.text ?? null };
    return null;
  };

  if (sharp === undefined) sharp = await loadSharp();
  if (sharp) log('using optional sharp for resizing and svg rasterising');
  const store = async (bytes) => {
    const opts = { maxDim: limits.maxDim, maxBytes: limits.smallBytes };
    const small = sharp ? await makeSmallWith(sharp, bytes, opts) : makeSmall(bytes, opts);
    if (small.error) throw new Error(small.error);
    if (small.buf.length > budget) throw new Error('media directory budget exhausted');
    const name = `${createHash('sha256').update(small.buf).digest('hex')}.${small.ext}`;
    const path = join(mediaDir, name);
    if (!(await exists(path))) {
      await mkdir(mediaDir, { recursive: true });
      await writeFile(path + '.tmp', small.buf);
      await rename(path + '.tmp', path);
    }
    budget -= small.buf.length;
    return `media/${name}`;
  };

  const getImage = async (uri) => {
    const got = await fetchUri(uri, { fetchImpl, maxBytes: limits.imageBytes, timeoutMs: limits.timeoutMs });
    return store(got.buf); // type is decided by the bytes, never by headers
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

  // ---- mints (newest first; older ones beyond maxMints are left to lazy loading)
  const seen = new Set();
  const mints = findMints(events)
    .sort((x, y) => y.block - x.block || y.logIndex - x.logIndex)
    .filter((m) => {
      const k = `mint:${m.app}:${m.tokenId}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, Math.max(0, maxMints));
  stats.mints = mints.length;
  await pool(mints, concurrency, async (m) => {
    const key = `mint:${m.app}:${m.tokenId}`;
    const old = await reusable(key);
    if (old) { media[key] = old; stats.reused++; stats.mintsCached++; return; }
    const prevText = previous[key] && typeof previous[key].text === 'string' ? previous[key].text : null;
    if (offline) {
      if (prevText) { media[key] = { src: null, text: prevText }; stats.mintsTextOnly++; }
      return;
    }
    let text = prevText;
    let src = null;
    try {
      const uri = await readTokenUri(rpc, m.app, m.tokenId, m.block);
      if (!uri) throw new Error('empty tokenURI');
      const meta = await fetchUri(uri, { fetchImpl, maxBytes: limits.metadataBytes, timeoutMs: limits.timeoutMs });
      const parsed = parseMetadata(meta.buf, meta.type);
      if (parsed.text) text = parsed.text;
      if (parsed.image) {
        try {
          src = await getImage(parsed.image);
        } catch (e) {
          log(`image unavailable ${key}: ${e.message}`);
        }
      }
      // inline image_data / direct SVG are active formats: no rasteriser here -> text card
    } catch (e) {
      stats.failed.push(`${key}: ${e.message}`);
      log(`token unavailable ${key}: ${e.message}`);
    }
    if (src || text) {
      media[key] = { src, text: text || null };
      if (src) stats.mintsCached++; else stats.mintsTextOnly++;
    }
  });

  const sorted = Object.fromEntries(Object.keys(media).sort().map((k) => [k, media[k]]));
  await mkdir(siteDir, { recursive: true });
  await writeFile(mediaJson, JSON.stringify(sorted, null, 2) + '\n');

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
      console.log(JSON.stringify({ entries: Object.keys(media).length, ...rest, failed: failed.length }));
    })
    .catch((e) => {
      console.error(e.stack || e.message);
      process.exit(1);
    });
}
