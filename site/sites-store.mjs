// The sites catalogue (data/sites.json, built) and the sites named after the build (one live
// GET https://api.imd.fun/sites), merged into one list that the apps page, a site's page and the
// feed all read. No DOM here.

import { markHidden } from './site-hide.mjs';
import { orderNames, replacedHosts, pageTitle } from './site-link.mjs';

const LINKS = new Map(); // site host -> the app (lead contract) it belongs to, found after the build
const WAS = new Map(); // older site host -> the host of the site that replaced it
const PAGE_NAMES = new Map(); // site host -> its page title
// live site host -> what its job records and files said: {addrs, hosts, files, payer}. Kept apart from the
// titles, so a site read before its app (or before the site it replaces) is linked once that turns up (relinkLive)
const EVID = new Map();
/** The newest address a site went on under (old -> newer -> newest), or the host itself. */
export function wasOf(h) { const seen = new Set(); let c = h; while (WAS.has(c) && !seen.has(c)) { seen.add(c); c = WAS.get(c); } return c; }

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
  // a site that turned out to be an app's leaves the list; a replaced one goes on under its new address
  const moved = base.sites.filter((s) => !LINKS.has(s.host)).map((s) => (WAS.has(s.host) ? { ...s, host: wasOf(s.host), url: `https://${wasOf(s.host)}`, name: PAGE_NAMES.get(wasOf(s.host)) || s.name, was: [...(s.was || []), s.host] } : s));
  // the live sites under their newest address: a replaced live site's versions join the site that replaced it
  const byHead = new Map();
  for (const l of live.values()) {
    const hd = wasOf(l.host);
    if (l.app || LINKS.has(l.host) || LINKS.has(hd)) continue;
    const o = byHead.get(hd);
    if (!o) { byHead.set(hd, { ...l, host: hd, url: `https://${hd}`, name: hd === l.host ? l.name : live.get(hd)?.name || l.name, was: hd === l.host ? [] : [l.host] }); continue; }
    o.versions = [...o.versions, ...l.versions];
    if (hd === l.host) { o.name = l.name; o.shot = l.shot || o.shot; } else { o.was = [...o.was, l.host]; o.shot = o.shot || l.shot; }
  }
  const out = moved.map((s) => {
    const l = byHead.get(s.host);
    if (!l) return s;
    const have = new Set(s.versions.map((v) => v[0]));
    const add = l.versions.filter((v) => !have.has(v[0]));
    if (!add.length) return s;
    const versions = [...s.versions, ...add].sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
    return { ...s, versions, n: s.n + add.length, last: Math.max(s.last ?? 0, ...add.map((v) => v[1] ?? 0)), shot: l.shot || s.shot, thumb: l.shot && l.shot !== s.shot ? null : s.thumb };
  });
  const known = new Set(moved.map((s) => s.host));
  for (const l of byHead.values()) {
    if (known.has(l.host)) continue;
    const vs = [...l.versions].sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
    out.push({ host: l.host, url: l.url, name: PAGE_NAMES.get(l.host) || l.name, maker: null, by: null, first: vs[0]?.[1] ?? null, last: vs[vs.length - 1]?.[1] ?? null,
      n: vs.length, walked: true, versions: vs, thumb: null, shot: l.shot, live: true, ...(l.was.length ? { was: l.was } : {}) });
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
  const appOf = (h) => LINKS.get(h) || meta.siteApps?.[h] || null;
  for (const [a, b] of Object.entries(meta.was || {})) if (!WAS.has(a)) WAS.set(a, b);
  const known = new Map((meta.known || []).map((k) => [k[0], k[1]]));
  const buildBlock = Number(meta.buildBlock) || 0;
  for (const [id, t] of Object.entries(meta.titles || {})) setJobTitle(id, t);
  const fresh = new Map(); // head host -> rows newer than the build
  for (const x of rows) {
    const head = headOf(x); const h = wasOf(hostOf(head.url));
    if (!h || (appHosts.has(h) && !appOf(h))) continue;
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
    const name = PAGE_NAMES.get(h) || known.get(h) || head.label || h.split('.')[0];
    const app = appOf(h); // an app's site: its rows are the app's updates, and it is no site of its own
    const shot = /^[0-9a-f]{64}$/.test(head.previewHash || '') ? head.previewHash : null;
    live.set(h, { host: h, url: `https://${h}`, name, versions: vs, shot, app });
    const b0 = builtOf(h);
    const base = { host: h, name, url: `https://${h}`, ...(app ? { app } : {}), ...(b0.icon ? { icon: b0.icon } : {}) };
    let ups = vs;
    if (!app && !known.has(h)) {
      // the first publication (no screenshot in the feed: the full one loads only on the site's page)
      // its preview (the same artifact the site page shows) as the publication's large screenshot; none: a letter tile
      const pv = shot ? `https://api.imd.fun/artifacts/${shot}` : null;
      out.push({ ...base, id: `new:${h}`, k: 'new', t: vs[0][1], maker: null, thumb: pv, job: vs[0][0], n: 1, live: 1 });
      ups = vs.slice(1);
    }
    const byDay = new Map();
    for (const v of ups) { const d = Math.floor((v[1] || 0) / DAY); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(v); }
    for (const [d, ds] of byDay) {
      const id = `upd:${app ? `app:${app}` : h}:${d}`; const last = ds[ds.length - 1];
      const i = out.findIndex((r) => r.id === id);
      if (i >= 0) {
        const r = out[i];
        // the day's titles: the built ones, then each live job's own (lj keeps the live jobs, so titles read later are added)
        const bjt = Array.isArray(r.bjt) ? r.bjt : (Array.isArray(r.jt) ? r.jt : []);
        const lj = [...(Array.isArray(r.lj) ? r.lj : []), ...ds.map((v) => v[0])];
        out[i] = { ...r, n: r.n > 0 ? r.n + ds.length : 0, t: Math.max(r.t ?? 0, last[1] ?? 0), job: last[0], icon: r.icon || base.icon, thumb: r.thumb || b0.thumb, bjt, lj, jt: dayTitles(bjt, lj) };
        if (!out[i].icon) delete out[i].icon;
      } else { const lj = ds.map((v) => v[0]); out.push({ ...base, id, k: 'upd', t: last[1], n: ds.length, thumb: b0.thumb, job: last[0], bjt: [], lj, jt: dayTitles([], lj), live: 1 }); }
    }
  }
  // one visibility for the "new sites" box and Apps → Sites: the hide rule over the built and live sites
  // together, ranked by version count (then newest), worked out again after every live merge
  const hidden = mergedHidden(meta.known || []);
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    if (!r || r.k !== 'new' || !r.host || !hidden.has(wasOf(r.host))) continue;
    const hide = hidden.get(wasOf(r.host));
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
    const hd = wasOf(k[0]); const b = all.get(hd); const n = Number(k[2]) || 1; const last = Number(k[3]) || 0;
    if (b) all.set(hd, { ...b, n: b.n + n, last: Math.max(b.last, last) });
    else all.set(hd, { host: hd, name: k[1], n, last });
  }
  for (const l of live.values()) {
    const hd = wasOf(l.host);
    if (l.app || LINKS.has(l.host) || LINKS.has(hd)) continue;
    const b = all.get(hd);
    const last = Math.max(...l.versions.map((v) => v[1] ?? 0), 0);
    if (b) all.set(hd, { ...b, n: b.n + l.versions.length, last: Math.max(b.last, last) });
    else all.set(hd, { host: hd, name: l.name, n: l.versions.length, last });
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

/**
 * The site's own JSON files named in its page and scripts: whole relative paths ending in .json, quoted or built
 * from a base (`${base}imd-deployment.json`); no other site's address, no "..", no `.json()` call. Ones named for a
 * deployment come first, at most two. Only read as text for contract addresses, never run.
 */
export function jsonRefs(texts) {
  const all = [];
  for (const t of texts || []) {
    for (const m of String(t || '').matchAll(/(?<![\w.:/-])(?:\.?\/)?([\w-][\w./-]{0,80}\.json)(?![\w(-])/g)) {
      const p = m[1];
      if (p.includes('..') || p.includes('//') || /^(package|tsconfig|manifest)\.json$/.test(p) || all.includes(p)) continue;
      all.push(p);
      if (all.length >= 40) break;
    }
  }
  return [...all.filter((p) => /deploy/i.test(p)), ...all.filter((p) => !/deploy/i.test(p))].slice(0, 2);
}

/**
 * A live site's job record (GET https://api.imd.fun/jobs/{id}): whose site is it? An order text that names the
 * contract of exactly one known app makes it that app's; else one that names an existing site of the same wallet
 * makes it that site's next version. A site still on its own is asked for its first page, two scripts and two JSON files they name: the
 * page's title is its name, and a known contract in those files links it too. Returns true when files were read.
 */
export async function linkLiveSite(jobId, j, { leadOf, meta = {}, fetch: f = null } = {}) {
  const l = [...live.values()].find((x) => x.versions.some((v) => v[0] === jobId));
  if (!l || !j) return false;
  // what this job says, kept with the site: linked now when it can be, again later when an app or an older site turns up
  const e = EVID.get(l.host) || { addrs: new Set(), hosts: new Set(), files: new Set(), payer: null };
  EVID.set(l.host, e);
  const { addrs, hosts } = orderNames([j.objective, ...(Array.isArray(j.project?.versions) ? j.project.versions.map((v) => v?.objective) : [])]);
  for (const x of addrs) e.addrs.add(x);
  for (const x of hosts) e.hosts.add(x);
  const payer = String(j.paidBy || '').toLowerCase();
  if (/^0x[0-9a-f]{40}$/.test(payer) && !e.payer) e.payer = payer;
  let read = false;
  const cid = typeof j.site?.cid === 'string' && /^[a-zA-Z0-9]{40,80}$/.test(j.site.cid) ? j.site.cid : null;
  if (cid && typeof f === 'function' && !PAGE_NAMES.has(l.host) && !e.scanned && !l.app && !LINKS.has(l.host)) {
    read = true; e.scanned = true;
    const text = async (p) => { try { const r = await f(`https://imd-ipfs.xyz/ipfs/${cid}/${p}`); return r.ok ? await r.text() : ''; } catch { return ''; } };
    const html = await text('index.html');
    const t = pageTitle(html); if (t) PAGE_NAMES.set(l.host, t);
    if (html) {
      // the site's own files: its page and its first two scripts; the contracts they name are kept for later apps too
      const own = [...html.matchAll(/<script[^>]+src=["'](?:\.?\/)?([\w./-]+\.m?js)["']/gi)].map((m) => m[1]).slice(0, 2);
      const scripts = await Promise.all(own.map(text));
      // and the site's own JSON files those name (a deployment manifest such as imd-deployment.json), read as text
      const json = jsonRefs([html, ...scripts]);
      for (const x of orderNames([html, ...scripts, ...(await Promise.all(json.map(text)))]).addrs) e.files.add(x);
    }
  }
  relinkLive({ leadOf, meta });
  return read;
}

/**
 * Every live site's kept evidence against what is known now (leadOf: an address -> the lead contract of a
 * known app, or null): an order text or the site's files naming exactly one known app make it that app's;
 * else an order naming one existing site (built or live) paid for by the same wallet makes it that site's next
 * version. Run after each job record and again after the live read adds apps. Returns true when a link was added.
 */
export function relinkLive({ leadOf, meta = {} } = {}) {
  if (typeof leadOf !== 'function') return false;
  const one = (addrs) => { const s = new Set([...addrs].map((a) => leadOf(a)).filter(Boolean)); return s.size === 1 ? [...s][0] : null; };
  // who paid for each site: the build's makers, then the payers of the live jobs read
  const makers = new Map((meta.known || []).map((k) => [k[0], k[4] || null]));
  for (const [h, e] of EVID) if (e.payer && !makers.get(h)) makers.set(h, e.payer);
  let any = false;
  for (const [h, e] of EVID) {
    const l = live.get(h);
    if (!l || LINKS.has(h)) continue;
    const app = one(e.addrs) || one(e.files);
    if (app) { LINKS.set(h, app); l.app = app; any = true; continue; }
    const old = replacedHosts({ host: h, hosts: [...e.hosts] }, (x) => !!e.payer && makers.get(x) === e.payer && wasOf(x) !== h);
    if (old.length === 1 && old[0] !== h && wasOf(h) !== old[0]) { WAS.set(old[0], h); any = true; }
  }
  if (any) changed();
  return any;
}
/** Feed rows after linking: an app's site reads as the app's update, a replaced site as its new address's, names as page titles. */
export function applyLinks(rows) {
  const out = []; const at = new Map(); let touched = false;
  for (const r of rows || []) {
    let x = r;
    if (r?.host && !r.app) {
      const h = wasOf(r.host); const app = LINKS.get(h) || LINKS.get(r.host); const d = Math.floor((r.t || 0) / DAY);
      const name = PAGE_NAMES.get(h) || r.name;
      if (app) x = { ...r, app, name, k: 'upd', id: `upd:app:${app}:${d}` };
      else if (h !== r.host && r.k !== 'new') x = { ...r, host: h, url: `https://${h}`, name, id: `upd:${h}:${d}` };
      // the replaced site's first publication stays the site's first, under its newest address
      else if (h !== r.host) x = { ...r, host: h, url: `https://${h}`, name, moved: 1 };
      // a site that replaces another at a new address: its publication is that site's update, not a new site
      else if (r.k === 'new' && !r.moved && [...WAS.values()].includes(h)) x = { ...r, name, k: 'upd', id: `upd:${h}:${d}` };
      else if (name !== r.name) x = { ...r, name };
    }
    if (x !== r) touched = true;
    const i = x?.id != null ? at.get(x.id) : undefined;
    if (i !== undefined) {
      const o = out[i]; const both = (k) => [...(o[k] || []), ...(x[k] || [])];
      out[i] = { ...o, n: (o.n || 0) + (x.n || 0), t: Math.max(o.t ?? 0, x.t ?? 0), thumb: o.thumb || x.thumb, jt: both('jt'), ...(o.lj || x.lj ? { lj: both('lj'), bjt: both('bjt') } : {}) };
      continue;
    }
    if (x?.id != null) at.set(x.id, out.length);
    out.push(x);
  }
  if (touched) changed();
  return out;
}

/** For tests. */
export function resetSites() { base = null; failed = false; flight = null; live = new Map(); merged = null; TITLES.clear(); LINKS.clear(); WAS.clear(); PAGE_NAMES.clear(); EVID.clear(); }
