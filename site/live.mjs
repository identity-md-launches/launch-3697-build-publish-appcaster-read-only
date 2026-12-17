import { pictureCandidates, looksLikeEnsName } from './names.mjs';
// appcaster live reader. Registers window.appcaster.live(state) as it loads.
// Called once the snapshot shows; returns what is newer than the snapshot:
//   {apps, events, media, names, fromBlock, toBlock}
// Read-only: GET requests and JSON-RPC reads (eth_getLogs, eth_getBlockByNumber, eth_call).
// It never signs or sends anything and never reads balances or prices.
//
// Calls, in order:
//   1. eth_getBlockByNumber("latest"); beside it GET https://api.imd.fun/launches?limit=500 (then
//      &before=<launchNumber> while a page is all new)
//   2. one eth_getLogs over all app addresses for the last HEAD_BLOCKS blocks (about a day); the ABIs of the
//      contracts that logged something (data/abi/{addr}.json) and who sent those transactions. opts.onHead
//      gets them at once, so the page draws the newest rows first
//   3. the gap between the snapshot and that day, several block ranges at once (opts.onGap)
//   5. per new mint (newest first, at most maxMints): eth_call tokenURI(id), then GET its metadata
//   6. import('./ens.mjs') and resolveNames(up to 40 wallets on screen, {rpcUrl})
// Steps 1-3 throw on failure (the page keeps the snapshot and offers "try again").
// Steps 5-6 never throw: a failed mint read leaves that mint without a picture, a missing or
// failing ens.mjs leaves names out.

import { INTAKE, TOPIC_REQUESTED as T_REQUESTED } from './intake-ids.mjs';
import { keccak256 } from './codec/keccak.mjs';
import { swarmSnap } from './home.mjs';
const T_COMPLETED = keccak256('Completed(bytes32,uint8,bytes32,string,bool)');

import { readEvents as chainReadEvents, getBlock as chainGetBlock, rpcCall, DEFAULT_RPC, setRpcBatching, rpcStats } from './chain.mjs';

export const API = 'https://api.imd.fun';
export const RPC = DEFAULT_RPC; // https://rpc.mevblocker.io
export const IPFS_GATEWAY = 'https://imd-ipfs.xyz/ipfs/';
export const ARWEAVE_GATEWAY = 'https://arweave.net/';
export const MAX_NAMES = 40;
export const MAX_MINTS = 24;
export const MAX_POSTS = 24; // node POSTs one live pass may send
export const HEAD_BLOCKS = 7200; // about a day: read first, in one call
export const GAP_RANGE = 5000; // the gap's block ranges, GAP_AT_ONCE of them at a time
export const GAP_AT_ONCE = 4;
const ZERO = '0x0000000000000000000000000000000000000000';
const ADDR = /^0x[0-9a-f]{40}$/;
const SEL_TOKEN_URI = '0xc87b56dd'; // tokenURI(uint256)
const SEL_URI = '0x0e89341c'; // uri(uint256), ERC-1155
const IMAGE_DATA = /^data:image\/(png|jpeg|jpg|gif|webp|avif|svg\+xml)[;,]/i;
const MAX_DATA_IMAGE = 512 * 1024;

const lower = (s) => (typeof s === 'string' ? s.toLowerCase() : s);
const isAddr = (s) => typeof s === 'string' && ADDR.test(s.toLowerCase());
const num = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
};

// ------------------------------------------------------------------ fetch with a time limit
export function timedFetch(fetchImpl = globalThis.fetch, timeoutMs = 20000) {
  return async (url, init = {}) => {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetchImpl(url, ctrl ? { ...init, signal: ctrl.signal } : init);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

async function getJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!res || !res.ok) throw new Error(`GET ${url}: HTTP ${res ? res.status : 'no response'}`);
  return res.json();
}

// ------------------------------------------------------------------ 1. launches
export function keepLaunch(l) {
  return Boolean(l) && l.status === 'live' && Number(l.chainId) === 1 && l.kind !== 'custom_token';
}

function repoSlug(url) {
  if (typeof url !== 'string') return null;
  const last = url.replace(/\/+$/, '').replace(/\.git$/, '').split('/').pop() || '';
  const m = last.match(/^launch-\d+-(.+)$/);
  return m ? m[1] : last || null;
}

