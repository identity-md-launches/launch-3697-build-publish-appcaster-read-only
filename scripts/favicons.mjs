// Build-time: each app site's own icon. Opens the site, reads its <link rel="icon"> (relative addresses resolved
// against the page; svg, png or ico), else its /favicon.ico, downloads that file as it is into site/icons/ and writes
// site/icons.json: { "<site url>": "<file in site/icons/>" }. A site without either is left out (the page then draws
// a square tile with the app's first letter).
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
// only svg, png and ico are taken, as the site serves them (its own file, never redrawn)
const TYPES = { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };
/** The kind of an icon file from its bytes and address: svg, png or ico, else null (an html 404 page is not an icon). */
export function iconKind(bytes, type, path) {
  const ext = TYPES[type] || /\.(svg|png|ico)$/i.exec(path || '')?.[1]?.toLowerCase() || null;
  if (!bytes?.length || bytes.length > 200000) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'ico';
  const head = bytes.subarray(0, 512).toString('utf8');
  if (/<svg[\s>]/i.test(bytes.toString('utf8')) && !/<html[\s>]/i.test(head)) return /<script|\son\w+\s*=|javascript:/i.test(bytes.toString('utf8')) ? null : 'svg';
  return ext === 'ico' && !/<html/i.test(head) ? 'ico' : null;
}
/** A site's icon: its page's <link rel="icon"> (relative addresses resolved against the page), else /favicon.ico. */
export async function readIcon(site) {
  const r = await fetch(site + '/', { redirect: 'follow', signal: AbortSignal.timeout(20000) });
  const html = r.ok ? (await r.text()).slice(0, 300000) : '';
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const rels = links.filter((l) => /\brel\s*=\s*["']?(?:shortcut\s+)?icon\b/i.test(l) && /\bhref\s*=/i.test(l));
  const hrefs = rels.map((l) => /\bhref\s*=\s*["']([^"']+)["']/i.exec(l)?.[1] ?? /\bhref\s*=\s*([^\s>]+)/i.exec(l)?.[1]).filter(Boolean);
  const tries = [...hrefs.map((h) => ({ href: h, from: 'link' })), { href: '/favicon.ico', from: 'favicon.ico' }];
  for (const t of tries) {
    let bytes; let type; let url;
    try {
      if (/^data:/i.test(t.href)) {
        const m = /^data:([^;,]+)(;base64)?,(.*)$/is.exec(t.href); if (!m) continue;
        type = m[1].toLowerCase(); bytes = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
      } else {
        url = new URL(t.href, r.url || site + '/');
        if (url.protocol !== 'https:') continue;
        const f = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
        if (!f.ok) continue;
        type = (f.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        bytes = Buffer.from(await f.arrayBuffer());
      }
    } catch { continue; }
    const kind = iconKind(bytes, type, url?.pathname);
    if (kind) return { bytes, kind, from: t.from, url: url?.href || 'data:' };
  }
  return null;
}
const out = {};
if (import.meta.url === `file://${process.argv[1]}`) {
  // a site that could not be reached keeps the file the last run read from it (never a redrawn one)
  const { existsSync } = await import('node:fs');
  const prev = existsSync(resolve(root, 'site/icons.json')) ? JSON.parse(await readFile(resolve(root, 'site/icons.json'), 'utf8')) : {};
  await mkdir(resolve(root, 'site/icons'), { recursive: true });
  for (const site of [...sites].sort()) {
    try {
      const got = await readIcon(site);
      if (!got) { console.log(site, 'no icon (letter tile)'); continue; }
      const name = `${createHash('sha256').update(got.bytes).digest('hex').slice(0, 16)}.${got.kind}`;
      await writeFile(resolve(root, 'site/icons', name), got.bytes);
      out[site] = name;
      console.log(site, '->', got.url, got.from, got.bytes.length);
    } catch (e) { if (prev[site] && existsSync(resolve(root, 'site/icons', prev[site]))) out[site] = prev[site]; console.log(site, 'failed', e.message); }
  }
  // icon files no app uses any more go
  const { readdir, unlink } = await import('node:fs/promises');
  const used = new Set(Object.values(out));
  for (const f of await readdir(resolve(root, 'site/icons'))) if (!used.has(f)) await unlink(resolve(root, 'site/icons', f));
  await writeFile(resolve(root, 'site/icons.json'), JSON.stringify(out, null, 2) + '\n');
}
