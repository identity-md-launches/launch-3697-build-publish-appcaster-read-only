// Build-time: the current picture of tokens whose picture changes (Swarmvent Calendar: a word token
// shows its door card until the swarm paints the door, then returns the painting). Reads each token's
// tokenURI now, records the image address it names (`img`) beside the cached picture in site/media.json,
// and when that address is new, caches a small copy (640px webp) under site/media/ named by its content.
// The feed groups and places pictures by `img`, so a cached .webp and the live address count as one.
// RPC: the public endpoint https://rpc.mevblocker.io unless RPC_URL is set. Read-only eth_call.
// node scripts/token-images.mjs [contract …]
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const RPC = process.env.RPC_URL || 'https://rpc.mevblocker.io';
const GATEWAYS = ['https://imd-ipfs.xyz/ipfs/', 'https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/', 'https://w3s.link/ipfs/'];
const APPS = process.argv.slice(2).length ? process.argv.slice(2) : ['0xa6c835f3791bea91820267155e1291b752128376'];
const mediaFile = resolve(root, 'site/media.json');
const raw = JSON.parse(await readFile(mediaFile, 'utf8'));
const media = raw.media || raw;
const sharp = (await import('sharp')).default;

let id = 0;
async function call(to, data) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'eth_call', params: [{ to, data }, 'latest'] }), signal: AbortSignal.timeout(20000) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
function abiString(hex) {
  const b = Buffer.from(hex.slice(2), 'hex');
  const off = Number(BigInt('0x' + b.subarray(0, 32).toString('hex')));
  const len = Number(BigInt('0x' + b.subarray(off, off + 32).toString('hex')));
  return b.subarray(off + 32, off + 32 + len).toString('utf8');
}
async function get(uri, max = 12 * 1024 * 1024) {
  if (/^data:/i.test(uri)) {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/is.exec(uri);
    return m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
  }
  const urls = /^ipfs:\/\//i.test(uri) ? GATEWAYS.map((g) => g + uri.replace(/^ipfs:\/\/(?:ipfs\/)?/i, '')) : [uri];
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) continue;
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length <= max) return b;
    } catch { /* next gateway */ }
  }
  throw new Error(`could not read ${uri.slice(0, 80)}`);
}
const canon = (u) => { const m = /^ipfs:\/\/(?:ipfs\/)?(.+)$/i.exec(u) || /^https:\/\/[^/]+\/ipfs\/(.+)$/i.exec(u); return m ? `ipfs/${m[1].replace(/\?.*$/, '')}` : u; };

// the tokens: every cached one of these apps, and every token id their events name
const tokens = new Map();
for (const k of Object.keys(media)) { const [kind, a, t] = k.split(':'); if (kind === 'mint' && APPS.includes(a)) tokens.set(k, [a, t]); }
try {
  const ev = JSON.parse(await readFile(resolve(root, 'site/events.json'), 'utf8'));
  for (const e of ev.events || ev) {
    const a = String(e?.contract || e?.app || '').toLowerCase(); const t = e?.tokenId ?? e?.args?.tokenId;
    if (APPS.includes(a) && t != null && /^\d+$/.test(String(t))) tokens.set(`mint:${a}:${t}`, [a, String(t)]);
  }
} catch { /* the cached ones only */ }
// a painted door's picture is the swarm's delivered result, already cached at build time
// (site/results.json, by delivery transaction): door N -> the DoorDelivered transaction of day N
const results = JSON.parse(await readFile(resolve(root, 'site/results.json'), 'utf8'));
const doorResult = new Map();
try {
  const ev = JSON.parse(await readFile(resolve(root, 'site/events.json'), 'utf8'));
  for (const e of ev.events || ev) {
    if (e?.event !== 'DoorDelivered' || !APPS.includes(String(e.contract || e.app).toLowerCase())) continue;
    const r = results[String(e.tx).toLowerCase()];
    if (r?.src && e.args?.day != null) doorResult.set(String(e.args.day), r.src);
  }
} catch { /* none */ }
const byImg = new Map(); // canonical image address -> cached file
for (const m of Object.values(media)) if (m?.img && m.src) byImg.set(canon(m.img), m.src);
let read = 0; let changed = 0; let failed = 0;
for (const [k, [a, t]] of tokens) {
  try {
    const uri = abiString(await call(a, '0xc87b56dd' + BigInt(t).toString(16).padStart(64, '0')));
    const meta = JSON.parse((await get(uri, 2 * 1024 * 1024)).toString('utf8'));
    const image = String(meta.image || meta.image_url || '');
    if (!image) continue;
    read++;
    const c = canon(image);
    const was = media[k] || {};
    if (was.img && canon(was.img) === c && was.src) continue;
    let src = byImg.get(c);
    // the painting (an artifacts/ file of the delivery) of door N: the delivered result's cached copy
    const door = /\bdoor\s+(\d+)/i.exec(String(meta.name || ''))?.[1];
    if (!src && door && /\/artifacts\//.test(image) && doorResult.has(door)) { src = doorResult.get(door); byImg.set(c, src); }
    // not painted yet: the door card already cached for this token is that address
    if (!src && was.src && !/\/artifacts\//.test(image)) { src = was.src; byImg.set(c, src); }
    if (!src) {
      const buf = await get(image);
      const out = await sharp(buf, { animated: false }).resize(640, 640, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      const name = `media/${createHash('sha256').update(out).digest('hex')}.webp`;
      if (!existsSync(resolve(root, 'site', name))) await writeFile(resolve(root, 'site', name), out);
      src = name; byImg.set(c, src);
    }
    if (was.src !== src) changed++;
    media[k] = { ...was, src, img: image, text: was.text ?? `${meta.name || ''}\n${meta.description || ''}`.trim() };
  } catch (e) { failed++; console.log('token', k, String(e.message || e).slice(0, 100)); }
}
await writeFile(mediaFile, JSON.stringify(raw) + '\n');
console.log(`token images: ${tokens.size} tokens, ${read} tokenURIs read, ${changed} pictures replaced, ${failed} failed, ${byImg.size} distinct images`);
