#!/usr/bin/env node
// appcaster launch catalogue builder.
// Writes site/apps.json (contract-keyed app map) and site/abis.json (contract -> ABI array)
// from the imd launches API, the imd sites API, Sourcify and one Ethereum RPC for block times.
// Read-only: it never signs, sends or orders anything.
//
//   node scripts/catalogue.mjs            build and write
//   node scripts/catalogue.mjs --dry      build and print the report only
//   --abi-budget=<seconds>                stop Sourcify lookups after this long (rest: unchecked)
//   --overlay                             offline: reapply written.json to the committed apps.json
//   --refetch-abis                        look up ABIs already present in site/abis.json again
//
// A summary report is written to stdout as JSON; docs/catalogue.md records the last real run.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API = 'https://api.imd.fun';
export const SOURCIFY = 'https://sourcify.dev/server/v2/contract/1/';
export const SOURCIFY_QUERY = '?fields=abi';
export const RPC = 'https://rpc.mevblocker.io';
export const CHAIN_ID = 1;

// The only maker the requester supplied. No other maker is guessed.
export const MAKERS = {
  changeme: '0xb9aae5df8205c0393e58782cd437bdeb94f1421d',
  fivewords: '0xb9aae5df8205c0393e58782cd437bdeb94f1421d',
};

// Explicit site joins, keyed by launchNumber -> site label. Used when names do not match
// unambiguously. Only add a row when the link is evidenced (same deploy job, same repo name).
export const SITE_MAP = {};

// Reviewed text the requester gave verbatim. Applied only when the ABI really has the event.
export const REVIEWED = {
  changeme: { templates: { Contributed: '{contributor} made a wish: {wish}' } },
  fivewords: { templates: {
    WordAdded: '{wallet} wrote the word "{word}" into image {image} of {app}',
    ImageOrdered: '{payer} asked the swarm to draw image {image} of {app}',
    ImageDelivered: 'the swarm drew image {image} of {app}',
  } },
};

// One-line descriptions for the playable apps (those with a site), each read from the
// launch's sourceRepoUrl README (see docs/written.md). Applied only where none is set.
export const PLAYABLE_LINES = {
  '0x512c9c2f5705fa0f049df5f47192f38edc1afa54': 'Flash loan arbitrage: an executor that borrows, swaps two to four times and repays in one transaction, or reverts.',
  '0x23356e4960e00314949049ecf4651bd284294639': 'changeme: a website anyone can change by contributing a short wish; each wish mints a receipt and the swarm rebuilds the page.',
  '0x241cc9f4525d6184b29e0bbc9f8af015dcaa4ea2': 'fivewords: five strangers write one image prompt, one word each, and the IMD swarm draws it.',
  '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5': 'The IMD Daily: newspaper issues published onchain as ERC-1155 collectible copies.',
  '0x3343692c3667852a1d4a7d8052c24862e6c523c0': 'The IMD Daily vault: the contract that holds what copies of The IMD Daily collect for the publisher.',
  '0xa6c835f3791bea91820267155e1291b752128376': 'One onchain door a day, December 1–24.',
  // its site's own title: "IMD Christmas Tree: hang an ornament with a wish"
  '0xfe324945bf6dd21f293cfadeabf2515a76874055': 'Hang an ornament with a wish on the shared IMD Christmas tree.',
};

// Lays site/written.json (contract -> {description, siteUrl, templates}) over apps.
// A null or missing field keeps what apps.json had (real previews, templates, site links).
// Only plain strings and https site URLs are taken; unknown contracts are ignored.
export function applyWritten(apps, written, playable = PLAYABLE_LINES) {
  let applied = 0;
  if (written && typeof written === 'object' && !Array.isArray(written)) {
    for (const [k, w] of Object.entries(written)) {
      const a = apps[String(k).toLowerCase()];
      if (!a || !w || typeof w !== 'object') continue;
      applied++;
      if (typeof w.description === 'string' && w.description.trim()) a.description = w.description.trim();
      if (typeof w.siteUrl === 'string' && /^https:\/\/[^\s"'<>]+$/.test(w.siteUrl.trim())) a.siteUrl = w.siteUrl.trim().replace(/\/+$/, '');
      if (w.templates && typeof w.templates === 'object' && !Array.isArray(w.templates)) {
        a.templates = { ...(a.templates && typeof a.templates === 'object' ? a.templates : {}) };
        for (const [ev, t] of Object.entries(w.templates)) if (typeof t === 'string' && t.trim()) a.templates[ev] = t;
      }
    }
  }
  for (const [k, line] of Object.entries(playable || {})) {
    const a = apps[k];
    if (a && !a.description && typeof line === 'string') a.description = line;
  }
  return applied;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APPS_PATH = path.join(ROOT, 'site', 'apps.json');
const ABIS_PATH = path.join(ROOT, 'site', 'abis.json');
const WRITTEN_PATH = path.join(ROOT, 'site', 'written.json');

const lower = (s) => (typeof s === 'string' ? s.toLowerCase() : s);
export const norm = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]/g, '') : '');
const isAddr = (s) => typeof s === 'string' && /^0x[0-9a-f]{40}$/i.test(s);

