// The sites catalogue (data/sites.json, built) and the sites named after the build (one live
// GET https://api.imd.fun/sites), merged into one list that the apps page, a site's page and the
// feed all read. No DOM here.

import { markHidden, hideReason } from './site-hide.mjs';

let base = null;        // the built catalogue once read: {sites: [...], ...}
let failed = false;     // the last read of data/sites.json failed
let flight = null;
let live = new Map();   // host -> {host, url, name, versions: [[job, at, 0]], shot}
let merged = null;
const listeners = new Set();
export function onSites(fn) { listeners.add(fn); }
const changed = () => { merged = null; for (const f of listeners) { try { f(); } catch { /* a page redraw */ } } };

/** 'loading' | 'error' | 'ready' */
export function sitesState() { return base ? 'ready' : failed ? 'error' : 'loading'; }

/** Read data/sites.json once (again after a failure only through retrySites). */
export function loadSites(fetchImpl = globalThis.fetch) {
  if (base || flight || failed || typeof fetchImpl !== 'function') return flight;
  flight = Promise.resolve().then(() => fetchImpl('./data/sites.json'))
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((d) => { if (!d || !Array.isArray(d.sites)) throw new Error('no sites list'); base = d; })
    .catch(() => { failed = true; })
    .finally(() => { flight = null; changed(); });
  return flight;
}
export function retrySites(fetchImpl = globalThis.fetch) { failed = false; return loadSites(fetchImpl); }

/** The merged catalogue, or null while data/sites.json is not read. */
export function sitesList() {
  if (!base) return null;
  if (merged) return merged;
  const out = base.sites.map((s) => {
    const l = live.get(s.host);
    if (!l) return s;
    const have = new Set(s.versions.map((v) => v[0]));
    const add = l.versions.filter((v) => !have.has(v[0]));
    if (!add.length) return s;
    const versions = [...s.versions, ...add].sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
    return { ...s, versions, n: s.n + add.length, last: Math.max(s.last ?? 0, ...add.map((v) => v[1] ?? 0)), shot: l.shot || s.shot, thumb: l.shot && l.shot !== s.shot ? null : s.thumb };
  });
  const known = new Set(base.sites.map((s) => s.host));
  for (const l of live.values()) {
    if (known.has(l.host)) continue;
    const vs = [...l.versions].sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
    out.push({ host: l.host, url: l.url, name: l.name, maker: null, by: null, first: vs[0]?.[1] ?? null, last: vs[vs.length - 1]?.[1] ?? null,
      n: vs.length, walked: true, versions: vs, thumb: null, shot: l.shot, live: true });
  }
  // the hide rule again over built and live sites together (a live version can lift a hidden site,
  // a live one-version preview is hidden); copies, so the built catalogue keeps its own marks
  merged = { ...base, sites: markHidden(out.map((s) => ({ ...s }))).sort((a, b) => (b.last ?? 0) - (a.last ?? 0)) };
  return merged;
}

const hostOf = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return null; } };
const DAY = 86400;

/**
 * Named rows of GET /sites newer than the build: their supersededBy chains (across host changes, the
 * chain's newest host names the site) become versions in the catalogue and feed rows: one first
 * publication for a site the build did not know, and its updates batched one row per site per day,
 * combined with the built row of the same day. Returns the feed rows to show (built rows replaced
 * where a day gained updates). Pure apart from the catalogue it feeds.
 */
export function addLiveSites(apiRows, meta = {}, builtRows = []) {
  const rows = (apiRows || []).filter((x) => x && x.status === 'named' && x.url && hostOf(x.url));
  const byId = new Map(rows.map((x) => [x.id, x]));
  const headOf = (x) => { const seen = new Set(); let c = x; while (c && c.supersededBy && byId.has(c.supersededBy) && !seen.has(c.id)) { seen.add(c.id); c = byId.get(c.supersededBy); } return c; };
  const appHosts = new Set(meta.appHosts || []);
  const known = new Map((meta.known || []).map((k) => [k[0], k[1]]));
  const buildBlock = Number(meta.buildBlock) || 0;
  const fresh = new Map(); // head host -> rows newer than the build
  for (const x of rows) {
    const head = headOf(x); const h = hostOf(head.url);
    if (!h || appHosts.has(h)) continue;
    if (!(Number(x.blockNumber) > buildBlock)) continue;
    if (!fresh.has(h)) fresh.set(h, { head, list: [] });
    fresh.get(h).list.push(x);
  }
  const out = [...builtRows];
  // what the build knows of a site: its favicon and its newest small screenshot (built rows newest first)
  const builtOf = (h) => {
    const cat = base?.sites?.find((s) => s.host === h) || null;
    const rows = builtRows.filter((r) => r && r.host === h).sort((a, b) => (b.t ?? 0) - (a.t ?? 0));
    const icon = cat?.icon || rows.find((r) => r.icon)?.icon || null;
    const thumb = rows.find((r) => r.thumb)?.thumb || cat?.thumb || [...(cat?.versions || [])].reverse().find((v) => v[2])?.[2] || null;
    return { icon, thumb, n: cat?.n ?? null };
  };
  // the hide rule for a site the build did not know: one version, the same rule as the build's,
  // and a label another site already carries with more versions
  const labels = new Map();
  for (const [host, nm] of known) { const k = String(nm || '').trim().toLowerCase(); if (k) labels.set(k, host); }
  for (const [h, { head, list }] of fresh) {
    const vs = list.map((x) => [x.jobId, Math.floor(Date.parse(x.namedAt || x.createdAt) / 1000) || null, 0]).sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
    const name = known.get(h) || head.label || h.split('.')[0];
    const shot = /^[0-9a-f]{64}$/.test(head.previewHash || '') ? head.previewHash : null;
    live.set(h, { host: h, url: `https://${h}`, name, versions: vs, shot });
    const b0 = builtOf(h);
    const base = { host: h, name, url: `https://${h}`, ...(b0.icon ? { icon: b0.icon } : {}) };
    let ups = vs;
    if (!known.has(h)) {
      // the first publication (no screenshot in the feed: the full one loads only on the site's page)
      const dup = labels.get(String(name).trim().toLowerCase());
      const hide = vs.length === 1 && (hideReason({ name, host: h, n: 1 }) || (dup && dup !== h));
      out.push({ ...base, id: `new:${h}`, k: 'new', t: vs[0][1], maker: null, thumb: null, job: vs[0][0], n: 1, ...(hide ? { hide: 1 } : {}) });
      ups = vs.slice(1);
    }
    const byDay = new Map();
    for (const v of ups) { const d = Math.floor((v[1] || 0) / DAY); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(v); }
    for (const [d, ds] of byDay) {
      const id = `upd:${h}:${d}`; const last = ds[ds.length - 1];
      const i = out.findIndex((r) => r.id === id);
      if (i >= 0) {
        const r = out[i];
        out[i] = { ...r, n: r.n > 0 ? r.n + ds.length : 0, t: Math.max(r.t ?? 0, last[1] ?? 0), job: last[0], icon: r.icon || base.icon, thumb: r.thumb || b0.thumb };
        if (!out[i].icon) delete out[i].icon;
      } else out.push({ ...base, id, k: 'upd', t: last[1], n: ds.length, thumb: b0.thumb, job: last[0] });
    }
  }
  if (fresh.size) changed();
  return out.sort((a, b) => (b.t ?? 0) - (a.t ?? 0));
}

/** For tests. */
export function resetSites() { base = null; failed = false; flight = null; live = new Map(); merged = null; }
