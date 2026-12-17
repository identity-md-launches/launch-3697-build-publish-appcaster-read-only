// New apps, read live: GET https://api.imd.fun/launches?limit=50 (public), after the first rows are on screen.
// A launch newer than the build's newest one, of a kind and chain the build already lists, with status "live", joins
// the apps as one entry per contract (name, contract, source link, launch number, date). No description and no maker
// until a build adds them. At most LIVE_MAX launches, newest first; a failed read is skipped silently (the next visit
// tries again). A later build that knows the launch lists it itself: a launch the build has is never added twice.
export const LAUNCHES_URL = 'https://api.imd.fun/launches?limit=50';
export const LIVE_MAX = 20;
const ADDR = /^0x[0-9a-f]{40}$/;
const TXH = /^0x[0-9a-f]{64}$/;
const lc = (x) => String(x ?? '').toLowerCase();
const num = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const plainText = (s) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80);

/** What the build lists: its kinds, its chain (1) and its newest launch number. */
export function builtScope(apps) {
  const vs = Object.values(apps || {}).filter((a) => a && typeof a === 'object');
  return { kinds: new Set(vs.map((a) => a.kind).filter(Boolean)), newest: Math.max(0, ...vs.map((a) => num(a.launchNumber) ?? 0)), chainId: 1 };
}

/** The live launches the build does not have, as app entries keyed by contract (pure). */
export function liveAppEntries(launches, apps) {
  const scope = builtScope(apps);
  const known = new Set(Object.keys(apps || {}).map(lc));
  const list = (Array.isArray(launches) ? launches : [])
    .filter((l) => l && l.status === 'live' && Number(l.chainId) === scope.chainId && scope.kinds.has(l.kind) && (num(l.launchNumber) ?? 0) > scope.newest)
    .sort((a, b) => (num(b.launchNumber) ?? 0) - (num(a.launchNumber) ?? 0))
    .slice(0, LIVE_MAX);
  const out = {};
  let launchesFound = 0;
  for (const l of list) {
    const arts = (Array.isArray(l.artifacts) ? l.artifacts : []).filter((x) => x && ADDR.test(lc(x.address)));
    if (!arts.length || arts.some((x) => known.has(lc(x.address)))) continue;
    launchesFound++;
    const time = Math.floor(Date.parse(l.updatedAt || l.createdAt) / 1000) || null;
    const repo = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(String(l.sourceRepoUrl || '')) ? l.sourceRepoUrl : null;
    for (const x of arts) {
      out[lc(x.address)] = {
        name: plainText(x.name) || `launch ${l.launchNumber}`, launchNumber: num(l.launchNumber), launchId: String(l.id || ''),
        kind: l.kind, launchBlock: num(x.blockNumber), launchTime: time,
        launchTx: TXH.test(lc(x.txHash)) ? lc(x.txHash) : null, sourceRepoUrl: repo, sourceCommit: l.sourceCommit || null,
        siteUrl: null, previewUrl: null, description: null, maker: null, liveFound: 1,
      };
    }
  }
  return { apps: out, launches: launchesFound };
}

let FOUND = { apps: {}, launches: 0 };
const merged = new WeakMap();
/** The apps with the live-found ones added (the same object back when there are none; one copy per apps object). */
export function withLiveApps(apps) {
  if (!apps || typeof apps !== 'object' || !FOUND.launches) return apps;
  if (apps.__live) return apps;
  let m = merged.get(apps);
  if (!m) {
    m = { ...apps };
    for (const [k, v] of Object.entries(FOUND.apps)) if (!m[k]) m[k] = v;
    Object.defineProperty(m, '__live', { value: true, enumerable: false });
    merged.set(apps, m);
  }
  return m;
}
export const liveAppCount = () => FOUND.launches;

/** One read of the launches list; failures are silent. Resolves to the number of launches found. */
export async function readLiveApps(apps, fetchImpl = globalThis.fetch) {
  try {
    if (typeof fetchImpl !== 'function') return 0;
    const r = await fetchImpl(LAUNCHES_URL);
    if (!r.ok) return 0;
    const d = await r.json();
    FOUND = liveAppEntries(d?.launches, apps);
    return FOUND.launches;
  } catch { return 0; }
}
export function resetLiveApps() { FOUND = { apps: {}, launches: 0 }; }

/** "apps and sites found since the last build: 3" (null when nothing was found). */
export function liveFoundText(apps, sites) {
  const n = (Number(apps) || 0) + (Number(sites) || 0);
  return n > 0 ? `apps and sites found since the last build: ${n}` : null;
}

