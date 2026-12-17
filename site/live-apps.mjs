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
