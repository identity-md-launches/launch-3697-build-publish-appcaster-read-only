#!/usr/bin/env node
// Build-time: the title of every swarm delivery's job (site/deliveries.json: delivery transaction -> job id), for the
// note box label "add a note on this swarm job: {title}". Read from the job's public record
// (GET https://api.imd.fun/jobs/{id}, its "objective"): the objective's own heading, the words before its first ": "
// ("Swarmvent Calendar, door 15 of 24"), else its first sentence. Kept in site/delivery-titles.json as plain text, at
// most 60 characters. Read-only; a job that does not answer keeps no title. scripts/split.mjs puts the titles into
// data/owners.json "jobs". node scripts/delivery-titles.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const OUT = join(SITE, 'delivery-titles.json');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The heading of an objective: the words before its first ": " when they are short, else its first sentence. */
export function headOf(objective, max = 60) {
  const s = String(objective ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const colon = s.indexOf(': ');
  if (colon >= 4 && colon <= max) return s.slice(0, colon).trim();
  const stop = s.search(/[.!?](?:\s|$)/);
  const first = stop > 0 ? s.slice(0, stop) : s;
  const c = Array.from(first);
  return c.length > max ? `${c.slice(0, max - 1).join('').replace(/\s+\S*$/, '')}…` : first;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const deliveries = JSON.parse(await readFile(join(SITE, 'deliveries.json'), 'utf8'));
  let have = {};
  try { have = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* first run */ }
  const want = [...new Set(Object.values(deliveries).map((x) => String(x).toLowerCase()))].filter((id) => ID.test(id) && !have[id]);
  let ok = 0; let fail = 0; let i = 0;
  const one = async (id) => {
    try {
      const r = await fetch(`https://api.imd.fun/jobs/${id}`, { signal: AbortSignal.timeout(20000) });
      const t = r.ok ? headOf((await r.json())?.objective) : '';
      if (t) { have[id] = t; ok++; } else fail++;
    } catch { fail++; }
  };
  // the API answers 60 reads a minute from one address: one read a second, in order
  while (i < want.length) { await one(want[i++]); if (i < want.length) await new Promise((r) => setTimeout(r, 1050)); }
  const sorted = Object.fromEntries(Object.entries(have).sort(([a], [b]) => (a < b ? -1 : 1)));
  await writeFile(OUT, `${JSON.stringify(sorted, null, 1)}\n`);
  console.log(`delivery titles: ${ok} read, ${fail} without a title, ${Object.keys(sorted).length} kept`);
}
