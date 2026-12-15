// Build-time: the original image address of every cached mint picture that has none recorded (IMD Daily's issues,
// for one). Reads the token's tokenURI (or ERC-1155 uri), its metadata's image, and stores that address beside the
// cached copy as media.json's `img`, so a picture's "open the original" button opens the token's own file from the
// first click. A token whose metadata gives no fetchable address (an on-chain data: picture, a read that fails) is
// left without one: the page then waits for its live read before the button opens anything.
// node scripts/originals.mjs [--rpc URL]   (BUDGET: seconds, default 120)
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fetchUri } from './media/fetch.mjs';
import { makeRpc, readTokenUri, parseMetadata, DEFAULT_RPC } from './media/token.mjs';

const root = resolve(import.meta.dirname, '..');
const file = resolve(root, 'site/media.json');
const i = process.argv.indexOf('--rpc');
const rpc = makeRpc({ url: i > 0 ? process.argv[i + 1] : (process.env.RPC_URL || DEFAULT_RPC), timeoutMs: 20000 });
const raw = await readFile(file, 'utf8');
const media = JSON.parse(raw);
/** An address worth storing: ipfs or https, not a data: picture (those are the token's own bytes, opened as such live). */
export const storable = (u) => typeof u === 'string' && u.length <= 2048 && /^(?:ipfs:\/\/|https:\/\/)/i.test(u.trim());
const todo = Object.entries(media).filter(([k, v]) => k.startsWith('mint:') && v && typeof v === 'object' && v.src && !v.img);
const over = Date.now() + (Number(process.env.BUDGET) || 120) * 1000;
let at = 0; let ok = 0; let none = 0; let fail = 0;
async function worker() {
  while (at < todo.length && Date.now() < over) {
    const [k, v] = todo[at++];
    const [, app, id] = k.split(':');
    try {
      const uri = await readTokenUri(rpc, app, id);
      if (!uri) { none++; continue; }
      const meta = await fetchUri(uri, { maxBytes: 512 * 1024, timeoutMs: 20000 });
      const img = parseMetadata(meta.buf, meta.type)?.image;
      if (storable(img)) { v.img = img.trim(); ok++; } else none++;
    } catch { fail++; }
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
await writeFile(file, JSON.stringify(media) + (raw.endsWith('\n') ? '\n' : ''));
console.log(`originals: ${ok} addresses recorded, ${none} without one, ${fail} unread, ${todo.length - at} left for the next run`);
