#!/usr/bin/env node
// Applies data/reviewed.json (one-line descriptions and event sentences, read from each app's
// source repository) onto site/apps.json. Only description and templates are written.
import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('..', import.meta.url);
const apps = JSON.parse(await readFile(new URL('site/apps.json', root), 'utf8'));
const reviewed = JSON.parse(await readFile(new URL('data/reviewed.json', root), 'utf8'));
let n = 0;
for (const [addr, r] of Object.entries(reviewed)) {
  if (!addr.startsWith('0x')) continue;
  const a = apps[addr];
  if (!a) { console.error(`reviewed: ${addr} is not in apps.json`); continue; }
  if (r.description) a.description = r.description;
  if (r.templates) a.templates = { ...(a.templates || {}), ...r.templates };
  n++;
}
await writeFile(new URL('site/apps.json', root), JSON.stringify(apps, null, 2) + '\n');
console.log(`reviewed: applied to ${n} apps`);
