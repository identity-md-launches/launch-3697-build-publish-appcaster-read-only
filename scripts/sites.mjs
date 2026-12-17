// Build-time: hosted sites and other swarm work, read from api.imd.fun and the imd explorer.
//
// 1 sites: GET https://api.imd.fun/sites (newest 100 rows; status "named" kept) and every page of the
//   explorer's /sites list (one row per live site: url, name, update count, newest job, preview hash).
//   Each site's newest job page gives its maker (the "ordered by" wallet) and, through the page's
//   version links, its earlier versions; a version counts when its page shows "Published · Site" or a
//   "Hosted" row for the same host.
// 2 apps and sites: for every launch (site/makers.json), (a) the launch job's project is walked
//   (prev and next version links) and the newest version with a published site gives the app's site;
//   (b) a listed site whose jobId (or any of its versions) is a job of that project is the app's site.
//   (c) a site's own files name contracts of one launch; (d) so does its order text.
//   A site whose order names an existing site of the same maker is a new version of it (one entry).
//   A site linked to an app is not listed again under sites.
// 3 other swarm work: every job of the builders' /ordered pages (site/jobs.json) that is finished and
//   published something that is neither a site nor a contract: pictures and reports. Oracle questions,
//   failed jobs and jobs with no output are left out.
// 4 small screenshots: 320px webp copies (site/media/sites/{hash16}.webp) of the 200 most recently
//   updated sites and of every app site that has a screenshot.
// Writes site/sites.json (build input; scripts/split.mjs groups it into a few data files).
// usage: APPCASTER_CACHE=/some/dir node scripts/sites.mjs   (the cache keeps parsed job pages between runs)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { orderNames, replacedHosts } from '../site/site-link.mjs';

const root = resolve(import.meta.dirname, '..');
const EXPLORER = 'https://explorer.imd.fun';
const API = 'https://api.imd.fun';
const CACHE = process.env.APPCASTER_CACHE || null;
const THUMBS = 200;
const apps = JSON.parse(await readFile(resolve(root, 'site/apps.json'), 'utf8'));
const makers = JSON.parse(await readFile(resolve(root, 'site/makers.json'), 'utf8'));
const jobsFile = JSON.parse(await readFile(resolve(root, 'site/jobs.json'), 'utf8'));
const unescape = (s) => String(s).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
const plain = (s) => unescape(String(s).replace(/<!-- -->/g, '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const host = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return null; } };
const ID = /^[0-9a-f-]{36}$/;

async function get(url, tries = 8) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(40000), headers: { 'user-agent': 'appcaster-build' } });
      if (r.ok) return url.includes('/artifacts/') ? Buffer.from(await r.arrayBuffer()) : await r.text();
      if (r.status === 404) return null;
      // the api and the explorer answer 429/503 with a retry-after when read too fast
      if (r.status === 429 || r.status === 503) { await new Promise((s) => setTimeout(s, 1000 * Math.min(60, Number(r.headers.get('retry-after')) || 2 * (i + 1)))); continue; }
    } catch { /* retry */ }
    await new Promise((s) => setTimeout(s, 1000 * (i + 1)));
  }
  return null;
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

/** One job as data, from api.imd.fun/jobs/{id} (the record the explorer's job page is drawn from):
 * who ordered it (paidBy, the page's "ordered by"), its previous version (parentJobId, the page's
 * "v1 of 3" links), its project head, the site it hosted and the files it published. */
