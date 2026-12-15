#!/usr/bin/env node
// The rest of "npm run data", after the catalogue, the snapshot and the pictures: every step that reads the
// snapshot and writes one of the build's inputs under site/, in order. The first step that fails stops the run
// with its exit code, so a half-built data set is never taken for a whole one.
//   node scripts/digest.mjs [--from <step>] [--only <step>]     (step: a name below, e.g. senders)
// RPC_URL names the Ethereum node (default: the public https://rpc.mevblocker.io).
// Its last step is the split into dist/data/ (scripts/split.mjs), the per-page files the browser reads; npm run
// build runs the same split() as its own last step after topping the snapshot up (vite.config.ts closeBundle).
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rpc = process.env.RPC_URL ? ['--rpc', process.env.RPC_URL] : [];
export const STEPS = [
  ['feed-tables'], // printed issue numbers and picture sizes, from the cached pictures
  ['issue-names'], // issue numbers the cache did not hold, from each issue token's own name
  ['swarm'], // which transactions a swarm delivery made
  ['results'], // the picture each delivery made
  ['result-ids'],
  ['token-images'], // the current picture of tokens whose picture changes
  ['originals', ...rpc], // each cached picture's original image address (the corner button opens that file)
  ['intake', ...rpc], // jobs ordered through the Intake contract
  ['contracts', ...rpc], // addresses that are contracts, never people
  ['senders'], // who really acted, and ENS names
  ['explorer'], // makers and their jobs
  ['sites'], // hosted sites, their versions and the app each belongs to
  ['job-titles'],
  ['site-icons'], // each site's own icon, page title and screenshot
  ['pic-alias'],
  ['favicons'], // each app site's own icon
  ['split'], // last: the snapshot and every input above into the small per-page files of dist/data/
];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const only = opt('--only'); const from = opt('--from');
  for (const s of [only, from]) if (s && !STEPS.some(([n]) => n === s)) { console.error(`digest: no step called ${s} (${STEPS.map(([n]) => n).join(', ')})`); process.exit(2); }
  const start = from ? STEPS.findIndex(([n]) => n === from) : 0;
  const todo = STEPS.filter(([n], i) => (only ? n === only : i >= start));
  for (const [i, [name, ...args]] of todo.entries()) {
    console.log(`\ndigest ${i + 1}/${todo.length}: ${name}`);
    const t = Date.now();
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(ROOT, 'scripts/patient.mjs')).href, path.join(ROOT, 'scripts', `${name}.mjs`), ...args], { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) { console.error(`digest: ${name} failed (exit ${r.status ?? r.signal}); nothing after it was run`); process.exit(r.status || 1); }
    console.log(`digest: ${name} done in ${Math.round((Date.now() - t) / 1000)} s`);
  }
}
