#!/usr/bin/env node
// Build-time: the title of every site version's job, for the site page's "{date} · {job title}" links.
// The explorer's wallet lists (site/jobs.json) name some jobs; the rest are read from the job's public
// record (GET https://api.imd.fun/jobs/{id}, its "objective"), kept in site/job-titles.json as plain text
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
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const t = String(j?.objective || j?.title || '').replace(/\s+/g, ' ').trim();
      if (t) { have[id] = Array.from(t).slice(0, 120).join(''); ok++; } else fail++;
    } catch { fail++; }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
const sorted = Object.fromEntries(Object.entries(have).sort(([a], [b]) => (a < b ? -1 : 1)));
await writeFile(OUT, `${JSON.stringify(sorted, null, 1)}\n`);
console.log(`job titles: ${want.length} wanted, ${ok} read, ${fail} without a title; ${Object.keys(sorted).length} kept`);
