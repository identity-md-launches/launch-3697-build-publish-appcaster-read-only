// tokenURI reads over JSON-RPC and untrusted metadata parsing.
export const DEFAULT_RPC = 'https://rpc.mevblocker.io';
const ZERO = '0x0000000000000000000000000000000000000000';
const SEL_TOKEN_URI = '0xc87b56dd'; // tokenURI(uint256)
const SEL_URI = '0x0e89341c'; // uri(uint256) (ERC-1155)

export function encodeUintCall(selector, id) {
  return selector + BigInt(id).toString(16).padStart(64, '0');
}

/** Decode an ABI-encoded `string` return value. Returns null on anything malformed. */
export function decodeAbiString(hex, maxLen = 4 * 1024 * 1024) {
  if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]*$/.test(hex) || hex.length < 2 + 128) return null;
  const buf = Buffer.from(hex.slice(2), 'hex');
  const off = Number(BigInt('0x' + buf.subarray(0, 32).toString('hex')));
  if (!Number.isSafeInteger(off) || off + 32 > buf.length) return null;
  const len = Number(BigInt('0x' + buf.subarray(off, off + 32).toString('hex')));
  if (!Number.isSafeInteger(len) || len > maxLen || off + 32 + len > buf.length) return null;
  return buf.subarray(off + 32, off + 32 + len).toString('utf8');
}

export function makeRpc({ url = DEFAULT_RPC, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  let id = 0;
  return async function rpc(method, params) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      });
      if (!res.ok) throw new Error(`rpc HTTP ${res.status}`);
      const j = await res.json();
      if (j.error) throw new Error(`rpc error ${j.error.code}: ${j.error.message}`);
      return j.result;
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Read the token's URI at `block` (falling back to latest), trying tokenURI then uri. */
export async function readTokenUri(rpc, contract, tokenId, block) {
  const tags = [];
  if (Number.isSafeInteger(block) && block > 0) tags.push('0x' + block.toString(16));
  tags.push('latest');
  let lastErr = null;
  for (const sel of [SEL_TOKEN_URI, SEL_URI]) {
    for (const tag of tags) {
      try {
        const out = await rpc('eth_call', [{ to: contract, data: encodeUintCall(sel, tokenId) }, tag]);
        const s = decodeAbiString(out);
        if (s && s.trim()) {
          const hexId = BigInt(tokenId).toString(16).padStart(64, '0');
          return sel === SEL_URI ? s.replace(/\{id\}/gi, hexId) : s;
        }
      } catch (e) {
        lastErr = e;
      }
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

/**
 * Plain text only: no control or bidi characters, whitespace collapsed. Never HTML-parsed.
 * The whole text is kept by default: the card's clampText makes the 280-character preview
 * and its "more" toggle reveals the rest (the token URI itself is already size-bounded).
 */
export function cleanText(v, max = Infinity) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  let s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '');
  s = s.replace(/[ \t\r]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > max) s = s.slice(0, max - 1).trimEnd() + '…';
  return s;
}

/** JSON.parse, then once more without trailing commas (some on-chain metadata ends "},]}"). */
export function parseJsonLoose(s) {
  try { return JSON.parse(s); } catch { /* retry below */ }
  try { return JSON.parse(String(s).replace(/,(\s*[\]}])/g, '$1')); } catch { return null; }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Extract the visible <text> content of an SVG as plain text (never markup). */
export function svgText(svg) {
  if (typeof svg !== 'string') return '';
  const parts = [];
  const re = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let m;
  while ((m = re.exec(svg)) && parts.length < 40) {
    const t = decodeEntities(m[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (t) parts.push(t);
  }
  return cleanText(parts.join('\n'));
}

/**
 * Interpret fetched tokenURI bytes. Returns {image, imageData, text}.
 * `image` is a URI string to fetch in image context; `imageData` is inline SVG markup.
 */
export function parseMetadata(buf, mime = '') {
  const raw = buf.toString('utf8');
  const trimmed = raw.replace(/^﻿/, '').trim();
  if (/^image\//.test(mime) || /^<svg[\s>]|^<\?xml/i.test(trimmed)) {
    // tokenURI pointed straight at an image: not metadata. Only take its text.
    return { image: null, imageData: null, directImage: true, text: /<svg/i.test(trimmed) ? svgText(trimmed) : '' };
  }
  let j = null;
  if (trimmed.startsWith('{')) {
    j = parseJsonLoose(trimmed);
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) {
    if (/^text\/html/.test(mime) || /^<(!doctype|html)/i.test(trimmed)) return { image: null, imageData: null, text: '' };
    return { image: null, imageData: null, text: cleanText(trimmed) };
  }
  const pick = (...keys) => keys.map((k) => j[k]).find((v) => typeof v === 'string' && v.trim());
  const image = pick('image', 'image_url', 'imageUrl', 'imageURI') ?? null;
  const imageData = pick('image_data') ?? null;
  const name = cleanText(pick('name', 'title') ?? '');
  const desc = cleanText(pick('description') ?? '');
  let text = [name, desc].filter(Boolean).join('\n');
  if (!text && imageData) text = svgText(imageData);
  return { image, imageData, text: cleanText(text) };
}

/** Find NFT mints (Transfer / TransferSingle from the zero address) in snapshot events. */
export function findMints(events) {
  const out = [];
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || typeof e !== 'object') continue;
    const args = e.args && typeof e.args === 'object' ? e.args : {};
    const isTransfer = e.event === 'Transfer' || e.event === 'TransferSingle';
    if (!isTransfer) continue;
    const from = String(args.from ?? args._from ?? args[e.event === 'Transfer' ? 0 : 1] ?? '').toLowerCase();
    if (from !== ZERO) continue;
    const id = e.tokenId ?? args.tokenId ?? args._tokenId ?? args.id ?? args._id ?? (e.event === 'Transfer' ? args[2] : args[3]);
    if (id === undefined || id === null || !/^\d+$/.test(String(id))) continue; // ERC-20 mints have no id
    const app = String(e.app ?? '').toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(app)) continue;
    out.push({ app, tokenId: String(BigInt(String(id))), block: Number(e.block) || 0, time: Number(e.time) || 0, logIndex: Number(e.logIndex) || 0 });
  }
  return out;
}
