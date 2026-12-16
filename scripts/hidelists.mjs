// appcaster: hide lists (https://hidelists.imd.site), the build's part.
//
// 1. The script is a pinned copy: https://hidelists.imd.site/hidelists.js is downloaded and kept as site/hidelists.js
//    only when its sha-256 is PINNED.sha256 (34,290 bytes). Any other file stops the build; nothing else is shipped.
//    The page loads ./hidelists.js from its own files, never from another site.
// 2. Both lists are read with that same script (run in a sandbox here, as the browser runs it), and the note ids they
//    hide are written into site/notes.json as "hidden", so the first draw already leaves those notes out.
//
//   node scripts/hidelists.mjs           download and check the script, read the lists, write site/notes.json
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PINNED = {
  url: 'https://hidelists.imd.site/hidelists.js',
  sha256: '2fadb02b047446ebe428879491d3c6fbd58869b74afd5212a8874b0d48329531',
  bytes: 34290,
};
/** The lists on the page's script tag (site/index.html data-lists), with their names. */
export const LISTS = [
  { id: 'b9c08bf8-dc01-4140-b2ce-554b816e095a', name: 'general' },
  { id: '88b52f3c-9b7d-4310-acd2-7534595882dc', name: 'trial' },
];
export const SIDENOTES = '0x6225e2eacdf209fa4c28c14e645135176b805898';
const REF = new RegExp(`^eip155:1:${SIDENOTES}/(0x[0-9a-f]{64})$`);

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
/** Throws unless `buf` is the pinned file, byte for byte. */
export function checkPinned(buf, pin = PINNED) {
  const got = sha256(buf);
  if (got !== pin.sha256 || buf.length !== pin.bytes) {
    throw new Error(`hidelists: ${pin.url} has sha-256 ${got} (${buf.length} bytes), not the pinned ${pin.sha256} (${pin.bytes} bytes). Nothing was built: a different file is never shipped.`);
  }
  return buf;
}

/**
 * The pinned script: downloaded and checked; when the download fails, the copy already in site/ is used if (and only
 * if) it is the pinned file. A download that answers with other bytes always stops the build.
 */
export async function pinnedScript({ root = ROOT, get = fetch, download = process.env.HIDELISTS_DOWNLOAD === '1' } = {}) {
  const file = path.join(root, 'site/hidelists.js');
  let buf = null; let fromNet = false;
  // the pinned copy already in site/ is used as it is (checked byte for byte): the script is not downloaded again
  if (!download) {
    const kept0 = await readFile(file).catch(() => null);
    if (kept0) { try { checkPinned(kept0); console.log('hidelists: using the pinned copy in site/hidelists.js (sha-256 checked, not downloaded again)'); return kept0; } catch { /* fetched below */ } }
  }
  try {
    const r = await get(PINNED.url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    buf = Buffer.from(await r.arrayBuffer()); fromNet = true;
  } catch (e) {
    const kept = await readFile(file).catch(() => null);
    if (!kept) throw new Error(`hidelists: ${PINNED.url} could not be downloaded (${e.message}) and site/hidelists.js is missing. Nothing was built.`);
    console.log(`hidelists: download failed (${e.message}); using the pinned copy in site/hidelists.js`);
    buf = kept;
  }
  try { checkPinned(buf); } catch (e) {
    // a downloaded file that is not the pinned one: the README says so (what was fetched), the build stops, and the
    // copy in site/ is left as it was
    if (fromNet) await recordPin(root, `The file fetched for the last build did not match the pin: it had sha-256 ${sha256(buf)} (${buf.length.toLocaleString('en-US')} bytes), so the build stopped and that file was not shipped.`);
    throw e;
  }
  if (fromNet) await recordPin(root, 'The file fetched for this build matched the pin.');
  if (fromNet) {
    const kept = await readFile(file).catch(() => null);
    if (!kept || !kept.equals(buf)) await writeFile(file, buf);
  }
  return buf;
}

/** The README's one sentence on the last download of the pinned script ("The file fetched for … build …."). */
export async function recordPin(root, sentence) {
  const file = path.join(root, 'README.md');
  const md = await readFile(file, 'utf8').catch(() => null);
  if (md == null) return false;
  const re = /The file fetched for (?:this|the last) build [^\n]*?(?:matched the pin\.|was not shipped\.)/;
  if (!re.test(md)) return false;
  const nu = md.replace(re, sentence);
  if (nu !== md) await writeFile(file, nu);
  return true;
}

/** Runs the pinned script in a sandbox with the browser's fetch, crypto and timers; returns its `hidelists` API. */
export function sandbox(src, extra = {}) {
  const G = { fetch, crypto: globalThis.crypto, setTimeout, clearTimeout, AbortController, TextDecoder, console, ...extra };
  vm.createContext(G);
  vm.runInContext(String(src), G, { filename: 'hidelists.js' });
  return G.hidelists;
}

/** Reads every list through the script's own heartbeat reader: { lists: [{id, name, read}], ids: {noteId: reason}, read }. */
export async function readHidden(api, lists = LISTS) {
  const out = { read: true, lists: [], ids: {}, at: new Date().toISOString() };
  for (const l of lists) {
    try {
      const got = await api.heartbeat(l.id);
      out.lists.push({ id: l.id, name: String(got?.name || l.name), read: true });
      for (const [ref, reason] of Object.entries(got?.hides || {})) {
        const m = REF.exec(String(ref).toLowerCase());
        if (m && !out.ids[m[1]]) out.ids[m[1]] = String(reason);
      }
    } catch (e) {
      out.read = false;
      out.lists.push({ id: l.id, name: l.name, read: false, error: String(e?.message || e) });
    }
  }
  return out;
}

/** The whole step: pinned script, lists, then "hidden" written into site/notes.json (the build's notes). */
export async function hidelistsStep({ root = ROOT } = {}) {
  const buf = await pinnedScript({ root });
  const hidden = await readHidden(sandbox(buf.toString('utf8')));
  const file = path.join(root, 'site/notes.json');
  const notes = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'));
  notes.hidden = hidden;
  await writeFile(file, `${JSON.stringify(notes)}\n`);
  const n = Object.keys(hidden.ids).length;
  console.log(`hidelists: pinned script ok (${PINNED.sha256.slice(0, 12)}…); lists ${hidden.lists.map((l) => `${l.name}${l.read ? '' : ' (could not be read)'}`).join(', ')}; ${n} hidden ${n === 1 ? 'note' : 'notes'}`);
  return hidden;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await hidelistsStep(); } catch (e) { console.error(e.message); process.exit(1); }
}
