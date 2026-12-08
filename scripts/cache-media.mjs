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
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSmall, makeSmallWith, sniff } from './media/image.mjs';

/** sharp is optional: used when the build environment has it installed, never required. */
async function loadSharp() {
  try {
    const m = await import('sharp');
    return m.default ?? m;
  } catch {
    // sharp installed outside the repository: SHARP_DIR=<dir containing node_modules/sharp>
    const dir = process.env.SHARP_DIR;
    if (!dir) return null;
    try {
      const { createRequire } = await import('node:module');
      return createRequire(join(resolve(dir), 'noop.js'))('sharp');
    } catch {
      return null;
    }
  }
}
import { fetchUri } from './media/fetch.mjs';
import { makeRpc, readTokenUri, parseMetadata, findMints, cleanText, svgText, DEFAULT_RPC } from './media/token.mjs';

export const LIMITS = {
  imageBytes: 8 * 1024 * 1024, // download cap per image
  metadataBytes: 512 * 1024, // download cap per metadata document
  timeoutMs: 20000, // per request
  maxDim: 640, // longest side of a cached version
  smallBytes: 200 * 1024 - 1, // every cached file stays under 200 KB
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

async function writeAtomically(path, contents) {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, contents);
    await rename(temp, path);
  } finally {
    await unlink(temp).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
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
  const snap = eventsIn ?? (await readJson(join(siteDir, 'events.json'), { events: [] }));
  const events = Array.isArray(snap) ? snap : Array.isArray(snap?.events) ? snap.events : [];
  const previous = refresh ? {} : await readJson(mediaJson, {});
  rpc ??= makeRpc({ url: rpcUrl, fetchImpl, timeoutMs: limits.timeoutMs });

  const stats = { previews: 0, previewsCached: 0, mints: 0, mintsCached: 0, mintsTextOnly: 0, reused: 0, failed: [] };
  const media = {};
  let budget = limits.totalBytes;

  const files = new Map();
  const reusable = async (key) => {
    const p = previous[key];
    if (typeof p?.src !== 'string' || !p.src.startsWith('media/')) return null;
    const name = p.src.slice('media/'.length);
    if (!CACHE_FILE_RE.test(name)) return null;
    if (!files.has(name)) {
      try {
        const file = await stat(join(mediaDir, name));
        if (!file.isFile() || file.size === 0 || file.size > limits.smallBytes || file.size > budget) return null;
        budget -= file.size;
        files.set(name, Promise.resolve());
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    }
    return { src: p.src, text: typeof p.text === 'string' ? p.text : null };
  };

  const store = async (bytes) => {
    const opts = { maxDim: limits.maxDim, maxBytes: limits.smallBytes };
    const small = sharp ? await makeSmallWith(sharp, bytes, opts) : makeSmall(bytes, opts);
    if (small.error) throw new Error(small.error);
    const name = `${createHash('sha256').update(small.buf).digest('hex')}.${small.ext}`;
    if (!files.has(name)) {
      if (small.buf.length > budget) throw new Error('media directory budget exhausted');
      budget -= small.buf.length;
      const path = join(mediaDir, name);
      const pending = mkdir(mediaDir, { recursive: true })
        .then(() => writeAtomically(path, small.buf))
        .catch((error) => {
          files.delete(name);
          budget += small.buf.length;
          throw error;
        });
      files.set(name, pending);
    }
    await files.get(name);
    return `media/${name}`;
  };

  const getImage = async (uri) => {
    const got = await fetchUri(uri, { fetchImpl, maxBytes: limits.imageBytes, timeoutMs: limits.timeoutMs });
    return store(got.buf); // type is decided by the bytes, never by headers
  };

  // Reserve space for all reusable entries before fetching any new files.
  const previews = [];
  for (const [addr, app] of Object.entries(apps)) {
    const key = `preview:${addr}`;
    const text = cleanText(app.name ?? '', 120) || null;
    const url = typeof app.previewUrl === 'string' ? app.previewUrl.trim() : '';
    const old = await reusable(key);
    if (url || old) stats.previews++;
    if (old) {
      media[key] = { src: old.src, text };
      stats.reused++;
      stats.previewsCached++;
    } else if (url) {
      previews.push({ key, url, text });
    }
  }

  const seen = new Set();
  const pendingMints = [];
  const mints = findMints(events).sort((x, y) => y.block - x.block || y.logIndex - x.logIndex);
  for (const mint of mints) {
    const key = `mint:${mint.app}:${mint.tokenId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const old = await reusable(key);
    if (old) {
      media[key] = old;
      stats.reused++;
      stats.mintsCached++;
      continue;
    }
    const prevText = typeof previous[key]?.text === 'string' ? previous[key].text : null;
    if (prevText) {
      media[key] = { src: null, text: prevText };
      stats.mintsTextOnly++;
    }
    pendingMints.push({ mint, key, prevText });
  }
  stats.mints = seen.size;

  if (!offline) {
    if (sharp === undefined) sharp = await loadSharp();
    if (sharp) log('using optional sharp for resizing and svg rasterising');
    await pool(previews, concurrency, async ({ key, url, text }) => {
      try {
        media[key] = { src: await getImage(url), text };
        stats.previewsCached++;
      } catch (e) {
        stats.failed.push(`${key}: ${e.message}`);
        log(`skip ${key}: ${e.message}`);
      }
    });

    // Retry missing artwork newest first. The limit applies only to network work.
    await pool(pendingMints.slice(0, Math.max(0, maxMints)), concurrency, async ({ mint: m, key, prevText }) => {
      let text = prevText;
      let src = null;
      try {
        const uri = await readTokenUri(rpc, m.app, m.tokenId, m.block);
        if (!uri) throw new Error('empty tokenURI');
        const meta = await fetchUri(uri, { fetchImpl, maxBytes: limits.metadataBytes, timeoutMs: limits.timeoutMs });
        const type = sniff(meta.buf);
        const parsed = type ? null : parseMetadata(meta.buf, meta.type);
        text = (type === 'svg' ? svgText(meta.buf.toString('utf8')) : parsed?.text) || text;
        try {
          if (type) {
            src = await store(meta.buf);
          } else if (parsed.image) {
            const image = await fetchUri(parsed.image, { fetchImpl, maxBytes: limits.imageBytes, timeoutMs: limits.timeoutMs });
            if (!text && sniff(image.buf) === 'svg') text = svgText(image.buf.toString('utf8'));
            src = await store(image.buf);
          } else if (parsed.imageData) {
            src = await store(Buffer.from(parsed.imageData));
          }
        } catch (e) {
          stats.failed.push(`${key}: ${e.message}`);
          log(`image unavailable ${key}: ${e.message}`);
        }
      } catch (e) {
        stats.failed.push(`${key}: ${e.message}`);
        log(`token unavailable ${key}: ${e.message}`);
      }
      if (src || text) {
        media[key] = { src, text: text || null };
        if (src) {
          stats.mintsCached++;
          if (prevText) stats.mintsTextOnly--;
        } else if (!prevText) {
          stats.mintsTextOnly++;
        }
      }
    });
  }

  const sorted = Object.fromEntries(Object.keys(media).sort().map((k) => [k, media[k]]));
  await mkdir(siteDir, { recursive: true });
  await writeAtomically(mediaJson, JSON.stringify(sorted, null, 2) + '\n');

  if (prune && (await exists(mediaDir))) {
    const used = new Set(Object.values(sorted).map((v) => v.src).filter(Boolean).map((s) => s.replace(/^media\//, '')));
    for (const f of await readdir(mediaDir)) {
      if (CACHE_FILE_RE.test(f) && !used.has(f)) await unlink(join(mediaDir, f));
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
