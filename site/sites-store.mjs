// The sites catalogue (data/sites.json, built) and the sites named after the build (one live
// GET https://api.imd.fun/sites), merged into one list that the apps page, a site's page and the
// feed all read. No DOM here.

import { markHidden } from './site-hide.mjs';

let base = null;        // the built catalogue once read: {sites: [...], ...}
let failed = false;     // the last read of data/sites.json failed
let flight = null;
let live = new Map();   // host -> {host, url, name, versions: [[job, at, 0, title?]], shot}
// job id -> title (plain text) of a version read live: the job's public record (GET https://api.imd.fun/jobs/{id}, its objective)
const TITLES = new Map();
/** Remember a live version's job title (whitespace collapsed, at most 120 characters, plain text). */
export function setJobTitle(id, t) {
  const s = Array.from(String(t ?? '').replace(/\s+/g, ' ').trim()).slice(0, 120).join('');
  if (id && s) TITLES.set(String(id), s);
}
/** The live versions whose job title is not known yet (newest first). */
export function untitledLiveJobs() {
  return [...live.values()].flatMap((l) => l.versions).filter((v) => v[0] && !TITLES.has(v[0])).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map((v) => v[0]);
}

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
  for (const [id, t] of Object.entries(meta.titles || {})) setJobTitle(id, t);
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
  for (const [h, { head, list }] of fresh) {
    const vs = list.map((x) => { const v = [x.jobId, Math.floor(Date.parse(x.namedAt || x.createdAt) / 1000) || null, 0]; if (TITLES.has(x.jobId)) v.push(TITLES.get(x.jobId)); return v; }).sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
    const name = known.get(h) || head.label || h.split('.')[0];
    const shot = /^[0-9a-f]{64}$/.test(head.previewHash || '') ? head.previewHash : null;
    live.set(h, { host: h, url: `https://${h}`, name, versions: vs, shot });
    const b0 = builtOf(h);
    const base = { host: h, name, url: `https://${h}`, ...(b0.icon ? { icon: b0.icon } : {}) };
    let ups = vs;
    if (!known.has(h)) {
      // the first publication (no screenshot in the feed: the full one loads only on the site's page)
      // its preview (the same artifact the site page shows) as the publication's large screenshot; none: a letter tile
      const pv = shot ? `https://api.imd.fun/artifacts/${shot}` : null;
      out.push({ ...base, id: `new:${h}`, k: 'new', t: vs[0][1], maker: null, thumb: pv, job: vs[0][0], n: 1 });
      ups = vs.slice(1);
    }
    const byDay = new Map();
    for (const v of ups) { const d = Math.floor((v[1] || 0) / DAY); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(v); }
    for (const [d, ds] of byDay) {
      const id = `upd:${h}:${d}`; const last = ds[ds.length - 1];
      const i = out.findIndex((r) => r.id === id);
      if (i >= 0) {
        const r = out[i];
        // the day's titles: the built ones, then each live job's own (lj keeps the live jobs, so titles read later are added)
        const bjt = Array.isArray(r.bjt) ? r.bjt : (Array.isArray(r.jt) ? r.jt : []);
        const lj = [...(Array.isArray(r.lj) ? r.lj : []), ...ds.map((v) => v[0])];
        out[i] = { ...r, n: r.n > 0 ? r.n + ds.length : 0, t: Math.max(r.t ?? 0, last[1] ?? 0), job: last[0], icon: r.icon || base.icon, thumb: r.thumb || b0.thumb, bjt, lj, jt: dayTitles(bjt, lj) };
        if (!out[i].icon) delete out[i].icon;
      } else { const lj = ds.map((v) => v[0]); out.push({ ...base, id, k: 'upd', t: last[1], n: ds.length, thumb: b0.thumb, job: last[0], bjt: [], lj, jt: dayTitles([], lj) }); }
    }
  }
  // one visibility for the "new sites" box and Apps → Sites: the hide rule over the built and live sites
  // together, ranked by version count (then newest), worked out again after every live merge
  const hidden = mergedHidden(meta.known || []);
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    if (!r || r.k !== 'new' || !r.host || !hidden.has(r.host)) continue;
    const hide = hidden.get(r.host);
    if (!!r.hide !== hide) { out[i] = { ...r }; if (hide) out[i].hide = 1; else delete out[i].hide; }
  }
  if (fresh.size) changed();
  return out.sort((a, b) => (b.t ?? 0) - (a.t ?? 0));
}

/**
 * host -> hidden, from markHidden over every site: the built ones (meta.known: [host, name, versions, last])
 * with the versions read live added, and the sites only the live read knows. The merged catalogue
 * (sitesList) runs the same rule over the same sites, so both surfaces hide the same ones.
 */
export function mergedHidden(knownList) {
  const all = new Map();
  for (const k of knownList || []) {
    if (!Array.isArray(k) || !k[0]) continue;
    all.set(k[0], { host: k[0], name: k[1], n: Number(k[2]) || 1, last: Number(k[3]) || 0 });
  }
  for (const l of live.values()) {
    const b = all.get(l.host);
    const last = Math.max(...l.versions.map((v) => v[1] ?? 0), 0);
    if (b) all.set(l.host, { ...b, n: b.n + l.versions.length, last: Math.max(b.last, last) });
    else all.set(l.host, { host: l.host, name: l.name, n: l.versions.length, last });
  }
  return new Map(markHidden([...all.values()]).map((s) => [s.host, !!s.hide]));
}

const dayTitles = (bjt, lj) => [...bjt, ...lj.map((j) => TITLES.get(j)).filter(Boolean)];
/**
 * Job titles read after the live merge: each live version keeps its title (the site page's
 * "{date} · {job title}") and each update row its day's titles again. Returns the rows (new objects where changed).
 */
export function applyJobTitles(rows) {
  let touched = false;
  for (const l of live.values()) {
    l.versions = l.versions.map((v) => { if (v[3] || !TITLES.has(v[0])) return v; touched = true; return [v[0], v[1], v[2], TITLES.get(v[0])]; });
  }
  const out = (rows || []).map((r) => {
    if (!r || !Array.isArray(r.lj) || !r.lj.length) return r;
    const jt = dayTitles(Array.isArray(r.bjt) ? r.bjt : [], r.lj);
    if (Array.isArray(r.jt) && r.jt.length === jt.length && r.jt.every((t, i) => t === jt[i])) return r;
    touched = true;
    return { ...r, jt };
  });
  if (touched) changed();
  return out;
}

/** For tests. */
export function resetSites() { base = null; failed = false; flight = null; live = new Map(); merged = null; TITLES.clear(); }
