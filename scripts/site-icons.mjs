// Build-time: each listed site's own favicon, read from its page (<link rel="icon">, else /favicon.ico),
// and a real screenshot for sites that have none (Playwright, when PLAYWRIGHT points at its package).
// Writes site/media/favicons/{sha256-12}.{ext} (identical icons share one file) and
// site/site-icons.json: { icons: { "<host>": "media/favicons/<file>" }, shots: { "<host>": "media/sites/<file>" } }.
// A site without an icon is left out: the page draws a letter tile. titles: { "<host>": "<its page's title>" }.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pageTitle } from '../site/site-link.mjs';
import { iconKind } from './favicons.mjs';

const root = resolve(import.meta.dirname, '..');
const src = JSON.parse(await readFile(resolve(root, 'site/sites.json'), 'utf8'));
const outFile = resolve(root, 'site/site-icons.json');
const prev = existsSync(outFile) ? JSON.parse(await readFile(outFile, 'utf8')) : { icons: {}, shots: {} };
const hosts = new Map();
for (const s of src.sites || []) if (s?.host && s.url) hosts.set(s.host, s);
for (const l of src.linked || []) if (l?.host && !hosts.has(l.host)) hosts.set(l.host, l);
for (const l of Object.values(src.appSites || {})) if (l?.host && !hosts.has(l.host)) hosts.set(l.host, { host: l.host, url: `https://${l.host}` });
await mkdir(resolve(root, 'site/media/favicons'), { recursive: true });
const icons = { ...(prev.icons || {}) };
const shots = { ...(prev.shots || {}) };
// titles are read again when the site has a newer version than the one the title came from
const titles = { ...(prev.titles || {}) }; const titleJob = { ...(prev.titleJob || {}) };
const MAX = 64 * 1024;

/**
 * The site's icon, read again on every run from its page: each declared <link rel="icon"> in order (relative
 * addresses resolved against the page), then apple-touch-icon, then /favicon.ico; the first that is an svg, png or
 * ico is stored byte for byte. null: the page was read and none worked (the letter tile). Throws when the page
 * itself could not be read (the entry kept from the last run stays, if it is one of the site's own files).
 */
