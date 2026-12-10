#!/usr/bin/env node
// Build-time: the title of every site version's job, for the site page's "{date} · {job title}" links.
// The explorer's wallet lists (site/jobs.json) name some jobs; the rest are read from the job's public
// record (GET https://api.imd.fun/jobs/{id}, its "objective"; when the API has none, the <title> of the job's public
// explorer page https://explorer.imd.fun/jobs/{id}), kept in site/job-titles.json as plain text
// (whitespace collapsed, at most 120 characters). Read-only; a job that does not answer keeps no title.
// node scripts/job-titles.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const OUT = join(SITE, 'job-titles.json');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sites = JSON.parse(await readFile(join(SITE, 'sites.json'), 'utf8'));
const jobs = JSON.parse(await readFile(join(SITE, 'jobs.json'), 'utf8'));
let have = {};
try { have = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* first run */ }
const known = new Set();
for (const l of Object.values(jobs?.wallets || {})) for (const j of Array.isArray(l) ? l : []) if (j?.id && j.title) known.add(j.id);
const want = [...new Set((sites.sites || []).flatMap((s) => (s.versions || []).map((v) => v.job)))].filter((id) => ID.test(String(id)) && !known.has(id) && !have[id]);
let ok = 0; let fail = 0; let i = 0;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
const unent = (x) => x.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
/** The <title> of https://explorer.imd.fun/jobs/{id} ("IMD › Explorer › {title}"), reading only the page's head; '' when none. */
async function explorerTitle(id) {
  try {
    const r = await fetch(`https://explorer.imd.fun/jobs/${id}`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok || !r.body) return '';
    const rd = r.body.getReader(); const dec = new TextDecoder(); let html = '';
    while (html.length < 200000) {
      const { value, done } = await rd.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
      if (/<\/title>/i.test(html)) break;
    }
    rd.cancel().catch(() => {});
    const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    // plain text: tags dropped, entities decoded, the explorer's own prefix removed
    const t = m ? unent(m[1].replace(/<[^>]*>/g, '')).replace(/^\s*IMD\s*›\s*Explorer\s*›\s*/i, '').replace(/\s+/g, ' ').trim() : '';
    return /^(IMD|Explorer|IMD › Explorer)?$/i.test(t) ? '' : t;
  } catch { return ''; }
}
// the API answers 429 with Retry-After when read too fast: wait as told; stop after BUDGET seconds (a rerun continues)
const until = Date.now() + (Number(process.env.BUDGET) || 600) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function worker() {
  while (i < want.length && Date.now() < until) {
    const id = want[i++];
    try {
      let r = await fetch(`https://api.imd.fun/jobs/${id}`, { signal: AbortSignal.timeout(15000) });
      for (let k = 0; r.status === 429 && k < 3 && Date.now() < until; k++) {
        await sleep(Math.min(60, Number(r.headers.get('retry-after')) || 10) * 1000 + 500);
        r = await fetch(`https://api.imd.fun/jobs/${id}`, { signal: AbortSignal.timeout(15000) });
      }
      let t = '';
      if (r.ok) { const j = await r.json(); t = String(j?.objective || j?.title || '').replace(/\s+/g, ' ').trim(); }
      // the jobs API has no record (404) or no title: the linked public explorer page's own title
      if (!t) t = await explorerTitle(id);
      if (t) { have[id] = Array.from(t).slice(0, 120).join(''); ok++; } else fail++;
    } catch { fail++; }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
const sorted = Object.fromEntries(Object.entries(have).sort(([a], [b]) => (a < b ? -1 : 1)));
await writeFile(OUT, `${JSON.stringify(sorted, null, 1)}\n`);
console.log(`job titles: ${want.length} wanted, ${ok} read, ${fail} without a title; ${Object.keys(sorted).length} kept`);
