// Build step: read the sites again (scripts/sites.mjs) and check the read is not older than the chain snapshot.
// Writes the read's real time (readAt) and the chain block it was made at (readBlock) into site/sites.json and the
// README's snapshot line. Any failure stops the build with a message; the old sites file is never shipped quietly.
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** Throws when the site read is older than the rest of the snapshot (the chain read up to toBlock at toTime). */
export function checkSitesFresh(sites, { toBlock, toTime }) {
  const at = Date.parse(sites?.readAt ?? '');
  if (!Number.isFinite(at)) throw new Error('sites: site/sites.json has no read time (readAt); the build stops');
  if (Number.isFinite(Number(toTime)) && at / 1000 < Number(toTime)) {
    throw new Error(`sites: the site read (${sites.readAt}) is older than the chain snapshot (block ${toBlock}, ${new Date(Number(toTime) * 1000).toISOString()}); the build stops. Run node scripts/sites.mjs.`);
  }
  if (Number(sites.readBlock) > 0 && Number(toBlock) > 0 && Number(sites.readBlock) < Number(toBlock)) {
    throw new Error(`sites: the site read was made at block ${sites.readBlock}, before the chain snapshot's block ${toBlock}; the build stops`);
  }
  return true;
}

export async function sitesStep({ root, toBlock, toTime, run = true }) {
  if (run) {
    const c = spawnSync(process.execPath, [resolve(root, 'scripts/sites.mjs')], { cwd: root, stdio: 'inherit', timeout: 20 * 60 * 1000 });
    if (c.status !== 0) throw new Error(`sites: reading the sites failed (exit ${c.status ?? c.signal}); the build stops and the last export stays`);
  }
  const file = resolve(root, 'site/sites.json');
  const sites = JSON.parse(await readFile(file, 'utf8'));
  if (run) { sites.readBlock = Number(toBlock) || null; await writeFile(file, JSON.stringify(sites) + '\n'); }
  checkSitesFresh(sites, { toBlock, toTime });
  try {
    const readme = resolve(root, 'README.md');
    const t = await readFile(readme, 'utf8');
    const line = `<!-- sites -->sites read ${String(sites.readAt).slice(0, 16).replace('T', ' ')} UTC at block ${sites.readBlock}<!-- /sites -->`;
    const next = /<!-- sites -->[\s\S]*?<!-- \/sites -->/.test(t) ? t.replace(/<!-- sites -->[\s\S]*?<!-- \/sites -->/, line) : t;
    if (next !== t) await writeFile(readme, next);
  } catch { /* the README line is a convenience */ }
  return { readAt: sites.readAt, readBlock: sites.readBlock, buildBlock: sites.buildBlock, sites: (sites.sites || []).length };
}
