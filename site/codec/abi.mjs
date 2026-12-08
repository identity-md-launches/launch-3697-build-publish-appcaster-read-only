// Minimal ABI event decoder for verified ABI declarations. Dependency free, browser and Node.
// Values: address -> lowercase hex, integers -> decimal strings, bool -> boolean,
// string -> plain text, bytes/bytesN -> 0x hex, arrays -> arrays, tuples -> objects.
// Indexed dynamic values (string, bytes, arrays, tuples) are only available as their topic hash.

import { keccak256 } from './keccak.mjs';

export { keccak256 };

export function hexToBytes(hex) {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (h.length % 2 || /[^0-9a-fA-F]/.test(h)) throw new Error('invalid hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

export function bytesToHex(bytes) {
  let s = '0x';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

function arraySuffix(type) {
  const m = /^(.*)\[(\d*)\]$/.exec(type);
  return m ? { inner: m[1], length: m[2] === '' ? null : Number(m[2]) } : null;
}

function normalizeBase(type) {
  if (type === 'uint') return 'uint256';
  if (type === 'int') return 'int256';
  return type;
}

/** Canonical type string used in the event signature. */
export function canonicalType(param) {
  const arr = arraySuffix(param.type);
  if (arr) {
    return canonicalType({ ...param, type: arr.inner }) + `[${arr.length ?? ''}]`;
  }
  if (param.type === 'tuple') {
    return '(' + (param.components || []).map(canonicalType).join(',') + ')';
  }
  return normalizeBase(param.type);
}

export function eventSignature(item) {
  return `${item.name}(${(item.inputs || []).map(canonicalType).join(',')})`;
}

export function eventTopic(item) {
  return keccak256(eventSignature(item));
}

function isDynamic(param) {
  const arr = arraySuffix(param.type);
  if (arr) return arr.length === null || isDynamic({ ...param, type: arr.inner });
  if (param.type === 'tuple') return (param.components || []).some(isDynamic);
  return param.type === 'string' || param.type === 'bytes';
}

function headSize(param) {
  if (isDynamic(param)) return 32;
  const arr = arraySuffix(param.type);
  if (arr) return arr.length * headSize({ ...param, type: arr.inner });
  if (param.type === 'tuple') return (param.components || []).reduce((n, c) => n + headSize(c), 0);
  return 32;
}

function word(data, at) {
  if (at < 0 || at + 32 > data.length) throw new Error('abi: read out of bounds');
  return data.subarray(at, at + 32);
}

function wordToBigInt(w) {
  let v = 0n;
  for (const b of w) v = (v << 8n) | BigInt(b);
  return v;
}

function readOffset(data, at) {
  const v = wordToBigInt(word(data, at));
  if (v > BigInt(data.length)) throw new Error('abi: offset out of bounds');
  return Number(v);
}

function decodeStaticWord(type, w) {
  const t = normalizeBase(type);
  if (t === 'address') return bytesToHex(w.subarray(12)).toLowerCase();
  if (t === 'bool') return w[31] !== 0;
  let m = /^uint(\d+)$/.exec(t);
  if (m) {
    const bits = BigInt(m[1]);
    return (wordToBigInt(w) & ((1n << bits) - 1n)).toString();
  }
  m = /^int(\d+)$/.exec(t);
  if (m) {
    const bits = BigInt(m[1]);
    let v = wordToBigInt(w) & ((1n << bits) - 1n);
    if (v >> (bits - 1n)) v -= 1n << bits;
    return v.toString();
  }
  m = /^bytes(\d+)$/.exec(t);
  if (m) return bytesToHex(w.subarray(0, Number(m[1])));
  if (t === 'function') return bytesToHex(w.subarray(0, 24));
  throw new Error(`abi: unsupported type ${type}`);
}

function paramName(p, i) {
  return p.name ? p.name : `arg${i}`;
}

function decodeList(params, data, base) {
  const out = [];
  let pos = base;
  for (const p of params) {
    if (isDynamic(p)) out.push(decodeValue(p, data, base + readOffset(data, pos)));
    else out.push(decodeValue(p, data, pos));
    pos += headSize(p);
  }
  return out;
}

function decodeValue(param, data, at) {
  const arr = arraySuffix(param.type);
  if (arr) {
    const inner = { ...param, type: arr.inner };
    let len = arr.length;
    let base = at;
    if (len === null) {
      len = readOffset(data, at);
      base = at + 32;
    }
    if (len * 32 > data.length) throw new Error('abi: array too long');
    return decodeList(new Array(len).fill(inner), data, base);
  }
  if (param.type === 'tuple') {
    const comps = param.components || [];
    const vals = decodeList(comps, data, at);
    const obj = {};
    comps.forEach((c, i) => { obj[paramName(c, i)] = vals[i]; });
    return obj;
  }
  if (param.type === 'string' || param.type === 'bytes') {
    const len = readOffset(data, at);
    if (at + 32 + len > data.length) throw new Error('abi: bytes out of bounds');
    const raw = data.subarray(at + 32, at + 32 + len);
    return param.type === 'string' ? new TextDecoder('utf-8').decode(raw) : bytesToHex(raw);
  }
  return decodeStaticWord(param.type, word(data, at));
}

/** Build lookup: topic0 -> [event ABI items] (several may share a topic, e.g. ERC20/ERC721 Transfer). */
export function eventIndex(abi) {
  const index = new Map();
  for (const item of Array.isArray(abi) ? abi : []) {
    if (!item || item.type !== 'event' || item.anonymous || !item.name) continue;
    let topic;
    try { topic = eventTopic(item); } catch { continue; }
    if (!index.has(topic)) index.set(topic, []);
    index.get(topic).push(item);
  }
  return index;
}

/**
 * Decode a raw log with the matching declaration from an eventIndex.
 * Returns {item, name, args, values} or null when no declaration fits.
 * values is the declaration-ordered list, args the name-keyed object.
 */
export function decodeLog(index, log) {
  const topics = (log.topics || []).map((t) => t.toLowerCase());
  if (!topics.length) return null;
  const candidates = index.get(topics[0]) || [];
  for (const item of candidates) {
    const inputs = item.inputs || [];
    const indexed = inputs.filter((p) => p.indexed);
    if (indexed.length !== topics.length - 1) continue;
    try {
      const data = hexToBytes(log.data || '0x');
      const nonIndexed = inputs.filter((p) => !p.indexed);
      const dataVals = decodeList(nonIndexed, data, 0);
      const values = [];
      let ti = 1;
      let di = 0;
      for (const p of inputs) {
        if (p.indexed) {
          const topic = topics[ti++];
          const isValue = !isDynamic(p) && !arraySuffix(p.type) && p.type !== 'tuple';
          values.push(isValue ? decodeStaticWord(p.type, hexToBytes(topic)) : topic);
        } else {
          values.push(dataVals[di++]);
        }
      }
      const args = {};
      inputs.forEach((p, i) => { args[paramName(p, i)] = values[i]; });
      return { item, name: item.name, args, values };
    } catch {
      continue;
    }
  }
  return null;
}