// ---------------------------------------------------------------------------------------------------------------
// The activity of a live-found app, read after its entry is on screen.
// 1. Its event format from Sourcify: GET https://sourcify.dev/server/v2/contract/1/{address}?fields=abi. Only the
//    address is sent. The answer (its events, or "not there" on a 404) is kept in IndexedDB ("appcaster-abi" /
//    "abi"), so a return visit asks again only for a 404 older than a day. A failed read is not kept: the next visit
//    asks again.
// 2. Its logs from the node (eth_getLogs, from its launch block, at most LOG_SPAN blocks back), then the sender of
//    each transaction (eth_getTransactionByHash, at most MAX_SENDERS).
// 3. Rows in plain words, from the event's own name: "{who} · ornament hung · {app}", the same event by the same
//    wallet on the same UTC day folded into one row with "×3". No argument of an event is ever shown, so no amount,
//    price or balance. Without a format: one quiet row per day, "{app} · 4 transactions today".
// The rows join state.swarmRows (ids "la:…"), so the feed's "N new" bar and its in-place updates treat them as the
// live sites rows. An app the build knows is never live-found, so its normal rows replace all of this.
export const SOURCIFY = 'https://sourcify.dev/server/v2/contract/1/';
export const LOG_SPAN = 50400; // about a week of blocks
export const LOG_CHUNK = 5000;
export const MAX_SENDERS = 60;
export const NONE_TTL = 86400 * 1000;

/** "OrnamentHung" → "ornament hung"; "NFTMinted" → "nft minted"; "token_burned" → "token burned". */
export function eventWords(name) {
  return String(name ?? '').replace(/[^A-Za-z0-9_]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/_+/g, ' ').trim().toLowerCase().slice(0, 48);
}

/** The ABI's events only (name, inputs, anonymous), as kept in IndexedDB. */
export function abiEvents(abi) {
  return (Array.isArray(abi) ? abi : []).filter((x) => x && x.type === 'event' && typeof x.name === 'string' && !x.anonymous)
    .map((x) => ({ type: 'event', name: x.name, inputs: Array.isArray(x.inputs) ? x.inputs.map(slimParam) : [] }));
}
function slimParam(p) { return { type: String(p?.type || ''), ...(Array.isArray(p?.components) ? { components: p.components.map(slimParam) } : {}) }; }

/** One IndexedDB record per address in "appcaster-abi" / "abi"; never throws, null when unavailable. */
export function abiStore(win = globalThis) {
  const run = (mode, fn) => new Promise((res) => {
    try {
      const open = win?.indexedDB?.open?.('appcaster-abi', 1);
      if (!open) return res(null);
      open.onupgradeneeded = () => { try { open.result.createObjectStore('abi'); } catch { /* exists */ } };
      open.onerror = () => res(null);
      open.onsuccess = () => {
        try {
          const db = open.result; const st = db.transaction('abi', mode).objectStore('abi');
          const r = fn(st);
          r.onsuccess = () => { res(r.result ?? null); db.close(); };
          r.onerror = () => { res(null); db.close(); };
        } catch { res(null); }
      };
    } catch { res(null); }
  });
  return { get: (k) => run('readonly', (st) => st.get(k)), put: (k, v) => run('readwrite', (st) => st.put(v, k)) };
}

/**
 * The event format of one contract: { events: [...] }, { none: true } on a 404, or null when the read failed.
 * The cache answers first; only the address goes to Sourcify.
 */