async function iconOf(site) {
  const r = await fetch(site.url.replace(/\/+$/, '') + '/', { redirect: 'follow', signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`page ${r.status}`);
  const html = (await r.text()).slice(0, 200000);
  const t = pageTitle(html); if (t) titles[site.host] = t;
  titleJob[site.host] = site.job || 1;
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const hrefOf = (l) => /\bhref\s*=\s*["']([^"']+)["']/i.exec(l)?.[1] ?? /\bhref\s*=\s*([^\s>]+)/i.exec(l)?.[1];
  const declared = [
    ...links.filter((l) => /\brel\s*=\s*["']?(?:shortcut\s+)?icon\b/i.test(l) && /\bhref\s*=/i.test(l)),
    ...links.filter((l) => /\brel\s*=\s*["']?apple-touch-icon/i.test(l) && /\bhref\s*=/i.test(l)),
  ].map(hrefOf).filter(Boolean);
  // the page's own icon links first, /favicon.ico only after they all failed; only svg, png and ico, as served
  for (const href of [...new Set(declared), '/favicon.ico']) {
    try { const p = await oneIcon(href, r.url); if (p) return p; } catch { /* the next one */ }
  }
  return null;
}
async function oneIcon(href, base) {
  let bytes; let type; let url = null;
  if (/^data:/i.test(href)) {
    const m = /^data:([^;,]+)(;base64)?,(.*)$/is.exec(href);
    if (!m) return null;
    type = m[1].toLowerCase();
    bytes = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
  } else {
    url = new URL(href, base);
    if (url.protocol !== 'https:') return null;
    const f = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(12000) });
    if (!f.ok) return null;
    type = String(f.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    bytes = Buffer.from(await f.arrayBuffer());
  }
  // svg, png or ico by its bytes (an html "not found" page is not an icon; an svg with script is refused)
  const ext = iconKind(bytes, type, url?.pathname);
  if (!ext || !bytes.length || bytes.length > MAX) return null;
  const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.${ext}`;
  const file = resolve(root, 'site/media/favicons', name);
  if (!existsSync(file)) await writeFile(file, bytes);
  return `media/favicons/${name}`;
}

// the newest first; a run stops asking after BUDGET seconds (default 60) and the next run goes on from there
// SHOT_HOSTS (a screenshot run) reads no titles and no icons: the names already shown stay as they are
// every site is read again (an icon file can change without a new version); the ones not reached in time keep last run's
const list = (process.env.SHOT_HOSTS ? [] : [...hosts.values()]).sort((a, b) => (b.at ?? 9e9) - (a.at ?? 9e9));
const over = Date.now() + (Number(process.env.BUDGET) || 150) * 1000;
let ok = 0; let fail = 0; let i = 0;
async function worker() {
  while (i < list.length && Date.now() < over) {
    const s = list[i++];
    try { const p = await iconOf(s); if (p) { icons[s.host] = p; ok++; } else { delete icons[s.host]; fail++; } } catch { fail++; }
  }
}
await Promise.all(Array.from({ length: 12 }, worker));
console.log(`titles: ${Object.keys(titles).length}`);
console.log(`favicons: ${ok} read, ${fail} without one, ${Object.keys(icons).length} known of ${hosts.size} sites`);

// real screenshots for sites in the feed that have none (the "imd christmas tree" case)
// the feed's site rows without a screenshot (from the last build's data/swarm-feed.json), or SHOT_HOSTS
let want = (process.env.SHOT_HOSTS || '').split(',').filter(Boolean);
const feedFile = resolve(root, 'dist/data/swarm-feed.json');
if (!want.length && existsSync(feedFile)) {
  const rows = JSON.parse(await readFile(feedFile, 'utf8')).rows || [];
  want = [...new Set(rows.filter((r) => r.host && !r.thumb).map((r) => r.host))];
}
// and the site of every app that has one but no screenshot of its own (a launch without a preview, such as Sidenotes):
// split.mjs gives that app the site's screenshot, as other apps get theirs from their launch
if (!process.env.SHOT_HOSTS) {
  const apps = JSON.parse(await readFile(resolve(root, 'site/apps.json'), 'utf8'));
  const media = existsSync(resolve(root, 'site/media.json')) ? JSON.parse(await readFile(resolve(root, 'site/media.json'), 'utf8')) : {};
  for (const [a, x] of Object.entries(apps)) {
    if (x?.previewUrl || media[`preview:${a}`]?.src) continue;
    try { const u = new URL(x.siteUrl); if (u.protocol === 'https:' && /\.imd\.site$/.test(u.host) && !want.includes(u.host)) want.push(u.host.toLowerCase()); } catch { /* no site */ }
  }
}
want = want.filter((h) => !shots[h]);
if (want.length && process.env.PLAYWRIGHT) {
  try {
    const { chromium } = await import(process.env.PLAYWRIGHT);
    const sharp = (await import('sharp')).default;
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await mkdir(resolve(root, 'site/media/sites'), { recursive: true });
    for (const host of want) {
      try {
        await page.goto(`https://${host}/`, { waitUntil: 'load', timeout: 30000 });
        await page.waitForTimeout(2500);
        const png = await page.screenshot({ type: 'png' });
        const webp = await sharp(png).resize(320).webp({ quality: 72 }).toBuffer();
        const name = `${createHash('sha256').update(webp).digest('hex').slice(0, 16)}.webp`;
        await writeFile(resolve(root, 'site/media/sites', name), webp);
        shots[host] = `media/sites/${name}`;
        console.log('screenshot', host, name, webp.length);
      } catch (e) { console.log('screenshot failed', host, String(e.message || e).slice(0, 120)); }
    }
    await browser.close();
  } catch (e) { console.log('no browser for screenshots:', String(e.message || e).slice(0, 200)); }
}
// only the sites' own files: an entry from an older run that was converted (a 40 px webp, a jpg or gif) is dropped, so
// that site shows its letter tile until its own svg, png or ico is read
{
  const { unlink } = await import('node:fs/promises');
  const used = new Set();
  for (const [host, p] of Object.entries(icons)) {
    if (/\.(svg|png|ico)$/.test(p) && existsSync(resolve(root, 'site', p))) used.add(p); else delete icons[host];
  }
  const { readdir } = await import('node:fs/promises');
  for (const f of await readdir(resolve(root, 'site/media/favicons'))) if (!used.has(`media/favicons/${f}`)) await unlink(resolve(root, 'site/media/favicons', f));
}
await writeFile(outFile, JSON.stringify({ readAt: new Date().toISOString(), icons, shots, titles, titleJob }, null, 0) + '\n');