// ---------------------------------------------------------------- launches

// Fetch every launch page: limit=500, then before=<oldest launchNumber> until a page is empty,
// adds nothing new, or stops going back. Duplicates (by id, else launchNumber) are kept once.
export async function fetchLaunches(fetchJson, { limit = 500, maxPages = 100 } = {}) {
  const byKey = new Map();
  let before = null;
  let pages = 0;
  let duplicates = 0;
  while (pages < maxPages) {
    const url = `${API}/launches?limit=${limit}` + (before != null ? `&before=${before}` : '');
    const body = await fetchJson(url);
    const list = Array.isArray(body) ? body : body && Array.isArray(body.launches) ? body.launches : null;
    if (!list) throw new Error(`launches: unexpected body from ${url}`);
    pages++;
    if (list.length === 0) break;
    let added = 0;
    let oldest = Infinity;
    for (const l of list) {
      const n = Number(l.launchNumber);
      if (Number.isFinite(n)) oldest = Math.min(oldest, n);
      const key = l.id != null ? `id:${l.id}` : `n:${l.launchNumber}`;
      if (byKey.has(key)) { duplicates++; continue; }
      byKey.set(key, l);
      added++;
    }
    if (added === 0 || !Number.isFinite(oldest) || (before != null && oldest >= before)) break;
    if (list.length < limit && before == null && pages === 1) {
      // A short first page can still be followed by older ones; keep asking once.
    }
    before = oldest;
  }
  return { launches: [...byKey.values()], pages, duplicates };
}

export function keepLaunch(l) {
  return l && l.status === 'live' && Number(l.chainId) === CHAIN_ID && l.kind !== 'custom_token';
}

// Name from the repo slug: .../launch-3652-flashloanarbitrage -> flashloanarbitrage
export function repoSlug(url) {
  if (typeof url !== 'string') return null;
  const last = url.replace(/\/+$/, '').replace(/\.git$/, '').split('/').pop() || '';
  const m = last.match(/^launch-\d+-(.+)$/);
  return m ? m[1] : last || null;
}

// One entry per contract address. Every contract of a launch shares its launchNumber.
export function launchesToApps(launches) {
  const apps = {};
  const skipped = { notLive: 0, otherChain: 0, customToken: 0, noContracts: 0 };
  const duplicateContracts = [];
  const sorted = [...launches].sort((a, b) => Number(a.launchNumber) - Number(b.launchNumber));
  for (const l of sorted) {
    if (l.status !== 'live') { skipped.notLive++; continue; }
    if (Number(l.chainId) !== CHAIN_ID) { skipped.otherChain++; continue; }
    if (l.kind === 'custom_token') { skipped.customToken++; continue; }
    const arts = (l.artifacts || []).filter((a) => isAddr(a.address));
    if (arts.length === 0) { skipped.noContracts++; continue; }
    const slug = repoSlug(l.sourceRepoUrl);
    for (const a of arts) {
      const addr = lower(a.address);
      if (apps[addr]) {
        // One contract listed by several launches (a shared hook): the oldest launch keeps it.
        const prev = apps[addr];
        prev.sharedWith = [...new Set([...(prev.sharedWith || []), Number(l.launchNumber)])];
        duplicateContracts.push({ address: addr, launchNumber: prev.launchNumber, alsoIn: Number(l.launchNumber) });
        continue;
      }
      apps[addr] = {
        name: a.name || slug || null,
        launchNumber: Number.isFinite(Number(l.launchNumber)) ? Number(l.launchNumber) : null,
        launchId: l.id ?? null,
        launchSlug: slug,
        kind: l.kind ?? null,
        launchBlock: Number.isFinite(Number(a.blockNumber)) && a.blockNumber != null ? Number(a.blockNumber) : null,
        launchTime: null,
        launchTx: typeof a.txHash === 'string' ? lower(a.txHash) : null,
        siteUrl: null,
        sourceRepoUrl: l.sourceRepoUrl ?? null,
        sourceCommit: l.sourceCommit ?? null,
        previewUrl: null,
        description: null,
        maker: null,
        templates: {},
        createdAt: l.createdAt ?? null,
      };
    }
  }
  return { apps, skipped, duplicateContracts };
}