/** Launches whose contracts are missing from `known` (apps.json), as apps.json-shaped entries. */
export function launchesToNewApps(launches, known = {}) {
  const out = {};
  const sorted = [...launches].sort((a, b) => Number(a.launchNumber) - Number(b.launchNumber));
  for (const l of sorted) {
    if (!keepLaunch(l)) continue;
    const slug = repoSlug(l.sourceRepoUrl);
    const created = Date.parse(l.createdAt);
    for (const a of Array.isArray(l.artifacts) ? l.artifacts : []) {
      if (!a || !isAddr(a.address)) continue;
      const addr = lower(a.address);
      if (known[addr] || out[addr]) continue;
      const name = typeof a.name === 'string' && a.name.trim() ? a.name.trim() : slug;
      out[addr] = {
        name: name ? String(name).slice(0, 80) : null,
        launchNumber: num(l.launchNumber),
        launchBlock: num(a.blockNumber),
        launchTime: Number.isFinite(created) ? Math.floor(created / 1000) : null,
        launchTx: typeof a.txHash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(a.txHash) ? lower(a.txHash) : null,
        siteUrl: null,
        sourceRepoUrl: typeof l.sourceRepoUrl === 'string' && /^https:\/\//.test(l.sourceRepoUrl) ? l.sourceRepoUrl : null,
        previewUrl: null,
        description: null,
        maker: null,
        templates: {},
        live: true, // came from the live read; no ABI in abis.json, so no events
      };
    }
  }
  return out;
}

/** Page through launches newest first until a page reaches launches already known. Throws on failure. */
export async function readNewLaunches(known, { fetch: fetchImpl, api = API, maxPages = 5 } = {}) {
  let knownMax = -Infinity;
  for (const a of Object.values(known || {})) {
    const n = num(a && a.launchNumber);
    if (n != null && n > knownMax) knownMax = n;
  }
  const all = [];
  let before = null;
  for (let page = 0; page < maxPages; page++) {
    const url = `${api}/launches?limit=500` + (before != null ? `&before=${before}` : '');
    const body = await getJson(fetchImpl, url);
    const list = Array.isArray(body) ? body : body && Array.isArray(body.launches) ? body.launches : null;
    if (!list) throw new Error(`launches: unexpected body from ${url}`);
    if (!list.length) break;
    all.push(...list);
    const nums = list.map((l) => num(l && l.launchNumber)).filter((n) => n != null);
    if (!nums.length) break;
    const oldest = Math.min(...nums);
    if (oldest <= knownMax || list.length < 500 || (before != null && oldest >= before)) break;
    before = oldest;
  }
  return launchesToNewApps(all, known || {});
}

// ------------------------------------------------------------------ 5. mint pictures
function hexToBytes(hex) {
  const s = hex.slice(2);
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}

/** Decode an ABI-encoded `string` return value; null if malformed. */
export function decodeAbiString(hex, maxLen = 2 * 1024 * 1024) {
  if (typeof hex !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(hex) || hex.length < 2 + 128) return null;
  const b = hexToBytes(hex);
  const word = (o) => {
    let n = 0n;
    for (let i = o; i < o + 32; i++) n = (n << 8n) | BigInt(b[i]);
    return n;
  };
  const off = Number(word(0));
  if (!Number.isSafeInteger(off) || off + 32 > b.length) return null;
  const len = Number(word(off));
  if (!Number.isSafeInteger(len) || len > maxLen || off + 32 + len > b.length) return null;
  return new TextDecoder().decode(b.subarray(off + 32, off + 32 + len));
}

/**
 * Plain text only: no control or bidi characters, whitespace collapsed. Never HTML-parsed.
 * The whole text is kept by default: the card's clampText makes the 280-character preview
 * and its "more" toggle reveals the rest (the token URI itself is already size-bounded).
 */
export function cleanText(v, max = Infinity) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  let s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '');
  s = s.replace(/[ \t\r]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > max) s = s.slice(0, max - 1).trimEnd() + '…';
  return s;
}

/** JSON.parse, then once more without trailing commas (some on-chain metadata ends "},]}"). */
export function parseJsonLoose(s) {
  try { return JSON.parse(s); } catch { /* retry below */ }
  try { return JSON.parse(String(s).replace(/,(\s*[\]}])/g, '$1')); } catch { return null; }
}

function svgText(svg) {
  if (typeof svg !== 'string') return '';
  const parts = [];
  const re = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let m;
  while ((m = re.exec(svg)) && parts.length < 40) {
    const t = m[1].replace(/<[^>]*>/g, ' ')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ').trim();
    if (t) parts.push(t);
  }
  return cleanText(parts.join('\n'));
}

