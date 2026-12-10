// The printed number of every issue a row names, from that issue token's own name
// ("The IMD Daily | Issue #49 | …" for issue id 48). Reads tokenURI (read-only eth_call) for every
// issue id the snapshot references (IssuePublished, CopiesMinted, Delivered, Skipped, URI, mints) and
// merges the exact numbers into site/feed-tables.json `issues`. Nothing is inferred from a
// neighbouring issue: an id whose name cannot be read stays out of the table.
// Run: node scripts/issue-names.mjs [rpcUrl]  (after scripts/feed-tables.mjs)
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { mintMedia, timedFetch } from '../site/live.mjs';
const site = fileURLToPath(new URL('../site/', import.meta.url));
const rpcUrl = process.argv[2] || process.env.RPC_URL || 'https://rpc.mevblocker.io';
const raw = JSON.parse(await readFile(`${site}events.json`, 'utf8'));
const events = Array.isArray(raw) ? raw : raw.events;
const tables = JSON.parse(await readFile(`${site}feed-tables.json`, 'utf8'));
const ISSUE = /\bIssue\s*(?:#|no\.?)\s*(\d+)/i;
// the issue contracts: apps that publish issues
const issuers = new Set(events.filter((e) => e.event === 'IssuePublished').map((e) => String(e.app).toLowerCase()));
const want = new Map();
for (const e of events) {
  const a = String(e.app).toLowerCase();
  if (issuers.has(a)) {
    if (e.args?.issueId != null) (want.get(a) || want.set(a, new Set()).get(a)).add(String(e.args.issueId));
    if (e.tokenId != null) (want.get(a) || want.set(a, new Set()).get(a)).add(String(e.tokenId));
  }
}
// rows of other apps (a paper route) name issues of the issuing app
const main = [...want.entries()].sort((x, y) => y[1].size - x[1].size)[0];
for (const e of events) if (e.args?.issueId != null && !issuers.has(String(e.app).toLowerCase()) && main) main[1].add(String(e.args.issueId));
const fetchImpl = timedFetch(fetch, 15000);
let read = 0; let failed = 0;
for (const [a, ids] of want) {
  const own = (tables.issues[a] ||= {});
  // also the next ids after the snapshot's last, so issues published since read exactly
  const max = Math.max(...[...ids].map(Number));
  for (let i = max + 1; i <= max + 3; i++) ids.add(String(i));
  for (const id of [...ids].sort((x, y) => x - y)) {
    if (own[id] != null) continue;
    const got = await mintMedia(a, id, { rpcUrl, fetch: fetchImpl }).catch(() => null);
    const n = got && typeof got.text === 'string' ? ISSUE.exec(got.text.split('\n')[0])?.[1] : null;
    if (n) { own[id] = Number(n); read++; } else failed++;
  }
  tables.issues[a] = Object.fromEntries(Object.entries(own).sort((x, y) => x[0] - y[0]));
}
await writeFile(`${site}feed-tables.json`, `${JSON.stringify(tables)}\n`);
console.log(`issue-names: ${read} names read, ${failed} not readable`);