// ---------------------------------------------------------------- sites

export function siteUsable(s) {
  return s && typeof s.url === 'string' && /^https:\/\//.test(s.url) && !s.takenDownAt && !s.supersededBy &&
    s.status !== 'failed' && s.status !== 'taken_down';
}

// Join sites to launches. A launch's keys: normalized repo slug and each contract name.
// A site key is its normalized label. A join is kept only if exactly one launch matches a site
// and exactly one site matches that launch; otherwise both sides are reported as ambiguous.
export function joinSites(apps, sites, siteMap = SITE_MAP) {
  const usable = sites.filter(siteUsable);
  const launches = new Map(); // launchNumber -> Set(keys)
  for (const a of Object.values(apps)) {
    if (!launches.has(a.launchNumber)) launches.set(a.launchNumber, new Set());
    const keys = launches.get(a.launchNumber);
    for (const k of [a.launchSlug, a.name]) if (norm(k)) keys.add(norm(k));
  }
  const siteToLaunch = new Map();
  const launchToSites = new Map();
  for (const s of usable) {
    const k = norm(s.label);
    if (!k) continue;
    for (const [n, keys] of launches) {
      if (!keys.has(k)) continue;
      if (!siteToLaunch.has(s)) siteToLaunch.set(s, new Set());
      siteToLaunch.get(s).add(n);
      if (!launchToSites.has(n)) launchToSites.set(n, new Set());
      launchToSites.get(n).add(s);
    }
  }
  const chosen = new Map(); // launchNumber -> site
  const ambiguous = [];
  for (const [n, ss] of launchToSites) {
    const urls = new Set([...ss].map((s) => s.url));
    const multiLaunch = [...ss].some((s) => siteToLaunch.get(s).size > 1);
    if (urls.size === 1 && !multiLaunch) chosen.set(n, [...ss][0]);
    else ambiguous.push({ launchNumber: n, sites: [...ss].map((s) => s.label) });
  }
  for (const [n, label] of Object.entries(siteMap)) {
    const s = usable.find((x) => x.label === label);
    if (s) chosen.set(Number(n), s);
  }
  for (const a of Object.values(apps)) {
    const s = chosen.get(a.launchNumber);
    if (!s) continue;
    a.siteUrl = s.url.replace(/\/+$/, '');
    a.previewUrl = typeof s.previewHash === 'string' && /^[0-9a-f]{16,}$/i.test(s.previewHash)
      ? `${API}/artifacts/${s.previewHash}` : null;
  }
  const used = new Set(chosen.values());
  const unmatchedSites = usable.filter((s) => !used.has(s)).map((s) => s.label || s.url);
  return { matched: chosen.size, ambiguous, unmatchedSites, usableSites: usable.length, totalSites: sites.length };
}

// ---------------------------------------------------------------- ABIs

