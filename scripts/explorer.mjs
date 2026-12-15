// Build-time: who made each app, read from the imd explorer (https://explorer.imd.fun).
// For every launch: search /api/search?q={launch slug}, open each job hit, keep the first job whose
// page lists one of the launch's contract addresses, and read its "ordered by" link
// (/wallet/{address}/ordered, or plain /wallet/{address} for a wallet without a seat). That wallet is the launch's maker. The same page gives the app's site
// when the catalogue has none. No matching job: no maker (nothing is guessed).
// Then, for every maker and every Intake payer, the wallet's /wallet/{address}/ordered page gives the
// jobs the explorer credits to it (id, title, time), following the page's rel="next" links to the
// last page (the explorer lists 25 jobs a page). Writes site/makers.json.
// usage: node scripts/explorer.mjs [--wallets-only] [--only=<launchNumber>,...]
//   --wallets-only  keep the stored launch matches and re-read only the wallets' ordered jobs
//   --only=...      re-match only these launches (the others keep their stored match)
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const BASE = 'https://explorer.imd.fun';
const apps = JSON.parse(await readFile(resolve(root, 'site/apps.json'), 'utf8'));
const intake = JSON.parse(await readFile(resolve(root, 'site/intake.json'), 'utf8'));
const ADDR = /^0x[0-9a-f]{40}$/;

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'appcaster-build' } });
      if (r.ok) return await r.text();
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
const unescape = (s) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");

// launches: launchNumber -> {slug, contracts}
const launches = new Map();
for (const [addr, a] of Object.entries(apps)) {
  const n = a.launchNumber; if (n == null) continue;
  if (!launches.has(n)) launches.set(n, { n, slug: a.launchSlug, contracts: [] });
  launches.get(n).contracts.push(addr.toLowerCase());
}

const pageCache = new Map();
const jobPage = (href) => { if (!pageCache.has(href)) pageCache.set(href, get(BASE + href)); return pageCache.get(href); };

const out = { source: BASE, readAt: new Date().toISOString(), launches: {}, wallets: {} };
const WALLETS_ONLY = process.argv.includes('--wallets-only');
// --launches-only: match launches and keep the stored jobs per wallet (site/jobs.json) as they are (scripts/launches.mjs)
const LAUNCHES_ONLY = process.argv.includes('--launches-only');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean).map(Number);
if (WALLETS_ONLY || ONLY.length) {
  const prev = JSON.parse(await readFile(resolve(root, 'site/makers.json'), 'utf8'));
  for (const [n, v] of Object.entries(prev.launches || {})) if (!ONLY.includes(Number(n))) out.launches[n] = v;
}
const toMatch = WALLETS_ONLY ? [] : [...launches.values()].filter((L) => !ONLY.length || ONLY.includes(Number(L.n)));
await pool(toMatch, 6, async (L) => {
  // the launch slug first (as the brief says); when no job hit of it lists a contract of the launch,
  // the contract addresses themselves (the explorer's search sends an address to the job that made it)
  const queries = [L.slug, ...L.contracts].filter(Boolean);
  const tried = new Set();
  for (const q of queries) {
  const s = await get(`${BASE}/api/search?q=${encodeURIComponent(q)}`);
  let hits = [];
  try { hits = (JSON.parse(s)?.groups || []).filter((g) => g.key === 'jobs' || g.key === 'go').flatMap((g) => g.hits || []); } catch { /* no hits */ }
  for (const hit of hits.slice(0, 12)) {
    if (tried.has(hit.href)) continue;
    tried.add(hit.href);
    if (!/^\/jobs\/[0-9a-f-]{36}$/.test(hit.href || '')) continue;
    const html = await jobPage(hit.href);
    if (!html) continue;
    const low = html.toLowerCase();
    if (!L.contracts.some((c) => low.includes(c))) continue;
    const i = html.indexOf('feed-payer');
    // the explorer writes the link two ways: /wallet/{address}/ordered for a wallet with a seat and
    // plain /wallet/{address} for one without (job 6682cb8c…, "Release changeme"); both are read
    const m = i >= 0 ? /\/wallet\/(0x[0-9a-fA-F]{40})(?:\/ordered)?(?=["'?#/<\s])/.exec(html.slice(i, i + 3000)) : null;
    if (!m) continue;
    const sites = {};
    for (const x of html.matchAll(/https:\/\/[a-z0-9-]+\.imd\.site\/?(?=["<\s\\])/g)) { const k = x[0].replace(/\/$/, ''); sites[k] = (sites[k] || 0) + 1; }
    const site = Object.entries(sites).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    out.launches[L.n] = { maker: m[1].toLowerCase(), job: hit.href.slice(6), title: hit.title, site };
    console.log(L.n, L.slug, '->', m[1].toLowerCase(), site || '', 'via', q === L.slug ? 'slug' : 'address');
    return;
  }
  }
  console.log(L.n, L.slug, 'no matching job');
});

// jobs each builder ordered, as the explorer lists them
const wallets = new Set(Object.values(out.launches).map((x) => x.maker));
for (const o of intake.orders || []) if (ADDR.test(String(o.payer).toLowerCase())) wallets.add(String(o.payer).toLowerCase());
/** The jobs one /ordered page lists, and the href of its next page (rel="next") or null. */
function orderedPage(html) {
  const jobs = [];
  for (const p of String(html || '').split('class="feed-title"').slice(1)) {
    // the whole anchor text, however long (tags inside it are dropped: plain text only)
    const m = /^\s*href="\/jobs\/([0-9a-f-]{36})"[^>]*>([\s\S]*?)<\/a>/.exec(p);
    if (!m) continue;
    const t = /dateTime="([^"]+)"/i.exec(p.split('class="feed-title"')[0]);
    const at = t ? Math.floor(Date.parse(t[1]) / 1000) : null;
    const title = unescape(m[2].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 2000);
    jobs.push({ id: m[1], title, at: Number.isFinite(at) ? at : null }); // a job with no date is kept (shown "date unknown")
  }
  const n = /<a rel="next"[^>]*href="(\/wallet\/0x[0-9a-fA-F]{40}\/ordered\?page=\d{1,4})"/.exec(String(html || ''));
  return { jobs, next: n ? n[1] : null };
}
await pool(LAUNCHES_ONLY ? [] : [...wallets], 6, async (w) => {
  const jobs = []; const seenPages = new Set();
  let href = `/wallet/${w}/ordered`;
  while (href && !seenPages.has(href) && seenPages.size < 40) {
    seenPages.add(href);
    const html = await get(BASE + href);
    if (!html) break;
    const pg = orderedPage(html);
    for (const j of pg.jobs) if (!jobs.some((x) => x.id === j.id)) jobs.push(j);
    href = pg.next;
  }
  if (jobs.length) out.wallets[w] = jobs;
  console.log('ordered', w, jobs.length, 'jobs on', seenPages.size, 'pages');
});
console.log('launches with a maker:', Object.keys(out.launches).length, 'of', launches.size, '· wallets:', Object.keys(out.wallets).length);
// the launch makers are bundled with the page (site/makers.json); the jobs per wallet are build
// input only (site/jobs.json): scripts/split.mjs puts each wallet's jobs in its own data file
await writeFile(resolve(root, 'site/makers.json'), JSON.stringify({ source: out.source, readAt: out.readAt, launches: out.launches }) + '\n');
if (!LAUNCHES_ONLY) await writeFile(resolve(root, 'site/jobs.json'), JSON.stringify({ source: out.source, readAt: out.readAt, wallets: out.wallets }) + '\n');
