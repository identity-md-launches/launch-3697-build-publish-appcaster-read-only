// Bounded, public-only fetching of untrusted URLs (https, ipfs, ar, data:).
import { isIP } from 'node:net';

export const IPFS_GATEWAYS = ['https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/', 'https://w3s.link/ipfs/'];
export const ARWEAVE_GATEWAY = 'https://arweave.net/';

const CID_RE = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,})(\/.*)?$/;

function isPrivateIPv4(ip) {
  const p = ip.split('.').map(Number);
  return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 169 && p[1] === 254) ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
}

/** True when a URL is an https URL on a public-looking host. */
export function isPublicHttps(u) {
  let url;
  try { url = new URL(u); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      host.endsWith('.internal') || host.endsWith('.home.arpa') || !host.includes('.') && isIP(host) === 0) return false;
  const v = isIP(host);
  if (v === 4) return !isPrivateIPv4(host);
  if (v === 6) return false; // no raw IPv6 literals
  return true;
}

/**
 * Turn a token/metadata URI into candidate fetchable https URLs (gateways for ipfs/ar),
 * or a parsed data: URI. Returns {data:{mime,buf}} | {urls:[...]} | null.
 */
export function resolveUri(uri, { maxDataBytes = 4 * 1024 * 1024 } = {}) {
  if (typeof uri !== 'string') return null;
  const s = uri.trim();
  if (!s) return null;
  if (/^data:/i.test(s)) {
    if (s.length > maxDataBytes * 1.4 + 256) return null;
    const comma = s.indexOf(',');
    if (comma < 0) return null;
    const meta = s.slice(5, comma).toLowerCase();
    const body = s.slice(comma + 1);
    const base64 = /;base64$/.test(meta) || meta.split(';').includes('base64');
    const mime = meta.split(';')[0].trim() || 'text/plain';
    let buf;
    try {
      buf = base64 ? Buffer.from(body.replace(/\s+/g, ''), 'base64') : Buffer.from(decodeURIComponent(body), 'utf8');
    } catch {
      buf = Buffer.from(body, 'utf8');
    }
    if (buf.length > maxDataBytes) return null;
    return { data: { mime, buf } };
  }
  let ipfsPath = null;
  if (/^ipfs:\/\//i.test(s)) ipfsPath = s.slice(7).replace(/^ipfs\//i, '');
  else if (CID_RE.test(s)) ipfsPath = s;
  else {
    const m = s.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/i);
    if (m) ipfsPath = m[1];
  }
  if (ipfsPath) {
    if (!CID_RE.test(ipfsPath.split(/[?#]/)[0])) return null;
    return { urls: IPFS_GATEWAYS.map((g) => g + ipfsPath) };
  }
  if (/^ar:\/\//i.test(s)) {
    const id = s.slice(5);
    return /^[A-Za-z0-9_-]{43}(\/.*)?$/.test(id) ? { urls: [ARWEAVE_GATEWAY + id] } : null;
  }
  if (isPublicHttps(s)) return { urls: [s] };
  return null;
}

/**
 * GET a public https URL with a time limit, byte cap and checked redirects.
 * Returns {buf, type, url} or throws.
 */
export async function boundedGet(url, { fetchImpl = globalThis.fetch, maxBytes = 8 * 1024 * 1024, timeoutMs = 20000, maxRedirects = 3 } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isPublicHttps(current)) throw new Error(`refused url ${current}`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(current, {
        redirect: 'manual', signal: ctrl.signal,
        headers: { 'user-agent': 'appcaster-media-cache/1', accept: '*/*' },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`redirect without location from ${current}`);
        current = new URL(loc, current).toString();
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${current}`);
      const declared = Number(res.headers.get('content-length') || 0);
      if (declared > maxBytes) throw new Error(`oversize (${declared} > ${maxBytes}) ${current}`);
      const chunks = [];
      let total = 0;
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > maxBytes) {
            ctrl.abort();
            throw new Error(`oversize (> ${maxBytes}) ${current}`);
          }
          chunks.push(Buffer.from(value));
        }
      } else {
        const ab = Buffer.from(await res.arrayBuffer());
        if (ab.length > maxBytes) throw new Error(`oversize (> ${maxBytes}) ${current}`);
        chunks.push(ab);
      }
      return { buf: Buffer.concat(chunks), type: (res.headers.get('content-type') || '').toLowerCase(), url: current };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`too many redirects from ${url}`);
}

/** Fetch a URI (any supported scheme), trying each gateway in turn. */
export async function fetchUri(uri, opts = {}) {
  const r = resolveUri(uri, { maxDataBytes: opts.maxBytes });
  if (!r) throw new Error(`unsupported or refused uri ${String(uri).slice(0, 80)}`);
  if (r.data) return { buf: r.data.buf, type: r.data.mime, url: 'data:' };
  let lastErr;
  for (const u of r.urls) {
    try {
      return await boundedGet(u, opts);
    } catch (e) {
      lastErr = e;
      if (/oversize/.test(e.message)) break; // same bytes on every gateway
    }
  }
  throw lastErr;
}