// Sourcify returns {status, files:[{name, path, content}]}; the ABI is metadata.json output.abi.
export function abiFromSourcify(body) {
  if (body && Array.isArray(body.abi)) return body.abi; // v2 /contract/1/<addr>?fields=abi
  const files = body && Array.isArray(body.files) ? body.files : Array.isArray(body) ? body : null;
  if (!files) return null;
  const meta = files.find((f) => f && f.name === 'metadata.json') || files.find((f) => /metadata\.json$/.test(f?.path || ''));
  if (!meta) return null;
  try {
    const m = typeof meta.content === 'string' ? JSON.parse(meta.content) : meta.content;
    const abi = m && m.output && m.output.abi;
    return Array.isArray(abi) ? abi : null;
  } catch { return null; }
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// Returns {abis, missing:[addr], failed:[addr], unchecked:[addr]}.
// Sourcify verified metadata does not change, so an address with a prior ABI is reused, not
// refetched (refetch: true forces it). Sourcify rate-limits bulk lookups (HTTP 429, "wait 60
// seconds"), so lookups run one at a time, wait on 429 and stop at a time budget; addresses
// not reached are reported as unchecked and stay visible as apps without events.
export async function fetchAbis(addresses, fetchJson, prior = {}, opts = {}) {
  const { refetch = false, budgetMs = Infinity, concurrency = 1, now = Date.now } = opts;
  const abis = {};
  const missing = [];
  const failed = [];
  const unchecked = [];
  const start = now();
  await pool(addresses, concurrency, async (addr) => {
    if (!refetch && Array.isArray(prior[addr])) { abis[addr] = prior[addr]; return; }
    if (now() - start > budgetMs) { unchecked.push(addr); return; }
    try {
      const body = await fetchJson(SOURCIFY + addr + SOURCIFY_QUERY, { allow404: true });
      const abi = body ? abiFromSourcify(body) : null;
      if (abi) abis[addr] = abi; else missing.push(addr);
    } catch {
      if (Array.isArray(prior[addr])) abis[addr] = prior[addr];
      else failed.push(addr);
    }
  });
  return { abis, missing: missing.sort(), failed: failed.sort(), unchecked: unchecked.sort() };
}

// ---------------------------------------------------------------- block times

export async function fetchBlockTimes(blocks, rpcCall) {
  const times = {};
  const list = [...new Set(blocks.filter((b) => Number.isInteger(b)))];
  for (let i = 0; i < list.length; i += 50) {
    const chunk = list.slice(i, i + 50);
    const res = await rpcCall(chunk.map((b, j) => ({ jsonrpc: '2.0', id: j, method: 'eth_getBlockByNumber', params: ['0x' + b.toString(16), false] })));
    for (const r of Array.isArray(res) ? res : []) {
      const b = chunk[r.id];
      if (b != null && r.result && r.result.timestamp) times[b] = parseInt(r.result.timestamp, 16);
    }
  }
  return times;
}

// ---------------------------------------------------------------- merge with prior

// Keeps reviewed text and site overrides from the previous apps.json; fills prior good values
// where this refresh found none. Never removes an app that the prior file had unless the
// launch API positively returned its launch as not live / not chain 1.
export function mergePrior(apps, prior, { knownLaunchNumbers = new Set() } = {}) {
  for (const [addr, old] of Object.entries(prior || {})) {
    const cur = apps[addr];
    if (!cur) {
      if (!knownLaunchNumbers.has(old.launchNumber)) apps[addr] = old;
      continue;
    }
    if (old.description) cur.description = old.description;
    if (old.templates && typeof old.templates === 'object') cur.templates = { ...cur.templates, ...old.templates };
    if (old.siteOverride && old.siteUrl) { cur.siteUrl = old.siteUrl; cur.siteOverride = true; if (old.previewUrl) cur.previewUrl = old.previewUrl; }
    for (const k of ['siteUrl', 'previewUrl', 'launchTime', 'launchBlock', 'launchTx', 'name']) {
      if (cur[k] == null && old[k] != null) cur[k] = old[k];
    }
  }
  return apps;
}

export function eventNames(abi) {
  return new Set((abi || []).filter((x) => x && x.type === 'event').map((x) => x.name));
}

export function applyReviewed(apps, abis) {
  for (const [addr, a] of Object.entries(apps)) {
    const key = norm(a.launchSlug) || norm(a.name);
    // Maker only for apps named exactly changeme / fivewords; no other maker is guessed.
    const hit = Object.entries(MAKERS).find(([k]) => norm(a.name) === k);
    a.maker = hit ? hit[1] : null;
    const rev = REVIEWED[norm(a.name)] || REVIEWED[key];
    if (!rev) continue;
    const ev = eventNames(abis[addr]);
    for (const [name, t] of Object.entries(rev.templates || {})) {
      if (ev.has(name) && !a.templates[name]) a.templates[name] = t;
    }
  }
}

// ---------------------------------------------------------------- build

export async function build({ fetchJson, rpcCall, priorApps = {}, priorAbis = {}, abiOptions = {}, written = null }) {
  const report = { builtAt: new Date().toISOString(), unavailable: [] };
  const { launches, pages, duplicates } = await fetchLaunches(fetchJson);
  report.launchPages = pages;
  report.launchesFetched = launches.length;
  report.duplicateLaunches = duplicates;
  const { apps, skipped, duplicateContracts } = launchesToApps(launches);
  report.skipped = skipped;
  report.duplicateContracts = duplicateContracts;
  report.launchesKept = new Set(Object.values(apps).map((a) => a.launchNumber)).size;
  report.contracts = Object.keys(apps).length;

  let sites = [];
  try {
    const body = await fetchJson(`${API}/sites`);
    sites = Array.isArray(body) ? body : body.sites || [];
    report.sitesTotalReported = body.total ?? null;
  } catch (e) { report.unavailable.push(`sites: ${e.message}`); }
  report.sites = joinSites(apps, sites);

  try {
    const times = await fetchBlockTimes(Object.values(apps).map((a) => a.launchBlock), rpcCall);
    for (const a of Object.values(apps)) if (a.launchBlock != null && times[a.launchBlock] != null) a.launchTime = times[a.launchBlock];
  } catch (e) { report.unavailable.push(`block times: ${e.message}`); }

  const { abis, missing, failed, unchecked } = await fetchAbis(Object.keys(apps), fetchJson, priorAbis, abiOptions);
  report.abis = { found: Object.keys(abis).length, missing, failed, unchecked };
  if (failed.length) report.unavailable.push(`sourcify failed for ${failed.length} contracts`);
  if (unchecked.length) report.unavailable.push(`sourcify not reached within the time budget for ${unchecked.length} contracts`);

  const known = new Set(launches.map((l) => Number(l.launchNumber)));
  mergePrior(apps, priorApps, { knownLaunchNumbers: known });
  for (const addr of Object.keys(apps)) if (!abis[addr] && Array.isArray(priorAbis[addr])) abis[addr] = priorAbis[addr];
  applyReviewed(apps, abis);
  report.writtenApplied = applyWritten(apps, written);
  return { apps: sortApps(apps), abis: sortKeys(abis), report };
}

function sortApps(apps) {
  const out = {};
  for (const k of Object.keys(apps).sort((a, b) => (apps[b].launchNumber ?? 0) - (apps[a].launchNumber ?? 0) || a.localeCompare(b))) out[k] = apps[k];
  return out;
}
function sortKeys(o) { const out = {}; for (const k of Object.keys(o).sort()) out[k] = o[k]; return out; }

// ---------------------------------------------------------------- IO

export function makeFetchJson(fetchImpl = fetch, { retries = 2, timeoutMs = 30000, rateLimitWaitMs = 61000 } = {}) {
  return async (url, { allow404 = false } = {}) => {
    let last;
    for (let i = 0; i <= retries; i++) {
      try {
        const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
        if (allow404 && r.status === 404) return null;
        if (r.status === 429) {
          last = new Error(`HTTP 429 ${url}`);
          await new Promise((res) => setTimeout(res, rateLimitWaitMs));
          continue;
        }
        if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
        return await r.json();
      } catch (e) { last = e; await new Promise((res) => setTimeout(res, 500 * (i + 1))); }
    }
    throw last;
  };
}

export function makeRpc(fetchImpl = fetch, url = RPC) {
  return async (payload) => {
    const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`RPC HTTP ${r.status}`);
    return r.json();
  };
}