export function jobRecord(j) {
  if (!j || typeof j !== 'object' || !ID.test(j.id || '')) return null;
  const site = j.site && j.site.status === 'named' && j.site.url ? j.site : null;
  const files = (j.media?.files || j.delivery?.media?.files || []).filter((f) => /^[0-9a-f]{64}$/.test(f?.hash || ''));
  const t = Math.floor(Date.parse(j.createdAt) / 1000);
  const first = String(j.objective || '').split(/\n/).map((x) => x.trim()).find(Boolean) || '';
  return {
    id: j.id, template: String(j.template || ''), state: String(j.state || ''),
    orderer: /^0x[0-9a-fA-F]{40}$/.test(j.paidBy || '') ? j.paidBy.toLowerCase() : null,
    at: Number.isFinite(t) ? t : null, prev: ID.test(j.parentJobId || '') ? j.parentJobId : null,
    project: j.project?.id ?? null, head: ID.test(j.project?.head || '') ? j.project.head : null,
    site: site ? { host: host(site.url), url: site.url.replace(/\/+$/, ''), shot: site.previewHash || null, cid: site.cid || null, label: site.label || null, at: Math.floor(Date.parse(site.namedAt || site.createdAt) / 1000) || null } : null,
    // the project's versions, as the explorer's "v1 of 3" links list them: [jobId, created, state]
    versions: (j.project?.versions || []).filter((v) => ID.test(v?.jobId || '')).map((v) => [v.jobId, Math.floor(Date.parse(v.createdAt) / 1000) || null, String(v.state || '')]),
    video: files.some((f) => /^video\//.test(f.mediaType || '')),
    launch: Boolean(j.launch?.id || j.launch?.requested), oracle: Boolean(j.oracleRequestId) || /oracle/i.test(j.template || ''),
    pics: files.filter((f) => /^image\//.test(f.mediaType || '')).map((f) => f.hash),
    files: files.length, delivered: Boolean(j.delivery?.deliveredAt || j.delivery?.repoUrl || files.length),
    title: first.slice(0, 300),
    // what the project's order texts name: contract addresses, and the hosts of sites (an older address it replaces)
    ...orderNames([j.objective, ...(j.project?.versions || []).map((v) => v.objective)]),
  };
}

// what the last run read: a site whose newest job it already knew is not walked again, version by version
const prevFile = resolve(root, 'site/sites.json');
const prev = existsSync(prevFile) ? JSON.parse(await readFile(prevFile, 'utf8')) : null;
const prevSites = new Map([...(prev?.linked || []), ...(prev?.sites || [])].map((s) => [s.host, s]));
const jobMemo = new Map();
let fetched = 0;
function job(id) {
  if (!ID.test(id || '')) return Promise.resolve(null);
  if (!jobMemo.has(id)) jobMemo.set(id, (async () => {
    const f = CACHE ? join(CACHE, 'jobs', `${id}.json`) : null;
    if (f && existsSync(f)) { const c = JSON.parse(await readFile(f, 'utf8')); if (c.versions && c.addrs) return c; }
    // CACHE_ONLY=1: only job records already in the cache (the api answers 429 when read too fast)
    if (process.env.CACHE_ONLY === '1') return null;
    const txt = await get(`${API}/jobs/${id}`);
    if (!txt) return null;
    fetched++;
    let j = null; try { j = jobRecord(JSON.parse(txt)); } catch { j = null; }
    if (!j) return null;
    if (f) await writeFile(f, JSON.stringify(j));
    return j;
  })());
  return jobMemo.get(id);
}
/** Every version of a job's project, oldest first, each as its own record (the project's version list
 * comes with the job record, so one read per version; a version whose record cannot be read keeps
 * the list's date and state). */
async function versionsOf(id, max = 400) {
  const start = await job(id);
  if (!start) return [];
  const list = start.versions.length ? start.versions.slice(-max) : [[start.id, start.at, start.state]];
  const recs = await Promise.all(list.map(([v]) => (v === start.id ? start : job(v))));
  return recs.map((r, i) => r || { id: list[i][0], at: list[i][1], state: list[i][2], missing: true })
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}
const siteOf = (j) => j?.site?.host ?? null;
/** The explorer job page's "Published · {kind}" heading (null when the page has none). */
async function publishedKind(id) {
  const f = CACHE ? join(CACHE, 'jobs', `${id}.kind`) : null;
  if (f && existsSync(f)) return (await readFile(f, 'utf8')) || null;
  if (process.env.CACHE_ONLY === '1') return null;
  const html = await get(`${EXPLORER}/jobs/${id}`);
  if (html == null) return null;
  const k = /<h2>Published · ([^<]{1,40})<\/h2>/.exec(html)?.[1]?.trim() || '';
  if (f) await writeFile(f, k);
  return k || null;
}

if (CACHE) await mkdir(join(CACHE, 'jobs'), { recursive: true });

// ---------- 1 the sites lists ----------
function explorerRows(html) {
  const rows = [];
  for (const p of String(html || '').split('<article class="project">').slice(1)) {
    const url = /class="project-title" href="([^"]+)"/.exec(p)?.[1];
    if (!url || !/^https:\/\//.test(url)) continue;
    const name = plain(/class="project-title"[^>]*>([\s\S]*?)<\/a>/.exec(p)?.[1] || '');
    const jobId = /href="\/jobs\/([0-9a-f-]{36})"/.exec(p)?.[1] ?? null;
    if (!jobId) continue; // a featured card (no job) is not a hosted site
    const at = /dateTime="([^"]+)"/.exec(p)?.[1];
    const ups = /project-version">(\d+)/.exec(p)?.[1];
    rows.push({ url: url.replace(/\/+$/, ''), name, jobId, at: at ? Math.floor(Date.parse(at) / 1000) : null,
      updates: ups ? Number(ups) : 0, previewHash: /artifacts%2F([0-9a-f]{64})/.exec(p)?.[1] ?? null });
  }
  return rows;
}
const listed = new Map(); // host -> explorer row
let href = '/sites'; const seenPages = new Set();
while (href && !seenPages.has(href) && seenPages.size < 200) {
  seenPages.add(href);
  const html = await get(EXPLORER + href);
  if (!html) break;
  for (const r of explorerRows(html)) { const k = host(r.url); if (k && !listed.has(k)) listed.set(k, r); }
  const n = /<a rel="next"[^>]*href="(\/sites\?page=\d{1,4})"/.exec(html);
  href = n ? n[1].replace(/&amp;/g, '&') : null;
}
console.log('explorer /sites:', seenPages.size, 'pages,', listed.size, 'sites');
const apiRes = JSON.parse((await get(`${API}/sites`)) || '{"sites":[]}');
const apiRows = (apiRes.sites || []).filter((r) => r && r.status === 'named' && r.url);
const buildBlock = Math.max(0, ...apiRows.map((r) => Number(r.blockNumber) || 0));
console.log('api /sites:', (apiRes.sites || []).length, 'rows,', apiRows.length, 'named; newest block', buildBlock);
// sites the api lists that the explorer list does not have yet (the head of a supersededBy chain)
for (const r of apiRows) {
  const h = host(r.url); if (!h || listed.has(h) || r.supersededBy) continue;
  listed.set(h, { url: `https://${h}`, name: '', label: r.label || null, jobId: r.jobId, at: Math.floor(Date.parse(r.namedAt || r.createdAt) / 1000) || null, updates: 0, previewHash: r.previewHash || null, cid: r.cid || null });
}

