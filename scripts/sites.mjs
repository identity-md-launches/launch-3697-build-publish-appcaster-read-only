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
//   (c) scanning a site's IPFS files for a contract address is not done (README).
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

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(40000), headers: { 'user-agent': 'appcaster-build' } });
      if (r.ok) return url.includes('/artifacts/') ? Buffer.from(await r.arrayBuffer()) : await r.text();
      if (r.status === 404) return null;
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
    site: site ? { host: host(site.url), url: site.url.replace(/\/+$/, ''), shot: site.previewHash || null, at: Math.floor(Date.parse(site.namedAt || site.createdAt) / 1000) || null } : null,
    launch: Boolean(j.launch?.id || j.launch?.requested), oracle: Boolean(j.oracleRequestId) || /oracle/i.test(j.template || ''),
    pics: files.filter((f) => /^image\//.test(f.mediaType || '')).map((f) => f.hash),
    files: files.length, delivered: Boolean(j.delivery?.deliveredAt || j.delivery?.repoUrl || files.length),
    title: first.slice(0, 300),
  };
}

const jobMemo = new Map();
let fetched = 0;
function job(id) {
  if (!ID.test(id || '')) return Promise.resolve(null);
  if (!jobMemo.has(id)) jobMemo.set(id, (async () => {
    const f = CACHE ? join(CACHE, 'jobs', `${id}.json`) : null;
    if (f && existsSync(f)) return JSON.parse(await readFile(f, 'utf8'));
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
/** Every job of a project, oldest first: from the project's head back through each parent. */
async function project(id, max = 60) {
  const start = await job(id);
  if (!start) return [];
  const out = []; let p = start.head || start.id; const seen = new Set();
  while (p && !seen.has(p) && out.length < max) { seen.add(p); const j = await job(p); if (!j) break; out.unshift(j); p = j.prev; }
  if (!out.some((j) => j.id === start.id)) out.push(start);
  return out;
}
const siteOf = (j) => j?.site?.host ?? null;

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

// ---------- 2 apps -> sites ----------
// launches: lead contract per launch number
const launchLead = new Map();
for (const [addr, a] of Object.entries(apps)) {
  const n = a?.launchNumber; if (n == null) continue;
  if (!launchLead.has(n)) launchLead.set(n, []);
  launchLead.get(n).push(addr.toLowerCase());
}
const before = new Set([...launchLead.entries()].filter(([, cs]) => cs.some((c) => /^https:\/\//.test(apps[c]?.siteUrl || ''))).map(([n]) => n));
const appSite = new Map(); // launchNumber -> {host, how}
const projectOf = new Map(); // project id -> launchNumber
const launchJobs = new Set();
await pool([...launchLead.keys()], 24, async (n) => {
  const L = makers.launches?.[n];
  if (!L?.job) return;
  const jobs = await project(L.job);
  for (const j of jobs) { launchJobs.add(j.id); if (j.project) projectOf.set(j.project, n); }
  const withSite = [...jobs].reverse().find((j) => siteOf(j));
  if (withSite) appSite.set(n, { host: siteOf(withSite), how: 'a', job: withSite.id });
});
console.log('apps linked by (a):', appSite.size);

// ---------- sites: versions and makers ----------
const siteRecs = [];
const order = [...listed.keys()];
await pool([...listed.entries()], 24, async ([h, r]) => {
  // versions are walked for the 200 newest sites; older ones keep the explorer's update count
  const jobs = order.indexOf(h) < THUMBS ? await project(r.jobId, 40) : [await job(r.jobId)].filter(Boolean);
  const latest = jobs.find((j) => j.id === r.jobId) || null;
  const versions = jobs.filter((j) => siteOf(j) === h).map((j) => ({ job: j.id, at: j.site?.at ?? j.at }));
  if (!versions.length) versions.push({ job: r.jobId, at: r.at });
  // (b) the site's job belongs to an app's project
  const app = latest?.project && projectOf.has(latest.project) ? projectOf.get(latest.project) : null;
  if (app != null && !appSite.has(app)) appSite.set(app, { host: h, how: 'b', job: r.jobId });
  siteRecs.push({ host: h, url: r.url, name: r.name || h, maker: latest?.orderer ?? null, job: r.jobId,
    at: r.at, updates: r.updates, shot: r.previewHash || latest?.site?.shot || null, versions, app });
});
// sites the api lists that the explorer list does not have yet
for (const r of apiRows) {
  const h = host(r.url); if (!h || listed.has(h) || r.supersededBy) continue;
  const j = await job(r.jobId);
  siteRecs.push({ host: h, url: `https://${h}`, name: r.label || h, maker: j?.orderer ?? null, job: r.jobId,
    at: Math.floor(Date.parse(r.namedAt || r.createdAt) / 1000), updates: 0, shot: r.previewHash, versions: [{ job: r.jobId, at: j?.at ?? null }], app: j?.project && projectOf.has(j.project) ? projectOf.get(j.project) : null });
}
console.log('apps linked after (b):', appSite.size, '· job pages fetched:', fetched);

// ---------- 3 other swarm work ----------
const siteJobs = new Set(siteRecs.flatMap((s) => s.versions.map((v) => v.job)));
const kinds = {};
const work = [];
const allJobs = [];
for (const [w, list] of Object.entries(jobsFile.wallets || {})) for (const j of list) allJobs.push({ ...j, wallet: w });
// what each job template publishes, as the explorer's "Published · {kind}" heading names it
const KIND = { 'skill:create-image': 'Image', 'skill:create-video': 'Video', 'skill:research-report': 'Report', audit: 'Audit report' };
await pool(allJobs, 24, async (o) => {
  if (launchJobs.has(o.id) || siteJobs.has(o.id)) return;
  const j = await job(o.id);
  if (!j) return;
  const kind = j.site ? 'Site' : j.launch ? 'Contract' : j.oracle ? 'Oracle answer' : KIND[j.template] || (j.delivered ? 'Code' : null);
  if (kind) kinds[kind] = (kinds[kind] || 0) + 1;
  if (j.state !== 'completed' || j.site || j.launch || j.oracle || !j.delivered) return;
  const picture = /Image|Video/.test(kind || '') && j.pics.length ? j.pics[0] : null;
  const report = /report/i.test(kind || '');
  if (!picture && !report) return;
  work.push({ job: j.id, kind: picture ? 'picture' : 'report', what: kind, title: (j.title || o.title || '').slice(0, 300),
    orderer: j.orderer || o.wallet, at: j.at ?? o.at, pic: picture });
});
work.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
console.log('published kinds:', JSON.stringify(kinds), '· work rows:', work.length, '· job pages fetched:', fetched);

// ---------- app sites and the sites list ----------
const byHost = new Map(siteRecs.map((s) => [s.host, s]));
const appSites = {};
for (const [n, l] of appSite) {
  const lead = launchLead.get(n)?.[0]; if (!lead) continue;
  const s = byHost.get(l.host);
  appSites[n] = { url: s?.url || `https://${l.host}`, host: l.host, how: l.how, shot: s?.shot ?? null, job: s?.job ?? l.job };
}
const linkedHosts = new Set(Object.values(appSites).map((s) => s.host));
for (const cs of launchLead.values()) for (const c of cs) { const h = host(apps[c]?.siteUrl); if (h) linkedHosts.add(h); }
const sites = siteRecs.filter((s) => !linkedHosts.has(s.host)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
const after = new Set([...before, ...Object.keys(appSites).map(Number)]);

// ---------- 4 small screenshots ----------
let sharp = null; try { sharp = (await import('sharp')).default; } catch { /* no thumbs */ }
const thumbDir = resolve(root, 'site/media/sites');
console.log('job records fetched:', fetched);
await mkdir(thumbDir, { recursive: true });
const want = [...sites.slice(0, THUMBS).map((s) => s.shot), ...Object.values(appSites).map((s) => s.shot), ...work.filter((w) => w.pic).slice(0, 60).map((w) => w.pic)].filter(Boolean);
const thumbs = {};
await pool([...new Set(want)], 6, async (hash) => {
  const f = join(thumbDir, `${hash.slice(0, 16)}.webp`);
  if (!existsSync(f)) {
    if (!sharp) return;
    const buf = await get(`${API}/artifacts/${hash}`);
    if (!buf || typeof buf === 'string') return;
    try {
      let q = 60; let out;
      do { out = await sharp(buf).resize({ width: 320, withoutEnlargement: true }).webp({ quality: q }).toBuffer(); q -= 15; } while (out.length > 30000 && q > 10);
      await writeFile(f, out);
    } catch { return; }
  }
  thumbs[hash] = `media/sites/${hash.slice(0, 16)}.webp`;
});

const out = {
  source: `${API}/sites + ${EXPLORER}/sites`, readAt: new Date().toISOString(), buildBlock,
  counts: { appsWithSiteBefore: before.size, appsWithSiteAfter: after.size, launches: launchLead.size, sites: sites.length, linkedByA: [...appSite.values()].filter((x) => x.how === 'a').length, linkedByB: [...appSite.values()].filter((x) => x.how === 'b').length },
  kinds, appSites, sites, work, thumbs,
};
await writeFile(resolve(root, 'site/sites.json'), JSON.stringify(out) + '\n');
console.log('apps with a site: before', before.size, 'after', after.size, 'of', launchLead.size, '· sites', sites.length, '· work', work.length, '· thumbs', Object.keys(thumbs).length);