export function catalogueCounts(apps, written, applied) {
  const v = Object.values(apps);
  return {
    contracts: v.length,
    launches: new Set(v.map((a) => a.launchNumber)).size,
    contractsWithSite: v.filter((a) => a.siteUrl).length,
    sites: new Set(v.map((a) => a.siteUrl).filter(Boolean)).size,
    reviewedApps: applied ?? Object.keys(written || {}).length,
    described: v.filter((a) => a.description).length,
  };
}

async function readJson(p) {
  try { return JSON.parse(await fs.readFile(p, 'utf8')); } catch { return {}; }
}

async function main() {
  const dry = process.argv.includes('--dry');
  const priorApps = await readJson(APPS_PATH);
  const priorAbis = await readJson(ABIS_PATH);
  const written = await readJson(WRITTEN_PATH);
  if (process.argv.includes('--overlay')) {
    // Offline: reapply reviewed text and written.json to the committed apps.json only.
    applyReviewed(priorApps, priorAbis);
    const n = applyWritten(priorApps, written);
    if (!dry) await fs.writeFile(APPS_PATH, JSON.stringify(priorApps, null, 2) + '\n');
    console.log(JSON.stringify(catalogueCounts(priorApps, written, n), null, 2));
    return;
  }
  let result;
  try {
    const budgetArg = process.argv.find((a) => a.startsWith('--abi-budget='));
    const abiOptions = {
      refetch: process.argv.includes('--refetch-abis'),
      budgetMs: budgetArg ? Number(budgetArg.split('=')[1]) * 1000 : Infinity,
    };
    result = await build({ fetchJson: makeFetchJson(), rpcCall: makeRpc(), priorApps, priorAbis, abiOptions, written });
  } catch (e) {
    // Failed refresh: the prior apps.json / abis.json stay as they are.
    console.error(`catalogue: refresh failed, kept prior files: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  if (!dry) {
    await fs.mkdir(path.dirname(APPS_PATH), { recursive: true });
    await fs.writeFile(APPS_PATH, JSON.stringify(result.apps, null, 2) + '\n');
    await fs.writeFile(ABIS_PATH, JSON.stringify(result.abis) + '\n');
  }
  console.log(JSON.stringify(result.report, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
