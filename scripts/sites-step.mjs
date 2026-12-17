// Build step: read the sites again (scripts/sites.mjs) and check the read is not older than the chain snapshot.
// Writes the read's real time (readAt) and the chain's newest block when the read finished (readBlock, eth_blockNumber
// asked of the node right after scripts/sites.mjs) into site/sites.json and the README's "Sites read" line. Any failure
// stops the build with a message; the old sites file is never shipped quietly.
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

const NODES = [process.env.RPC_URL, 'https://rpc.mevblocker.io', 'https://ethereum-rpc.publicnode.com'].filter(Boolean);
/** The chain's newest block number, from the first node that answers (throws when none does). */
export async function headBlock(fetchImpl = globalThis.fetch, nodes = NODES) {
  for (const url of nodes) {
    for (let i = 0; i < 2; i++) {
      try {
        const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) });
        const n = parseInt((await r.json())?.result, 16);
        if (Number.isSafeInteger(n) && n > 0) return n;
      } catch { /* the next try */ }
    }
  }
  throw new Error('sites: no node answered eth_blockNumber after the site read; the build stops');
}

export async function sitesStep({ root, toBlock, toTime, run = true, head = headBlock }) {
  if (run) {
    const c = spawnSync(process.execPath, [resolve(root, 'scripts/sites.mjs')], { cwd: root, stdio: 'inherit', timeout: 20 * 60 * 1000 });
    if (c.status !== 0) throw new Error(`sites: reading the sites failed (exit ${c.status ?? c.signal}); the build stops and the last export stays`);
  }
  const file = resolve(root, 'site/sites.json');
  const sites = JSON.parse(await readFile(file, 'utf8'));
  if (run) { sites.readBlock = await head(); await writeFile(file, JSON.stringify(sites) + '\n'); }
  checkSitesFresh(sites, { toBlock, toTime });
  try {
    const readme = resolve(root, 'README.md');
    const t = await readFile(readme, 'utf8');
    const line = `<!-- sites -->${String(sites.readAt).slice(0, 16).replace('T', ' ')} UTC, block ${sites.readBlock}<!-- /sites -->`;
    const next = /<!-- sites -->[\s\S]*?<!-- \/sites -->/.test(t) ? t.replace(/<!-- sites -->[\s\S]*?<!-- \/sites -->/, line) : t;
    if (next !== t) await writeFile(readme, next);
  } catch { /* the README line is a convenience */ }
  return { readAt: sites.readAt, readBlock: sites.readBlock, buildBlock: sites.buildBlock, sites: (sites.sites || []).length };
}