// ---------- 2 apps -> sites ----------
// launches: contracts per launch number
const launchLead = new Map();
const contractLaunch = new Map(); // contract -> launch number
for (const [addr, a] of Object.entries(apps)) {
  const n = a?.launchNumber; if (n == null) continue;
  if (!launchLead.has(n)) launchLead.set(n, []);
  launchLead.get(n).push(addr.toLowerCase());
  contractLaunch.set(addr.toLowerCase(), n);
}
const before = new Set([...launchLead.entries()].filter(([, cs]) => cs.some((c) => /^https:\/\//.test(apps[c]?.siteUrl || ''))).map(([n]) => n));
const appSite = new Map(); // launchNumber -> {host, how, job}
const jobLaunch = new Map(); // job id of a launch's project -> launch number
const launchJobs = new Set();
// (a) the launch job's project: the newest version with a hosted site gives the app's site
const projects = {}; // launch number -> [its launch job, the jobs of that project and the site each hosted], kept between runs
await pool([...launchLead.keys()], 6, async (n) => {
  const L = makers.launches?.[n];
  if (!L?.job) return;
  const had = prev?.projects?.[n];
  const jobs = had && had[0] === L.job ? had[1].map(([id, h]) => ({ id, site: h ? { host: h } : null })) : await versionsOf(L.job);
  projects[n] = [L.job, jobs.map((j) => [j.id, siteOf(j)])];
  for (const j of jobs) { launchJobs.add(j.id); jobLaunch.set(j.id, n); }
  const withSite = [...jobs].reverse().find((j) => siteOf(j));
  if (withSite) appSite.set(n, { host: siteOf(withSite), how: 'a', job: withSite.id });
});
// (a) as read earlier: a launch job page whose Hosted row was already read into site/makers.json
for (const n of launchLead.keys()) { const h = host(makers.launches?.[n]?.site); if (h && !appSite.has(n)) appSite.set(n, { host: h, how: 'a', job: makers.launches[n].job }); }
console.log('apps linked by (a):', appSite.size, '· job records fetched:', fetched);

// ---------- sites: versions and makers ----------
const siteRecs = [];
// a job's whole order text, as the explorer's wallet lists give it (site/jobs.json)
const orderText = new Map();
for (const l of Object.values(jobsFile.wallets || {})) for (const j of l || []) if (j?.id && j.title) orderText.set(j.id, j.title);
await pool([...listed.entries()], 6, async ([h, r]) => {
  const before0 = prevSites.get(h);
  const known = before0 && (before0.versions || []).some((v) => v.job === r.jobId);
  // the newest version was read by an earlier run: nothing to ask, its order texts are in site/jobs.json
  const latest = known ? null : await job(r.jobId);
  const all = known ? [{ id: r.jobId, ...(latest || {}) }] : await versionsOf(r.jobId);
  // a version of the site: a version of its project that hosted this host (or, when its record could not
  // be read, a completed one); the explorer's own update count is kept when it is larger
  // every version of the project that hosted a site, across host changes (a site renamed from
  // x.identitymd.eth.limo to x.imd.site is one site; the api's supersededBy chain links the same jobs)
  const versions = known ? before0.versions.map((v) => ({ ...v })) : all.filter((j) => siteOf(j) || (j.missing && j.state === 'completed'))
    .map((j) => ({ job: j.id, at: j.site?.at ?? j.at, by: j.orderer ?? null, shot: j.site?.shot ?? null }));
  if (!versions.some((v) => v.job === r.jobId)) versions.push({ job: r.jobId, at: latest?.site?.at ?? r.at, by: latest?.orderer ?? null, shot: r.previewHash || latest?.site?.shot || null });
  versions.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  // (b) a version of the site is a job of an app's project
  const linked = all.map((j) => jobLaunch.get(j.id)).find((n) => n != null) ?? null;
  if (linked != null && !appSite.has(linked)) appSite.set(linked, { host: h, how: 'b', job: r.jobId });
  const cid = latest?.site?.cid || r.cid || before0?.scan || null;
  const told = orderNames(versions.map((v) => orderText.get(v.job)));
  siteRecs.push({ host: h, url: r.url, name: r.name, label: latest?.site?.label || r.label || null, maker: latest?.orderer ?? before0?.maker ?? null, job: r.jobId,
    at: r.at, updates: r.updates, shot: r.previewHash || latest?.site?.shot || null, versions, app: linked, cid,
    addrs: [...new Set([...(latest?.addrs || []), ...told.addrs, ...(before0?.addrs || [])])], hosts: [...new Set([...(latest?.hosts || []), ...told.hosts])],
    walked: Boolean(latest && latest.versions.length) });
});
// a host whose newest named row in GET /sites is replaced by nothing is a current site of its own
const stillOwn = (h) => {
  const rs = apiRows.filter((r) => host(r.url) === h).sort((a, b) => (Number(b.blockNumber) || 0) - (Number(a.blockNumber) || 0));
  return rs.length > 0 && !rs[0].supersededBy;
};
// one site per project: a host the project left (x.identitymd.eth.limo before x.imd.site) is a version of the
// newer host, not a second site
{
  const owner = new Map();
  for (const s of [...siteRecs].sort((x, y) => (y.at ?? 0) - (x.at ?? 0))) for (const v of s.versions) if (!owner.has(v.job)) owner.set(v.job, s);
  for (let i = siteRecs.length - 1; i >= 0; i--) { const o = owner.get(siteRecs[i].job); if (o && o !== siteRecs[i]) { if (o.app == null) o.app = siteRecs[i].app; siteRecs.splice(i, 1); } }
}
// a site whose order names an existing site's address, ordered by the same wallet or by one the lists do not
// know, is a new version of that site at a new address: one entry holding all versions, under the newest address
{
  const by = new Map(siteRecs.map((s) => [s.host, s]));
  for (const s of [...siteRecs].sort((x, y) => (x.at ?? 0) - (y.at ?? 0))) {
    for (const h of replacedHosts(s, (x) => by.has(x))) {
      const o = by.get(h);
      if (!o || o === s || (o.versions[0]?.at ?? o.at ?? 0) > (s.versions[0]?.at ?? s.at ?? 0)) continue;
      // a host the api still lists as its own current site (its newest named row replaced by nothing) is not replaced:
      // an order that only mentions it (sidenotestest.imd.site naming hidelists.imd.site) makes no new version of it
      if (stillOwn(h)) continue;
      const om = o.maker || prevSites.get(o.host)?.maker; const sm = s.maker || prevSites.get(s.host)?.maker;
      if (!om || !sm || om !== sm) continue;
      const have = new Set(s.versions.map((v) => v.job));
      s.versions = [...o.versions.filter((v) => !have.has(v.job)), ...s.versions].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
      s.updates = Math.max(s.versions.length - 1, s.updates || 0);
      s.was = [...new Set([...(s.was || []), ...(o.was || []), o.host])];
      s.app ??= o.app; s.addrs = [...new Set([...s.addrs, ...o.addrs])];
      by.delete(h); siteRecs.splice(siteRecs.indexOf(o), 1);
      for (const l of appSite.values()) if (l.host === h) l.host = s.host;
    }
  }
}
// (d) the order text names a known app contract: the site belongs to that app. An order naming contracts of
// several launches (a catalogue, a comparison) links to none
let byOrder = 0;
for (const s of siteRecs) {
  const ns = [...new Set((s.addrs || []).map((a) => contractLaunch.get(a)).filter((n) => n != null))];
  if (s.app != null || ns.length !== 1) continue;
  s.app = ns[0]; byOrder++;
  if (!appSite.has(ns[0])) appSite.set(ns[0], { host: s.host, how: 'd', job: s.job });
}
console.log('linked by order text (d):', byOrder);
console.log('apps linked after (b):', appSite.size, '· job records fetched:', fetched);

// (c) every text file of a remaining site's cid, scanned for a known app contract address. A site whose
// files name contracts of exactly one launch is that launch's site; a site naming several launches (a
// catalogue such as appcaster itself) is linked to none.
const GATEWAY = 'https://imd-ipfs.xyz/ipfs';
const TEXT = /\.(html?|m?js|json|css|txt|md|svg|xml|webmanifest)$/i;
async function cidText(cid, path = '', depth = 0, budget = { files: 5000 }) {
  const dir = await get(`${GATEWAY}/${cid}${path}/?format=dag-json`);
  let links = [];
  try { links = JSON.parse(dir || '{}').Links || []; } catch { links = []; }
  let text = '';
  for (const l of links) {
    if (budget.files <= 0 || scanOver()) break;
    const p = `${path}/${l.Name}`;
    if (TEXT.test(l.Name) && (l.Tsize || 0) < 4_000_000) { budget.files--; text += (await get(`${GATEWAY}/${cid}${p}`)) || ''; }
    else if (!/\.[a-z0-9]{2,5}$/i.test(l.Name) && depth < 16 && l.Name !== 'node_modules') text += await cidText(cid, p, depth + 1, budget);
  }
  return text;
}
const linkedNow = () => new Set([...appSite.values()].map((x) => x.host));
// a site scanned by an earlier run at the same cid is not read again
for (const s of siteRecs) { const o = prevSites.get(s.host); if (o?.scan && o.scan === s.cid) s.scan = o.scan; }
const toScan = siteRecs.filter((s) => s.cid && s.app == null && !s.scan && !linkedNow().has(s.host));
// both reads below are bounded in time: a site or job not reached this run is read by the next one
const until = (secs) => { const t = Date.now() + secs * 1000; return () => Date.now() > t; };
const scanOver = until(Number(process.env.SCAN_SECS) || 40);
let scanned = 0;
await pool(toScan, 8, async (s) => {
  if (scanOver()) return;
  const f = CACHE ? join(CACHE, 'jobs', `scan-${s.cid}.json`) : null;
  let found = null;
  if (f && existsSync(f)) found = JSON.parse(await readFile(f, 'utf8'));
  else if (process.env.NO_SCAN !== '1') { // the gateway, not the rate-limited api
    const text = (await cidText(s.cid, '', 12, { files: 40 })).toLowerCase();
    if (scanOver()) return; // cut short: not a verdict
    found = [...new Set([...text.matchAll(/0x[0-9a-f]{40}/g)].map((m) => contractLaunch.get(m[0])).filter((n) => n != null))];
    if (f) await writeFile(f, JSON.stringify(found));
  }
  if (!found) return;
  scanned++; s.scan = s.cid;
  if (found.length === 1) { s.app = found[0]; if (!appSite.has(found[0])) appSite.set(found[0], { host: s.host, how: 'c', job: s.job }); }
});
console.log('site cids scanned (c):', scanned, 'of', toScan.length, '· apps linked after (c):', appSite.size);

// a long sentence in the explorer's name column (a job's status line) is not a name: the site's label is
for (const s of siteRecs) if (!s.name || s.name.length > 48 || /^the export|;/.test(s.name)) s.name = (s.label || s.host.split('.')[0]).replace(/-what-people-make-and-m$/, '');

// ---------- 3 other swarm work ----------
const siteJobs = new Set(siteRecs.flatMap((s) => s.versions.map((v) => v.job)));
const kinds = {};
const work = [];
const allJobs = [];
for (const [w, list] of Object.entries(jobsFile.wallets || {})) for (const j of list) allJobs.push({ ...j, wallet: w });
// jobs an earlier run already judged (site/sites.json "judged") are not read again: their rows are kept
const judged = new Set(prev?.judged || []);
if (prev && !prev.judged) for (const j of allJobs) if ((j.at ?? 0) * 1000 < Date.parse(prev.readAt)) judged.add(j.id);
for (const w of prev?.work || []) { if (w.kind !== 'picture' || w.what === 'Image') work.push(w); judged.add(w.job); }
if (judged.size) Object.assign(kinds, prev.kinds || {});
const workOver = until(Number(process.env.WORK_SECS) || 40);
await pool(allJobs, 6, async (o) => {
  if (workOver()) return;
  if (launchJobs.has(o.id) || siteJobs.has(o.id) || judged.has(o.id)) return;
  judged.add(o.id);
  const j = await job(o.id);
  if (!j) { judged.delete(o.id); return; }
  if (j.site || j.launch || j.oracle) { const k = j.site ? 'Site' : j.launch ? 'Contract' : 'Oracle answer'; kinds[k] = (kinds[k] || 0) + 1; return; }
  if (j.state !== 'completed' || !j.delivered) return;
  // what the job published, as its explorer page's "Published · {kind}" heading names it
  const kind = await publishedKind(j.id);
  if (!kind) return;
  kinds[kind] = (kinds[kind] || 0) + 1;
  // a picture row: a job that published images and no video (a video's poster is not a picture)
  const picture = !j.video && j.pics.length && /image|picture|media/i.test(kind) ? j.pics[0] : null;
  const report = /report/i.test(kind);
  if (!picture && !report) return;
  work.push({ job: j.id, kind: picture ? 'picture' : 'report', what: kind, title: (j.title || o.title || '').slice(0, 300),
    orderer: j.orderer || o.wallet, at: j.at ?? o.at, pic: picture });
});
work.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
console.log('published kinds:', JSON.stringify(kinds), '· work rows:', work.length, '· job records fetched:', fetched);

// ---------- app sites and the sites list ----------
const byHost = new Map(siteRecs.map((s) => [s.host, s]));
const appSites = {};
for (const [n, l] of appSite) {
  const s = byHost.get(l.host);
  appSites[n] = { url: s?.url || `https://${l.host}`, host: l.host, how: l.how, shot: s?.shot ?? null, job: s?.job ?? l.job };
}
const linkedHosts = new Set(Object.values(appSites).map((s) => s.host));
for (const cs of launchLead.values()) for (const c of cs) { const h = host(apps[c]?.siteUrl); if (h) linkedHosts.add(h); }
// every site that belongs to an app, with its versions: their rows read as the app's ("{app} was updated today")
const linked = siteRecs.filter((s) => s.app != null || linkedHosts.has(s.host)).map((s) => ({ host: s.host, url: s.url, was: s.was || [], maker: s.maker || prevSites.get(s.host)?.maker || null,
  launch: s.app ?? [...appSite].find(([, l]) => l.host === s.host)?.[0] ?? [...launchLead].find(([, cs]) => cs.some((c) => host(apps[c]?.siteUrl) === s.host))?.[0] ?? null,
  job: s.job, at: s.at, shot: s.shot, versions: s.versions }));
const linkedSet = new Set(linked.map((s) => s.host));
const sites = siteRecs.filter((s) => !linkedSet.has(s.host)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
const after = new Set([...before, ...Object.keys(appSites).map(Number)]);

// ---------- 4 small screenshots ----------
let sharp = null; try { sharp = (await import('sharp')).default; } catch { /* no thumbs */ }
const thumbDir = resolve(root, 'site/media/sites');
await mkdir(thumbDir, { recursive: true });
const small = async (buf, f) => {
  let q = 60; let out;
  do { out = await sharp(buf).resize({ width: 320, withoutEnlargement: true }).webp({ quality: q }).toBuffer(); q -= 15; } while (out.length > 30000 && q > 10);
  await writeFile(f, out);
};
// an app's site with no preview in the lists: a real screenshot of the live site, taken here in a browser
// (PLAYWRIGHT=/path/to/playwright; skipped, and named in the build log, when no browser is available)
const noShot = Object.values(appSites).filter((s) => !s.shot);
let shotsTaken = 0;
if (noShot.length && sharp) {
  let pw = null; try { pw = await import(process.env.PLAYWRIGHT || 'playwright'); } catch { pw = null; }
  if (pw) {
    let browser = null;
    try { browser = await (pw.chromium || pw.default.chromium).launch(); } catch (e) { console.log('no browser: app sites without a preview keep no screenshot:', String(e.message).split('\n')[0]); }
    for (const s of browser ? noShot : []) {
      const f = join(thumbDir, `${s.host.replace(/[^a-z0-9.-]/g, '')}.webp`);
      try {
        if (!existsSync(f)) {
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
          await page.goto(s.url, { waitUntil: 'load', timeout: 45000 });
          await page.waitForTimeout(3000);
          await small(await page.screenshot({ type: 'png' }), f);
          await page.close();
        }
        s.thumb = `media/sites/${s.host.replace(/[^a-z0-9.-]/g, '')}.webp`; shotsTaken++;
      } catch (e) { console.log('screenshot failed:', s.url, e.message.slice(0, 80)); }
    }
    await browser?.close();
  } else console.log('no browser: app sites without a preview keep no screenshot:', noShot.map((s) => s.host).join(', '));
}
const firstShots = [...sites].sort((a, b) => (b.versions[0]?.at ?? 0) - (a.versions[0]?.at ?? 0)).slice(0, 60).map((s) => s.versions[0]?.shot);
const want = [...sites.slice(0, THUMBS).map((s) => s.shot), ...firstShots, ...Object.values(appSites).map((s) => s.shot), ...work.filter((w) => w.pic).slice(0, 60).map((w) => w.pic)].filter(Boolean);
const thumbs = {};
await pool([...new Set(want)], 6, async (hash) => {
  const f = join(thumbDir, `${hash.slice(0, 16)}.webp`);
  if (!existsSync(f)) {
    if (!sharp) return;
    const buf = await get(`${API}/artifacts/${hash}`);
    if (!buf || typeof buf === 'string') return;
    try { await small(buf, f); } catch { return; }
  }
  thumbs[hash] = `media/sites/${hash.slice(0, 16)}.webp`;
});

// a run that could not read every job record (the api answers 429) keeps what an earlier run read: a site's
// maker and versions, the work rows and the published kinds, from the site/sites.json it replaces
if (prev) {
  const old = new Map((prev.sites || []).map((s) => [s.host, s]));
  for (const s of sites) {
    const o = old.get(s.host); if (!o) continue;
    if (!s.maker && o.maker) s.maker = o.maker;
    const have = new Set(s.versions.map((v) => v.job));
    for (const v of o.versions || []) if (!have.has(v.job)) s.versions.push(v);
    for (const v of s.versions) { const ov = (o.versions || []).find((x) => x.job === v.job); if (ov) { v.by ??= ov.by; v.shot ??= ov.shot; } }
    s.versions.sort((x, y) => (x.at ?? 0) - (y.at ?? 0));
  }
  if (!Object.keys(kinds).length) Object.assign(kinds, prev.kinds || {});
  for (const [h, v] of Object.entries(prev.thumbs || {})) if (!thumbs[h] && existsSync(resolve(root, 'site', v))) thumbs[h] = v;
}
const out = {
  judged: [...judged].sort(),
  source: `${API}/sites + ${EXPLORER}/sites`, readAt: new Date().toISOString(), buildBlock,
  counts: { appsWithSiteBefore: before.size, appsWithSiteAfter: after.size, launches: launchLead.size, sites: sites.length,
    linkedByA: [...appSite.values()].filter((x) => x.how === 'a').length, linkedByB: [...appSite.values()].filter((x) => x.how === 'b').length,
    linkedByC: [...appSite.values()].filter((x) => x.how === 'c').length, cidsScanned: scanned, screenshotsTaken: shotsTaken,
    withMaker: sites.filter((s) => s.maker).length, walked: sites.filter((s) => s.walked).length },
  kinds, projects, appSites, linked, sites: sites.map(({ cid, label, walked, addrs, hosts, ...s }) => s), work, thumbs,
};
await writeFile(resolve(root, 'site/sites.json'), JSON.stringify(out) + '\n');
console.log('apps with a site: before', before.size, 'after', after.size, 'of', launchLead.size, '·', JSON.stringify(out.counts), '· thumbs', Object.keys(thumbs).length);