export async function contractEvents(address, { fetch: f = globalThis.fetch, store = null, now = Date.now() } = {}) {
  const a = lc(address);
  if (!ADDR.test(a)) return null;
  const kept = store ? await store.get(a).catch(() => null) : null;
  if (kept && Array.isArray(kept.events)) return { events: kept.events };
  if (kept && kept.none && now - (Number(kept.at) || 0) < NONE_TTL) return { none: true };
  try {
    const r = await f(`${SOURCIFY}${a}?fields=abi`, { referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (r.status === 404) { await store?.put(a, { none: true, at: now }); return { none: true }; }
    if (!r.ok) return null;
    const d = await r.json();
    if (!Array.isArray(d?.abi)) return null;
    const events = abiEvents(d.abi);
    await store?.put(a, { events, at: now });
    return { events };
  } catch { return null; }
}

const hexNum = (x) => { const n = typeof x === 'string' ? parseInt(x, 16) : Number(x); return Number.isFinite(n) ? n : null; };
const utcDay = (t) => Math.floor(t / 86400);

/**
 * The rows of the live-found apps' activity (pure).
 * logs: raw eth_getLogs entries; formats: address → { topics: Map(topic0 → event name) } or { none: true };
 * senders: Map(tx → from); timeOf(log) → unix seconds; apps: the live-found entries (for their names); now: seconds.
 */
export function activityRows(logs, { formats = {}, senders = new Map(), timeOf, apps = {}, now = Math.floor(Date.now() / 1000) } = {}) {
  const rows = new Map();
  const txSeen = new Set();
  for (const log of Array.isArray(logs) ? logs : []) {
    if (!log || log.removed) continue;
    const app = lc(log.address); const fmt = formats[app]; const tx = lc(log.transactionHash);
    if (!fmt || !apps[app] || !TXH.test(tx)) continue;
    const t = timeOf(log);
    if (!Number.isFinite(t)) continue;
    const day = utcDay(t);
    if (fmt.none) {
      // one quiet row per app and day: the transactions that logged something
      const id = `la:${app}:txs:${day}`;
      const k = `${id}:${tx}`;
      if (txSeen.has(k)) continue; txSeen.add(k);
      const r = rows.get(id) || { id, k: 'txs', live: true, la: app, n: 0, t, day };
      r.n++; if (t > r.t) r.t = t; rows.set(id, r);
      continue;
    }
    const name = fmt.topics?.get?.(lc(log.topics?.[0]));
    const who = senders.get(tx);
    if (!name || !who || !ADDR.test(who)) continue;
    const what = eventWords(name);
    if (!what) continue;
    const id = `la:${app}:${what.replace(/ /g, '-')}:${who}:${day}`;
    const k = `${id}:${tx}:${hexNum(log.logIndex)}`;
    if (txSeen.has(k)) continue; txSeen.add(k);
    const r = rows.get(id) || { id, k: 'act', live: true, la: app, who, what, n: 0, t, tx, day };
    r.n++; if (t >= r.t) { r.t = t; r.tx = tx; }
    rows.set(id, r);
  }
  void now;
  return [...rows.values()].sort((a, b) => b.t - a.t);
}

/** "{app} · 4 transactions today" (or "… on dec 15" for an earlier day). */
export function txsWords(n, t, now = Math.floor(Date.now() / 1000)) {
  const d = utcDay(t); const today = utcDay(now);
  const when = d === today ? 'today' : d === today - 1 ? 'yesterday'
    : `on ${new Date(d * 86400 * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toLowerCase()}`;
  return ` · ${n} ${n === 1 ? 'transaction' : 'transactions'} ${when}`;
}

let ACT = [];
export const liveActivity = () => ACT;
/** The rows with this read's activity in place of the last one's (the same id keeps its place and updates in it). */
export function withActivity(rows, act) {
  const base = (Array.isArray(rows) ? rows : []).filter((r) => !(r && typeof r.id === 'string' && r.id.startsWith('la:')));
  return [...base, ...(Array.isArray(act) ? act : [])];
}

/**
 * Reads the live-found apps' activity once. Never throws; a read that fails is skipped (the next visit asks again).
 * opts: fetch, rpc (method, params) → Promise, store (abiStore()), topicOf(event) → topic0, now (seconds).
 */
export async function readLiveActivity(opts = {}) {
  try {
    const apps = FOUND.apps; const addrs = Object.keys(apps);
    if (!addrs.length || typeof opts.rpc !== 'function' || typeof opts.topicOf !== 'function') return ACT;
    const formats = {};
    for (const a of addrs) {
      const got = await contractEvents(a, { fetch: opts.fetch || globalThis.fetch, store: opts.store || null });
      if (!got) continue; // not read: this app shows no activity until the next visit
      if (got.none) { formats[a] = { none: true }; continue; }
      const topics = new Map();
      for (const ev of got.events) { try { topics.set(lc(opts.topicOf(ev)), ev.name); } catch { /* an odd type: that event is left out */ } }
      formats[a] = { topics };
    }
    const asked = addrs.filter((a) => formats[a]);
    if (!asked.length) return ACT;
    const head = await opts.rpc('eth_getBlockByNumber', ['latest', false]);
    const latest = hexNum(head?.number); const latestT = hexNum(head?.timestamp);
    if (latest == null || latestT == null) return ACT;
    const born = Math.min(...asked.map((a) => num(apps[a].launchBlock) ?? latest));
    const from = Math.max(born, latest - LOG_SPAN);
    const logs = [];
    for (let to = latest; to >= from; to -= LOG_CHUNK) {
      const lo = Math.max(from, to - LOG_CHUNK + 1);
      const part = await opts.rpc('eth_getLogs', [{ address: asked, fromBlock: `0x${lo.toString(16)}`, toBlock: `0x${to.toString(16)}` }]);
      if (Array.isArray(part)) logs.push(...part);
    }
    const timeOf = (l) => hexNum(l.blockTimestamp) ?? (latestT - (latest - (hexNum(l.blockNumber) ?? latest)) * 12);
    // the senders of the newest transactions of the apps with a format
    const want = [...new Set(logs.filter((l) => formats[lc(l.address)]?.topics).sort((x, y) => (hexNum(y.blockNumber) ?? 0) - (hexNum(x.blockNumber) ?? 0))
      .map((l) => lc(l.transactionHash)).filter((t) => TXH.test(t)))].slice(0, MAX_SENDERS);
    const senders = new Map();
    for (let i = 0; i < want.length; i += 6) {
      await Promise.all(want.slice(i, i + 6).map(async (t) => {
        const tx = await opts.rpc('eth_getTransactionByHash', [t]).catch(() => null);
        if (tx && ADDR.test(lc(tx.from))) senders.set(t, lc(tx.from));
      }));
    }
    ACT = activityRows(logs, { formats, senders, timeOf, apps, now: opts.now });
    return ACT;
  } catch { return ACT; }
}
export function resetLiveActivity() { ACT = []; }
