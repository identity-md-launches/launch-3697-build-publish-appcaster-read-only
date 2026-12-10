// The same picture under two addresses: a swarm work row names its picture by the SHA-256 of the
// delivered file (the explorer's artifact hash, site/sites.json work[].pic), a minted token by the image
// address its tokenURI gives (site/media.json "img"). This reads the bytes of every image address the
// work rows' orderer apps' tokens (and the delivered results) name, hashes them, and writes
// site/pic-alias.json {sha256: image address}, so the feed knows a work row and a token row show one
// picture (point 2: shown large once). Read-only; images that fail to load are left out.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rd = async (f) => JSON.parse(await readFile(resolve(root, 'site', f), 'utf8'));
const GATEWAYS = ['https://imd-ipfs.xyz/ipfs/', 'https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/'];
const lc = (a) => String(a || '').toLowerCase();

const sites = await rd('sites.json');
const media = await rd('media.json');
const results = await rd('results.json').catch(() => ({}));
const out = await rd('pic-alias.json').catch(() => ({}));
const want = new Set((sites.work || []).filter((w) => w.pic).map((w) => w.pic));
const orderers = new Set((sites.work || []).filter((w) => w.pic).map((w) => lc(w.orderer)));
const addrs = new Set();
for (const [k, m] of Object.entries(media)) {
  const app = lc(k.split(':')[1]);
  if (k.startsWith('mint:') && orderers.has(app) && m && typeof m.img === 'string' && /^ipfs:\/\//.test(m.img)) addrs.add(m.img);
}
for (const r of Object.values(results)) if (r && typeof r.img === 'string' && /^ipfs:\/\//.test(r.img) && orderers.has(lc(r.app))) addrs.add(r.img);
const known = new Set(Object.values(out));
const list = [...addrs].filter((a) => !known.has(a)).slice(0, 120);
console.log(`pic-alias: ${want.size} work pictures, ${addrs.size} token/result image addresses, ${list.length} to hash`);
async function bytes(addr) {
  const p = addr.replace(/^ipfs:\/\/(?:ipfs\/)?/, '');
  for (const g of GATEWAYS) {
    try {
      const r = await fetch(g + p, { signal: AbortSignal.timeout(30000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
    } catch { /* next gateway */ }
  }
  return null;
}
let i = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < list.length) {
    const a = list[i++];
    const b = await bytes(a);
    if (!b) continue;
    const sha = createHash('sha256').update(b).digest('hex');
    if (want.has(sha)) out[sha] = a;
  }
}));
await writeFile(resolve(root, 'site/pic-alias.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`pic-alias: ${Object.keys(out).length} work pictures linked to a token image address`);
