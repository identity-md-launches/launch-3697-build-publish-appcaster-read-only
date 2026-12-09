// Build-time: tokens whose metadata has an animation_url (a video) keep it beside their poster.
// For each given token: tokenURI -> metadata; its image becomes the poster (cached under site/media/
// as webp), its animation_url is recorded as `video` in site/media.json. The video file itself is never
// downloaded or bundled: the page loads it only when the visitor presses play.
// usage: RPC_URL=<ethereum rpc> node scripts/videos.mjs <contract> <tokenId>...
// (default RPC: https://rpc.mevblocker.io)
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { fromMetadata, IPFS_GATEWAY } from '../site/live.mjs';

const root = resolve(import.meta.dirname, '..');
const RPC = process.env.RPC_URL || 'https://rpc.mevblocker.io';
const [contract, ...ids] = process.argv.slice(2);
if (!/^0x[0-9a-fA-F]{40}$/.test(contract || '') || !ids.length) throw new Error('usage: node scripts/videos.mjs <contract> <tokenId>...');
const gw = (u) => (u.startsWith('ipfs://') ? IPFS_GATEWAY + u.slice(7).replace(/^ipfs\//, '') : u);
const VIDEO = /^ipfs:\/\/(?:ipfs\/)?[A-Za-z0-9]{46,}\/[A-Za-z0-9._\-/]+\.(mp4|webm)$|^https:\/\/[^\s"'<>]+\.(mp4|webm)$/;
const mediaFile = resolve(root, 'site/media.json');
const media = JSON.parse(await readFile(mediaFile, 'utf8'));
for (const id of ids) {
  const data = '0xc87b56dd' + BigInt(id).toString(16).padStart(64, '0');
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: contract, data }, 'latest'] }) });
  const hex = (await r.json()).result.slice(2);
  const b = Buffer.from(hex, 'hex');
  const uri = b.subarray(64, 64 + parseInt(b.subarray(32, 64).toString('hex'), 16)).toString();
  const meta = uri.startsWith('data:application/json;base64,') ? JSON.parse(Buffer.from(uri.split(',')[1], 'base64').toString()) : await (await fetch(gw(uri))).json();
  const video = typeof meta.animation_url === 'string' && VIDEO.test(meta.animation_url.trim()) ? meta.animation_url.trim() : null;
  const { text } = fromMetadata(meta);
  if (!video || typeof meta.image !== 'string') { console.log(id, 'no video'); continue; }
  const img = Buffer.from(await (await fetch(gw(meta.image))).arrayBuffer());
  const webp = await sharp(img).resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const name = createHash('sha256').update(webp).digest('hex') + '.webp';
  await writeFile(resolve(root, 'site/media', name), webp);
  media[`mint:${contract.toLowerCase()}:${id}`] = { src: `media/${name}`, text, video };
  console.log(id, `media/${name}`, webp.length, video);
}
await writeFile(mediaFile, JSON.stringify(media, null, 2) + '\n');
