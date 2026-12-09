// A stub ENS Universal Resolver for offline tests: answers resolve(bytes,bytes) for addr(bytes32)
// and reverse(bytes,uint256) the way the mainnet contract does (ResolverNotFound revert for a
// name without a resolver, '' for an address without a primary name). Names in `offchain` answer
// with an EIP-3668 OffchainLookup revert first, served by a stub gateway.
import { keccak256 } from '../site/codec/keccak.mjs';
import { UNIVERSAL_RESOLVER, SEL_RESOLVE, SEL_REVERSE, SEL_ADDR, ERR_OFFCHAIN, namehash, encodeBytesArgs } from '../site/ens.mjs';

const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const enc = (s) => Buffer.from(s, 'utf8').toString('hex');
const bytesArg = (h, i) => { const off = parseInt(h.slice(i * 64, i * 64 + 64), 16) * 2; const len = parseInt(h.slice(off, off + 64), 16); return h.slice(off + 64, off + 64 + len * 2); };
function dnsDecode(hex) {
  const b = Buffer.from(hex, 'hex'); const labels = []; let i = 0;
  while (i < b.length && b[i] !== 0) { labels.push(b.subarray(i + 1, i + 1 + b[i]).toString('utf8')); i += 1 + b[i]; }
  return labels.join('.');
}
export const GATEWAY = 'https://gateway.example/{sender}/{data}.json';
export const CALLBACK = keccak256('resolveCallback(bytes,bytes)').slice(0, 10);

export function stubUR({ reverse = {}, forward = {}, offchain = new Set(), fail = new Set(), delay = {} } = {}) {
  const calls = [];
  const addrResult = (a) => '0x' + word(64) + word(a ? '0x' + a.slice(2) : 0) + word(32) + word('0x' + a.slice(2));
  const revert = (id, data) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data } }) });
  const ok = (id, result) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id, result }) });
  const forwardAnswer = (id, name) => {
    const a = forward[name];
    if (!a) return revert(id, '0x77209fe8' + word(32) + word(0)); // ResolverNotFound
    return ok(id, addrResult(a.toLowerCase()));
  };
  const fetch = async (url, opts) => {
    if (url.startsWith('https://gateway.example/')) {
      calls.push({ kind: 'gateway', url });
      const name = Buffer.from(url.split('/')[4].replace('.json', '').replace(/^0x/, ''), 'hex').toString('utf8');
      return { ok: true, json: async () => ({ data: '0x' + enc(name) }) };
    }
    const body = JSON.parse(opts.body);
    const { to, data } = body.params[0];
    if (to.toLowerCase() !== UNIVERSAL_RESOLVER) throw new Error(`unexpected target ${to}`);
    const h = data.slice(10);
    if (data.startsWith(SEL_REVERSE)) {
      const a = '0x' + bytesArg(h, 0);
      calls.push({ kind: 'reverse', addr: a });
      if (delay[a]) await new Promise((r) => setTimeout(r, delay[a]));
      if (fail.has(a)) return { ok: false, status: 502, text: async () => 'down' };
      const name = reverse[a] || '';
      return ok(body.id, '0x' + word(96) + word(0) + word(0) + word(Buffer.byteLength(name)) + enc(name).padEnd(Math.ceil(enc(name).length / 64) * 64, '0'));
    }
    if (data.startsWith(SEL_RESOLVE)) {
      const name = dnsDecode(bytesArg(h, 0));
      const inner = '0x' + bytesArg(h, 1);
      if (!inner.startsWith(SEL_ADDR) || inner.slice(10) !== namehash(name).slice(2)) throw new Error('bad inner call');
      calls.push({ kind: 'resolve', name });
      if (delay[name]) await new Promise((r) => setTimeout(r, delay[name]));
      if (fail.has(name)) return { ok: false, status: 502, text: async () => 'down' };
      if (offchain.has(name)) {
        // OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callback, bytes extraData)
        const urls = word(1) + word(32) + word(GATEWAY.length) + enc(GATEWAY).padEnd(Math.ceil(GATEWAY.length / 32) * 64, '0');
        const callData = enc(name); const extra = enc(name);
        const pad = (x) => x.padEnd(Math.ceil(x.length / 64) * 64, '0');
        const head = word('0x' + UNIVERSAL_RESOLVER.slice(2)) + word(160) + word(160 + urls.length / 2)
          + CALLBACK.slice(2).padEnd(64, '0') + word(160 + urls.length / 2 + 32 + pad(callData).length / 2);
        return revert(body.id, ERR_OFFCHAIN + head + urls + word(callData.length / 2) + pad(callData) + word(extra.length / 2) + pad(extra));
      }
      return forwardAnswer(body.id, name);
    }
    if (data.startsWith(CALLBACK)) {
      const name = Buffer.from(bytesArg(h, 0), 'hex').toString('utf8');
      calls.push({ kind: 'callback', name });
      return forwardAnswer(body.id, name);
    }
    throw new Error('unexpected call');
  };
  return { fetch, calls };
}
export { encodeBytesArgs };