function publicHttps(u) {
  let url;
  try { url = new URL(u); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[')) return false;
  if (/(^|\.)(localhost|local|internal|home\.arpa)$/.test(host)) return false;
  return true;
}

/** A token/metadata URI as an https URL to fetch (ipfs:// and ar:// through public gateways). */
export function gatewayUrl(uri) {
  if (typeof uri !== 'string') return null;
  const s = uri.trim();
  if (/^ipfs:\/\//i.test(s)) {
    const p = s.slice(7).replace(/^ipfs\//i, '');
    return /^[A-Za-z0-9]{40,100}(\/[^\s"'<>\\]*)?$/.test(p) ? IPFS_GATEWAY + p : null;
  }
  if (/^ar:\/\//i.test(s)) {
    const id = s.slice(5);
    return /^[A-Za-z0-9_-]{43}(\/[^\s"'<>\\]*)?$/.test(id) ? ARWEAVE_GATEWAY + id : null;
  }
  if (/[\s"'<>\\`]/.test(s)) return null;
  return publicHttps(s) ? s : null;
}

/** An image src the page may load: public https (ipfs/ar via gateway) or a bounded data:image. */
export function imageSrc(uri) {
  if (typeof uri !== 'string') return null;
  const s = uri.trim();
  if (/^data:/i.test(s)) return IMAGE_DATA.test(s) && s.length <= MAX_DATA_IMAGE && !/[\s"'<>`]/.test(s) ? s : null;
  return gatewayUrl(s);
}

function base64ToText(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Decode a data: URI to {mime, text}; null if not text-like or malformed. */
function dataUriText(s) {
  const comma = s.indexOf(',');
  if (comma < 0) return null;
  const meta = s.slice(5, comma).toLowerCase();
  const body = s.slice(comma + 1);
  const mime = meta.split(';')[0].trim() || 'text/plain';
  try {
    const text = meta.split(';').includes('base64') ? base64ToText(body) : decodeURIComponent(body);
    return { mime, text };
  } catch {
    return null;
  }
}

/** Metadata JSON (object) -> {src, text}. */
export function fromMetadata(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { src: null, text: '' };
  const pick = (...keys) => keys.map((k) => j[k]).find((v) => typeof v === 'string' && v.trim());
  let src = null;
  for (const k of ['image', 'image_url', 'imageUrl', 'imageURI']) {
    src = imageSrc(j[k]);
    if (src) break;
  }
  const imageData = pick('image_data');
  if (!src && imageData && /^\s*<svg[\s>]/i.test(imageData)) {
    // the token's own inline SVG, carried as a data:image (never inserted as markup)
    const enc = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(imageData.trim());
    src = imageSrc(enc);
  }
  const name = cleanText(pick('name', 'title') ?? '');
  const desc = cleanText(pick('description') ?? '');
  let text = [name, desc].filter(Boolean).join('\n');
  if (!text && imageData) text = svgText(imageData);
  // a token with a video (animation_url) keeps it beside its poster; the page loads it only on play
  const anim = typeof j.animation_url === 'string' ? j.animation_url.trim() : '';
  const video = /^ipfs:\/\/(?:ipfs\/)?[A-Za-z0-9]{46,}\/[A-Za-z0-9._\-/]+\.(mp4|webm)$|^https:\/\/[^\s"'<>]+\.(mp4|webm)$/i.test(anim) && src ? anim : null;
  return video ? { src, text: cleanText(text), video } : { src, text: cleanText(text) };
}

async function readTokenUri(rpcUrl, fetchImpl, contract, tokenId) {
  const hexId = BigInt(tokenId).toString(16).padStart(64, '0');
  let lastErr = null;
  for (const sel of [SEL_TOKEN_URI, SEL_URI]) {
    try {
      const out = await rpcCall(rpcUrl, 'eth_call', [{ to: contract, data: sel + hexId }, 'latest'], fetchImpl);
      const s = decodeAbiString(out);
      if (s && s.trim()) return sel === SEL_URI ? s.replace(/\{id\}/gi, hexId) : s.trim();
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

/**
 * One mint's picture: {src, text, remote, lazy} or null. Never throws. `onFail` is called when the null is a failed
 * read (the metadata or the token's address did not answer), not a token without a picture: its row keeps its frame.
 */
export async function mintMedia(app, tokenId, { rpcUrl = RPC, fetch: fetchImpl, onFail = null } = {}) {
  const fail = () => { try { onFail?.(); } catch { /* the caller's */ } return null; };
  try {
    const uri = await readTokenUri(rpcUrl, fetchImpl, app, tokenId);
    if (!uri) return null;
    let out = { src: null, text: '' };
    if (/^data:/i.test(uri)) {
      if (IMAGE_DATA.test(uri)) {
        out = { src: imageSrc(uri), text: '' };
      } else {
        const d = dataUriText(uri);
        if (!d) return null;
        const t = d.text.trim();
        if (/json/.test(d.mime) || t.startsWith('{')) {
          let j = null;
          j = parseJsonLoose(t);
          out = j ? fromMetadata(j) : { src: null, text: cleanText(t) };
        } else if (/^<svg[\s>]/i.test(t)) {
          out = { src: null, text: svgText(t) };
        } else if (d.mime === 'text/plain') {
          out = { src: null, text: cleanText(t) };
        }
      }
    } else {
      const url = gatewayUrl(uri);
      if (!url) return null;
      if (/\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i.test(url)) {
        out = { src: url, text: '' };
      } else {
        // IPFS metadata: imd-ipfs.xyz first, then the other gateways.
        let res = null;
        for (const u of pictureCandidates(url)) {
          try { res = await fetchImpl(u, { headers: { accept: 'application/json,image/*' } }); } catch { res = null; }
          if (res && res.ok) break;
        }
        if (!res || !res.ok) return fail();
        const type = String((res.headers && res.headers.get && res.headers.get('content-type')) || '').toLowerCase();
        if (type.startsWith('image/')) {
          out = { src: url, text: '' };
        } else {
          const body = await res.text();
          if (body.length > 2 * 1024 * 1024) return null;
          let j = null;
          j = parseJsonLoose(body.trim());
          if (j) out = fromMetadata(j);
          else if (/^\s*<svg[\s>]/i.test(body)) out = { src: url, text: svgText(body) };
          // metadata marked as JSON that cannot be parsed is a failed read, not a token without a picture: the frame stays
          else if (/json/.test(type)) return fail();
          else if (type.startsWith('text/plain')) out = { src: null, text: cleanText(body) };
        }
      }
    }
    if (!out.src && !out.text) return null;
    const media = { src: out.src || null, text: out.src ? (out.text || null) : out.text, remote: Boolean(out.src) && out.src.startsWith('https:'), lazy: true };
    // a token with animation_url keeps its video beside the poster (played only on a click)
    if (out.video && out.src) media.video = out.video;
    return media;
  } catch {
    return fail();
  }
}

export function isMintEvent(ev) {
  return Boolean(ev) && ev.event === 'Transfer' && ev.tokenId != null && /^\d+$/.test(String(ev.tokenId)) &&
    String(ev.args && ev.args.from || '').toLowerCase() === ZERO;
}

async function pool(items, n, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
}

// ------------------------------------------------------------------ 6. ENS names
/** Up to `max` distinct wallets in feed order (newest first): persons, then address args. */
export function walletsOnScreen(events, apps = {}, max = MAX_NAMES, skip = {}) {
  const out = [];
  const seen = new Set();
  const add = (a) => {
    const s = lower(a);
    if (!isAddr(s) || s === ZERO || seen.has(s) || (apps && apps[s]) || (skip && skip[s])) return;
    seen.add(s);
    out.push(s);
  };
  for (const ev of events || []) {
    if (out.length >= max) break;
    if (!ev) continue;
    add(ev.person);
    for (const v of Object.values(ev.args && typeof ev.args === 'object' ? ev.args : {})) {
      if (out.length >= max) break;
      if (typeof v === 'string') add(v);
    }
  }
  return out.slice(0, max);
}

const defaultLoadEns = () => import('./ens.mjs');

/** Names from ens.mjs, only for the wallets asked. Never throws. */
export async function readNames(addresses, { rpcUrl = RPC, loadEns = defaultLoadEns } = {}) {
  if (!addresses.length) return {};
  try {
    const mod = await loadEns();
    if (!mod || typeof mod.resolveNames !== 'function') return {};
    const got = await mod.resolveNames(addresses, { rpcUrl });
    const asked = new Set(addresses);
    const entries = got instanceof Map ? [...got.entries()] : Array.isArray(got) ? got : Object.entries(got || {});
    const names = {};
    for (const pair of entries) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const a = lower(pair[0]);
      const n = pair[1];
      if (!asked.has(a) || typeof n !== 'string') continue;
      // ens.mjs returns ENSIP-15 normalized, forward-verified names; re-normalize when it can,
      // otherwise keep only the shape check (any ENS name, not just ASCII .eth).
      const norm = typeof mod.normalizeName === 'function' ? mod.normalizeName(n) : n.toLowerCase();
      if (norm && looksLikeEnsName(norm)) names[a] = norm;
    }
    return names;
  } catch {
    return {};
  }
}

// ------------------------------------------------------------------ 4. events in chunks
// rpc.mevblocker.io answers a heavy 10,000-block eth_getLogs (hundreds of addresses, ~1,000
// topics) with -32602 "invalid argument 0", which chain.mjs does not read as a range limit.
// So the range is read in chunks; a chunk that fails that way is read again as two halves, both at once, and each
// half's rows go to onPart as that half answers (as chain.mjs does when the node names a range limit).
// Any other failure, or a chunk that still fails at minChunk blocks, ends the read before it; with nothing read, it throws.
const SHRINKABLE = /invalid argument|-32602|more than|too many|range|limit|exceed|too large|response size|timeout|timed out/i;

export async function readEventsChunked(readEv, { fromBlock, toBlock, chunk = 10000, minChunk = 50, onPart = null, ...rest }) {
  const all = [];
  // reads [a, b] -> { to, error }: the last block read without a hole from a, and why it stopped there
  const readWindow = async (a, b, half = false) => {
    let got; let told = false; // the reader split this window itself and already gave its parts to onPart
    try {
      got = await readEv({ ...rest, fromBlock: a, toBlock: b, window: b - a + 1, onPart: onPart ? (p) => { told = true; onPart(p); } : null });
    } catch (e) {
      const msg = `${e && e.message} ${e && e.cause && e.cause.message} ${e && e.cause && e.cause.code}`;
      if (b - a + 1 > minChunk && SHRINKABLE.test(msg) && !/network error|HTTP 5\d\d|rate.?limit|too many requests/i.test(msg)) {
        const mid = a + Math.floor((b - a) / 2);
        const [lo, hi] = await Promise.all([readWindow(a, mid, true), readWindow(mid + 1, b, true)]);
        return lo.error ? lo : hi;
      }
      return { to: a - 1, error: e };
    }
    if (!Array.isArray(got)) throw new Error('readEvents returned no list');
    all.push(...got);
    if (half && !told && got.length && typeof onPart === 'function') { try { onPart({ from: a, to: b, events: got }); } catch { /* the whole range is returned at the end */ } }
    return { to: b, error: null };
  };
  let readTo = fromBlock - 1; let failed = null;
  const size = Math.max(1, Math.min(10000, chunk));
  for (let a = fromBlock; a <= toBlock && !failed; a = readTo + 1) {
    const r = await readWindow(a, Math.min(toBlock, a + size - 1));
    readTo = r.to; failed = r.error;
  }
  if (failed && readTo < fromBlock) throw failed;
  const seen = new Map();
  for (const ev of all) seen.set(`${ev.tx}:${ev.logIndex}`, ev);
  const out = [...seen.values()].sort((x, y) => y.block - x.block || y.logIndex - x.logIndex);
  out.readTo = readTo; // the last block read with no hole before it: the next pass starts after it, rows read past it are kept
  out.error = failed;
  return out;
}

// ------------------------------------------------------------------ live
/**
 * Read what is newer than the snapshot. state: {apps, events, media, names, snapTo, abis?}.
 * Options (for tests and scripts): fetch, rpcUrl, api, abisUrl, readEvents, getBlock, loadEns,
 * maxMints, maxNames, onProgress.
 */
export async function live(state = {}, opts = {}) {
  const rpcUrl = opts.rpcUrl || RPC;
  const baseFetch = opts.fetch || globalThis.fetch;
  const f = timedFetch(baseFetch, opts.timeoutMs || 20000);
  const readEv = opts.readEvents || chainReadEvents;
  const getBlk = opts.getBlock || chainGetBlock;
  const known = state.apps && typeof state.apps === 'object' ? state.apps : {};
  // the node budget of one pass (point 11: under 15 node calls on home): every JSON-RPC POST counts
  // (rpcStats); the optional reads after the events stop asking once it is spent, and what they did
  // not read (mint pictures, names, senders) is asked on a later pass
  const posts0 = rpcStats.posts;
  const maxPosts = opts.maxPosts ?? MAX_POSTS;
  const nodeLeft = () => maxPosts - (rpcStats.posts - posts0);

  // 1. launches missing from apps.json. A contract launched since the build has no ABI here, so it logs
  //    nothing the page could decode: the chain read never waits for this list, only its failure is kept
  let launchError = null;
  const launches = readNewLaunches(known, { fetch: f, api: opts.api || API }).catch((e) => { launchError = e; return {}; });

  // 2. ABIs. With state.abiList (the contracts that have one, from the page's own file) only the
  //    ABIs of contracts that logged something in the new blocks are fetched (data/abi/{addr}.json).
  let abis = state.abis;
  const abiList = Array.isArray(state.abiList) ? state.abiList.map(lower) : null;
  let abiAddresses = null;
  if (abiList && (!abis || typeof abis !== 'object')) {
    const cache = state.abiCache && typeof state.abiCache === 'object' ? state.abiCache : (state.abiCache = {});
    const base = opts.abiBase || new URL('./data/abi/', globalThis.document?.baseURI || 'http://localhost/').href;
    abiAddresses = abiList;
    abis = async (addrs) => {
      await pool(addrs.filter((a) => !cache[a]), 4, async (a) => {
        try { const v = await getJson(f, `${base}${a}.json`); if (Array.isArray(v)) cache[a] = v; } catch { /* that contract's logs stay undecoded */ }
      });
      return cache;
    };
  } else if (!abis || typeof abis !== 'object') {
    const abisUrl = opts.abisUrl || new URL('./data/abi-events.json', globalThis.document?.baseURI || 'http://localhost/').href;
    abis = await getJson(f, abisUrl);
    if (!abis || typeof abis !== 'object' || Array.isArray(abis)) throw new Error('abis.json: not an object');
    state.abis = abis;
  }

  // 3. block range (throws)
  const latest = await getBlk('latest', { rpcUrl, fetch: f });
  let allApps = { ...known };
  const snapTo = num(state.liveTo) ?? num(state.snapTo);
  let fromBlock;
  if (snapTo != null) {
    fromBlock = snapTo + 1;
  } else {
    const blocks = Object.entries(allApps)
      .filter(([addr]) => (abiAddresses ? abiAddresses.includes(addr) : Array.isArray(abis[addr])))
      .map(([, a]) => num(a && a.launchBlock)).filter((n) => n != null && n > 0);
    fromBlock = blocks.length ? Math.min(...blocks) : latest.number + 1;
  }
  let toBlock = latest.number;

  // 4a. who really acted, for a list of events: the transactions behind them (sender and recipient) and whether
  //     an address they name has code. A contract (a helper such as multicall3) never acts: the wallet that
  //     sent its transaction does. A transaction sent to the Intake contract is a swarm delivery, decided per
  //     transaction. Bounded, never throws: what is not answered is asked on a later pass.
  const txInfo = state.txInfo instanceof Map ? state.txInfo : (state.txInfo = new Map());
  const checked = state.codeChecked instanceof Set ? state.codeChecked : (state.codeChecked = new Set());
  const swarm = { completed: {}, requests: {} };
  const senders = { contracts: [], senders: {} };
  const whoActed = async (evs) => {
    try {
      const want = [...new Set(evs.map((ev) => lower(ev?.tx)).filter((t) => /^0x[0-9a-f]{64}$/.test(t) && !txInfo.has(t)))].slice(0, opts.maxTxs ?? 240);
      const cand = new Set();
      for (const ev of evs) for (const a of [ev.person, ...Object.values(ev.args || {}).flat()].map(lower)) if (ADDR.test(a) && a !== ZERO && !allApps[a] && !checked.has(a)) cand.add(a);
      await Promise.all([
        pool(want, 60, async (t) => {
          if (nodeLeft() <= 3) return; // kept for the Intake read and the mint pictures
          const tx = await rpcCall(rpcUrl, 'eth_getTransactionByHash', [t], f).catch(() => null);
          if (tx && typeof tx === 'object') txInfo.set(t, { from: lower(tx.from), to: lower(tx.to) });
        }),
        pool([...cand].slice(0, 240), 60, async (a) => {
          if (nodeLeft() <= 2) return;
          const c = await rpcCall(rpcUrl, 'eth_getCode', [a, 'latest'], f).catch(() => null);
          if (typeof c !== 'string') return; // not answered: asked again
          checked.add(a);
          if (c !== '0x' && !/^0xef0100/i.test(c) && !senders.contracts.includes(a)) senders.contracts.push(a); // EIP-7702 wallets stay wallets
        }),
      ]);
    } catch { /* names stay as read */ }
    for (const ev of evs) {
      const t = lower(ev?.tx); const i = txInfo.get(t);
      if (!i) continue;
      if (ADDR.test(i.from)) senders.senders[t] = i.from;
      if (i.to === lower(INTAKE) && !swarm.completed[t]) swarm.completed[t] = t;
    }
    return { swarm, senders };
  };
  const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

  // 4. events (throws: readEvents raises RangeMissingError instead of a partial result)
  let events = [];
  const read = (a, b) => readEventsChunked(readEv, {
    apps: Object.keys(allApps), abis, abiAddresses, fromBlock: a, toBlock: b, rpcUrl, fetch: f,
    blockTimes: state.blockTimes instanceof Map ? state.blockTimes : (state.blockTimes = new Map()),
    onProgress: opts.onProgress || null,
    // a range the node split in halves: each half's rows are drawn as that half answers (onRange), not after both
    onPart: typeof opts.onRange === 'function' ? (p) => { within(whoActed(p.events), 1500).then(() => { try { opts.onRange({ events: p.events, swarm, senders }); } catch { /* drawn at the end */ } }); } : null,
    chunk: opts.chunk || 10000,
    retries: opts.retries ?? 2,
  });
  const headBlocks = opts.headBlocks ?? HEAD_BLOCKS;
  const headFrom = snapTo != null ? Math.max(fromBlock, toBlock - headBlocks + 1) : fromBlock;
  let failed = null;
  if (fromBlock <= toBlock) {
    events = await read(headFrom, toBlock);
    // a window that could not be read ends this pass there: the next pass starts after the last good one
    if (events.error) failed = { at: events.readTo, error: events.error };
  }

  // the newest day goes to the page now, with its actors when they answer in time
  if (typeof opts.onHead === 'function') {
    await within(whoActed(events), opts.headWaitMs ?? 2500);
    try { opts.onHead({ events, swarm, senders, fromBlock: headFrom, toBlock: failed ? failed.at : toBlock, complete: headFrom <= fromBlock }); } catch { /* the page draws later */ }
  }

  // 3. the gap back to the snapshot, several block ranges at once. A range that fails ends the contiguous
  //    cursor before it (the next pass starts there); every event that was read is kept
  if (headFrom > fromBlock) {
    const ranges = [];
    for (let a = fromBlock; a < headFrom; a += GAP_RANGE) ranges.push([a, Math.min(headFrom - 1, a + GAP_RANGE - 1)]);
    await pool(ranges, opts.gapAtOnce ?? GAP_AT_ONCE, async ([a, b]) => {
      let got;
      try { got = await read(a, b); } catch (e) { if (!failed || a - 1 < failed.at) failed = { at: a - 1, error: e }; return; }
      if (got.error && (!failed || got.readTo < failed.at)) failed = { at: got.readTo, error: got.error };
      events = [...events, ...got];
      // each range is drawn as it answers, not after all of them
      if (typeof opts.onRange === 'function' && got.length) { await within(whoActed(got), 1500); try { opts.onRange({ events: got, swarm, senders }); } catch { /* drawn at the end */ } }
    });
    events = [...events].sort((x, y) => y.block - x.block || y.logIndex - x.logIndex);
  }
  if (failed) toBlock = Math.min(toBlock, failed.at);
  await whoActed(events);
  if (headFrom > fromBlock && typeof opts.onGap === 'function') { try { opts.onGap({ events, swarm, senders, fromBlock, toBlock, partial: failed ? String(failed.error.message || failed.error) : null }); } catch { /* drawn at the end */ } }
  // every app event up to the newest block is read, with who acted and (when the list answers in time) the apps launched
  // since the build: an empty-looking profile can be called empty now; pictures and deliveries still follow
  if (typeof opts.onEvents === 'function') {
    const made = await within(launches, opts.launchWaitMs ?? 4000);
    try { opts.onEvents({ events, swarm, senders, apps: made || {}, partial: failed ? String(failed.error.message || failed.error) : null }); } catch { /* the page settles at the end */ }
  }
  const apps = await launches;
  allApps = { ...known, ...apps };

  // 4b. swarm deliveries after the snapshot. First source: the transaction was sent to Intake.
  //     Second source: Intake Completed logs (tx -> request id) and Requested logs (request id -> the
  //     transaction that ordered it), read in windows; a window that fails is halved and read again,
  //     what was already read is kept, and the read never drops everything on one error.
  let logCalls = 0; const maxLogCalls = opts.maxLogCalls ?? 40;
  const readIntake = async (from, to) => {
    if (logCalls >= maxLogCalls) return false;
    logCalls++;
    let logs;
    try {
      logs = await rpcCall(rpcUrl, 'eth_getLogs', [{ address: INTAKE, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics: [[T_COMPLETED, T_REQUESTED]] }], f);
    } catch {
      if (to <= from) return false;
      const mid = Math.floor((from + to) / 2);
      const left = await readIntake(from, mid);
      if (!left) return false;
      return readIntake(mid + 1, to);
    }
    for (const l of Array.isArray(logs) ? logs : []) {
      const rid = lower(l?.topics?.[1]); const tx = lower(l?.transactionHash);
      if (!/^0x[0-9a-f]{64}$/.test(rid) || !/^0x[0-9a-f]{64}$/.test(tx)) continue;
      if (lower(l.topics[0]) === T_COMPLETED) swarm.completed[tx] = rid; else swarm.requests[rid] = tx;
    }
    state.swarmTo = to; // contiguous: windows are read in order
    return true;
  };
  try {
    let b = Math.max(num(state.swarmTo) ?? (Number(swarmSnap()?.toBlock) || 0), 0) + 1;
    while (b <= toBlock && nodeLeft() > 0) {
      const e = Math.min(toBlock, b + 9999);
      if (!(await readIntake(b, e))) break;
      b = e + 1;
    }
  } catch { /* what was read is kept */ }

  // 4b'. the picture each new delivery made: its event's result (args.uri, ipfs://…/result.json)
  //      lists the job's files; the first image file is shown, as scripts/results.mjs does at build time.
  //      Every gateway is tried; a result that still fails stays in `pending` (kept with the cached
  //      events in the browser) and is asked again on the next pass, even when no block is new.
  const results = {};
  const pending = {};
  try {
    const done = (tx) => swarm.completed[tx] || swarmSnap()?.completed?.[tx] || (state.pendingResults && state.pendingResults[tx]);
    const want = new Map();
    for (const [tx, d] of Object.entries(state.pendingResults && typeof state.pendingResults === 'object' ? state.pendingResults : {})) {
      if (/^0x[0-9a-f]{64}$/.test(tx) && d && typeof d.cid === 'string' && typeof d.path === 'string' && RESULT_URI.test(`ipfs://${d.cid}/${d.path}`)) want.set(tx, { cid: d.cid, path: d.path });
    }
    for (const ev of events) {
      const tx = lower(ev?.tx);
      const m = typeof ev?.args?.uri === 'string' ? RESULT_URI.exec(ev.args.uri.trim()) : null;
      if (m && done(tx) && !want.has(tx)) want.set(tx, { cid: m[1], path: m[2] });
    }
    const list = [...want.entries()];
    list.slice(opts.maxResults ?? 24).forEach(([tx, d]) => { pending[tx] = d; });
    await pool(list.slice(0, opts.maxResults ?? 24), 3, async ([tx, d]) => {
      let body = null;
      for (const u of pictureCandidates(IPFS_GATEWAY + `${d.cid}/${d.path}`)) {
        try { const r = await f(u); if (r && r.ok) { body = await r.json(); break; } } catch { /* next gateway */ }
      }
      const out = body ? liveResultPicture(body, d) : null;
      // the picture's width and height before the row is drawn, so its space is reserved (point 3)
      if (out) { const dim = await (opts.probeDims || probeDims)(out.src); if (dim) { out.w = dim[0]; out.h = dim[1]; } results[tx] = out; }
      else if (!body) pending[tx] = d; // fetch failed: asked again next time
    });
  } catch { /* the row stays a swarm row without its picture until the next read */ }

  // 5. pictures for new mints (never throws)
  const media = {};
  const have = state.media && typeof state.media === 'object' ? state.media : {};
  const mints = events.filter(isMintEvent)
    .map((ev) => ({ app: lower(ev.app), id: String(ev.tokenId) }))
    .filter((m, i, arr) => arr.findIndex((x) => x.app === m.app && x.id === m.id) === i)
    .filter((m) => !have[`mint:${m.app}:${m.id}`])
    .slice(0, opts.maxMints ?? MAX_MINTS);
  await pool(mints, 4, async (m) => {
    if (nodeLeft() <= 0) return; // read on a later pass
    const got = await mintMedia(m.app, m.id, { rpcUrl, fetch: f });
    if (got) media[`mint:${m.app}:${m.id}`] = got;
  });

  // 6. ENS names for wallets on screen (never throws)
  const screen = [...events, ...(Array.isArray(state.events) ? state.events : [])];
  const wallets = walletsOnScreen(screen, allApps, opts.maxNames ?? MAX_NAMES, state.names || {});
  const names = wallets.length && nodeLeft() > 0 ? await readNames(wallets, { rpcUrl, loadEns: opts.loadEns || defaultLoadEns }) : {};

  state.liveTo = toBlock;
  state.pendingResults = pending;
  return { apps, events, media, names, fromBlock, toBlock, swarm, senders, results, pending,
    launchError: launchError ? String(launchError.message || launchError) : null,
    partial: failed ? String(failed.error.message || failed.error) : null };
}

const RESULT_URI = /^ipfs:\/\/(?:ipfs\/)?((?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,}))\/([A-Za-z0-9._\-/]+)$/;
const SAFE_PATH = /^[A-Za-z0-9._\-/]+$/;
/**
 * The picture of a completed job's result: {src, name} for its first image file (png, jpeg, webp,
 * gif), served from the IPFS gateway next to result.json; null when the job holds no image. Pure.
 */
export function liveResultPicture(result, { cid, path }) {
  if (!result || typeof result !== 'object' || (result.state && result.state !== 'completed')) return null;
  const files = Array.isArray(result.files) ? result.files : [];
  const f = files.find((x) => x && typeof x.path === 'string' && SAFE_PATH.test(x.path) && !x.path.includes('..') &&
    /^image\/(png|jpeg|webp|gif)$/i.test(String(x.mediaType || '')));
  if (!f || !RESULT_URI.test(`ipfs://${cid}/${path}`)) return null;
  const base = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
  const out = { src: `${IPFS_GATEWAY}${cid}/${base}${f.path}`, name: String(f.name || f.path.split('/').pop().replace(/\.[a-z]+$/i, '') || 'result').slice(0, 40),
    img: `ipfs://${cid}/${base}${f.path}` };
  // the job the result answers (its explorer id), so a "the swarm made a picture" row of the same job is dropped
  if (typeof result.jobId === 'string' && JOB_ID.test(result.jobId)) out.job = result.jobId.toLowerCase();
  return out;
}
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An image's natural width and height, read by loading it (the browser keeps it cached for the row); null without a DOM or on failure. */
export function probeDims(src, timeoutMs = 12000) {
  const I = globalThis.Image;
  if (typeof I !== 'function' || typeof src !== 'string') return Promise.resolve(null);
  return new Promise((res) => {
    const im = new I(); let done = false;
    const end = (v) => { if (!done) { done = true; res(v); } };
    const t = setTimeout(() => end(null), timeoutMs);
    im.onload = () => { clearTimeout(t); end(im.naturalWidth > 0 && im.naturalHeight > 0 ? [im.naturalWidth, im.naturalHeight] : null); };
    im.onerror = () => { clearTimeout(t); end(null); };
    im.decoding = 'async'; im.src = src;
  });
}

// ------------------------------------------------------------------ registration
let inFlight = null;
export function register(win) {
  if (!win) return;
  setRpcBatching(true); // the browser sends its node calls as JSON-RPC batches
  const ns = (win.appcaster = win.appcaster || {});
  ns.rpcStats = rpcStats;
  // the caller's options (maxNames: 0 before the visitor engages) travel with the read
  ns.live = (state, opts = {}) => {
    if (!inFlight) inFlight = live(state, opts).finally(() => { inFlight = null; });
    return inFlight;
  };
  // if the snapshot already shows and home.mjs checked for a reader before this loaded, start it now
  const s = ns.state;
  if (s && s.loaded && s.status && s.status.state === 'snapshot' && typeof ns.refresh === 'function') {
    Promise.resolve().then(() => ns.refresh()).catch(() => {});
  }
}

if (typeof window !== 'undefined') register(window);
