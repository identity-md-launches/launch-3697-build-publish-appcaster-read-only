// Build-time: each app site's own icon. Opens the site, reads its <link rel="icon"> (file names
// may be hashed, so nothing is guessed), downloads that file into site/icons/ and writes
// site/icons.json: { "<site url>": "<file in site/icons/>" }. A site without an icon is left out
// (the page then draws a square tile with the app's first letter).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const apps = JSON.parse(await readFile(resolve(root, 'site/apps.json'), 'utf8'));
const written = JSON.parse(await readFile(resolve(root, 'site/written.json'), 'utf8'));
const sites = new Set();
for (const [k, a] of Object.entries(apps)) {
  const s = written[k]?.siteUrl || a.siteUrl;
  if (typeof s === 'string' && /^https:\/\//.test(s)) sites.add(s.replace(/\/+$/, ''));
}
sites.add('https://imd.fun'); // imd's own favicon: the swarm's mark and the launch link
const TYPES = { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/gif': 'gif' };
const out = {};
await mkdir(resolve(root, 'site/icons'), { recursive: true });
for (const site of [...sites].sort()) {
  try {
    const r = await fetch(site + '/', { redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const html = await r.text();
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
    const icon = links.find((l) => /\brel\s*=\s*["']?(?:shortcut\s+)?icon\b/i.test(l) && /\bhref\s*=/i.test(l));
    if (!icon) { console.log(site, 'no link rel=icon'); continue; }
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(icon)?.[1] ?? /\bhref\s*=\s*([^\s>]+)/i.exec(icon)?.[1];
    const url = new URL(href, r.url);
    let bytes; let type;
    if (url.protocol === 'data:') {
      const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(href);
      type = m[1]; bytes = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
    } else {
      const f = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!f.ok) { console.log(site, 'icon', f.status); continue; }
      type = (f.headers.get('content-type') || '').split(';')[0].trim();
      bytes = Buffer.from(await f.arrayBuffer());
    }
    const ext = TYPES[type] || (/\.(svg|png|ico|webp|jpg|gif)$/i.exec(url.pathname)?.[1]?.toLowerCase());
    if (!ext || bytes.length > 200000) { console.log(site, 'skipped icon', type, bytes.length); continue; }
    const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${ext}`;
    await writeFile(resolve(root, 'site/icons', name), bytes);
    out[site] = name;
    console.log(site, '->', url.href, type, bytes.length);
  } catch (e) { console.log(site, 'failed', e.message); }
}
await writeFile(resolve(root, 'site/icons.json'), JSON.stringify(out, null, 2) + '\n');
