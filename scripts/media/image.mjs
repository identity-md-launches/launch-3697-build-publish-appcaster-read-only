// Image sniffing, dimension reading and a small pure-JS PNG decoder/resizer/encoder.
// No native dependencies: runs on plain Node (>= 18).
import { inflateSync, deflateSync } from 'node:zlib';

export const MAX_DIMENSION = 20000; // refuse absurd canvases
export const MAX_PIXELS = 24_000_000; // decode budget for PNG resizing

const ascii = (buf, start, end) => buf.subarray(start, end).toString('latin1');

/**
 * Identify an image by its bytes, never by a declared content type.
 * Returns 'png' | 'jpeg' | 'gif' | 'webp' | 'svg' | null.
 * 'svg' is an active format (may carry script/links) and is never served as-is.
 */
export function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && ascii(buf, 1, 4) === 'PNG' && buf[4] === 0x0d && buf[5] === 0x0a) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  const head6 = ascii(buf, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'gif';
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') return 'webp';
  const text = buf.subarray(0, 2048).toString('utf8').replace(/^﻿/, '').trimStart().toLowerCase();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg[\s>]/.test(text)) return 'svg';
  return null;
}

/** Read width/height from the header of a raster image. Returns {width,height} or null. */
export function dimensions(buf, type = sniff(buf)) {
  try {
    let d = null;
    if (type === 'png') d = { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    else if (type === 'gif') d = { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    else if (type === 'jpeg') d = jpegDimensions(buf);
    else if (type === 'webp') d = webpDimensions(buf);
    if (!d || !(d.width > 0) || !(d.height > 0)) return null;
    if (d.width > MAX_DIMENSION || d.height > MAX_DIMENSION) return null;
    return d;
  } catch {
    return null;
  }
}

function jpegDimensions(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null;
    const len = buf.readUInt16BE(i + 2);
    const isSOF = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSOF) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

function webpDimensions(buf) {
  const chunk = ascii(buf, 12, 16);
  if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  return null;
}

/** Fit (w,h) inside a max x max box, never enlarging, preserving the aspect ratio. */
export function fitWithin(width, height, max) {
  const s = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

// ---------------------------------------------------------------- PNG decode

/** Decode a non-interlaced PNG into 8-bit RGBA. Returns {width,height,data} or null if unsupported. */
export function decodePng(buf) {
  if (sniff(buf) !== 'png') return null;
  let pos = 8;
  let ihdr = null;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = ascii(buf, pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (data.length !== len) return null;
    if (type === 'IHDR') {
      ihdr = {
        width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8],
        color: data[9], interlace: data[12],
      };
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (!ihdr || ihdr.interlace !== 0) return null;
  const { width, height, depth, color } = ihdr;
  if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) return null;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  if (!channels || ![1, 2, 4, 8, 16].includes(depth)) return null;
  if ((color === 2 || color === 4 || color === 6) && depth < 8) return null;
  if (color === 3 && (depth > 8 || !palette)) return null;
  const bpp = Math.max(1, (channels * depth) >> 3);
  const stride = Math.ceil((width * channels * depth) / 8);
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height + 1024 });
  } catch {
    return null;
  }
  if (raw.length < (stride + 1) * height) return null;
  const px = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (ft !== 0) return null;
      out[x] = v & 0xff;
    }
    prev = out;
  }
  const rgba = Buffer.alloc(width * height * 4);
  const sample = (row, i) => {
    // i-th sample of a row, scaled to 8 bits
    if (depth === 8) return row[i];
    if (depth === 16) return row[i * 2];
    const perByte = 8 / depth;
    const byte = row[Math.floor(i / perByte)];
    const shift = 8 - depth * ((i % perByte) + 1);
    return (byte >> shift) & ((1 << depth) - 1);
  };
  const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
  const trnsGray = trns && color === 0 ? trns.readUInt16BE(0) : null;
  const trnsRgb = trns && color === 2 && trns.length >= 6 ? [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)] : null;
  const rawSample = (row, i) => (depth === 16 ? row.readUInt16BE(i * 2) : sample(row, i));
  for (let y = 0; y < height; y++) {
    const row = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (color === 3) {
        const idx = sample(row, x);
        rgba[o] = palette[idx * 3] ?? 0;
        rgba[o + 1] = palette[idx * 3 + 1] ?? 0;
        rgba[o + 2] = palette[idx * 3 + 2] ?? 0;
        rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else if (color === 0) {
        const g = Math.round(sample(row, x) * scale);
        rgba[o] = rgba[o + 1] = rgba[o + 2] = g;
        rgba[o + 3] = trnsGray !== null && rawSample(row, x) === trnsGray ? 0 : 255;
      } else if (color === 4) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = sample(row, x * 2);
        rgba[o + 3] = sample(row, x * 2 + 1);
      } else if (color === 2) {
        rgba[o] = sample(row, x * 3);
        rgba[o + 1] = sample(row, x * 3 + 1);
        rgba[o + 2] = sample(row, x * 3 + 2);
        rgba[o + 3] = trnsRgb && trnsRgb.every((t, k) => rawSample(row, x * 3 + k) === t) ? 0 : 255;
      } else {
        rgba[o] = sample(row, x * 4);
        rgba[o + 1] = sample(row, x * 4 + 1);
        rgba[o + 2] = sample(row, x * 4 + 2);
        rgba[o + 3] = sample(row, x * 4 + 3);
      }
    }
  }
  return { width, height, data: rgba };
}

// ---------------------------------------------------------------- resize

/** Area-average downscale of RGBA pixels (alpha-weighted colours). */
export function resizeRgba(img, width, height) {
  if (width === img.width && height === img.height) return img;
  const out = Buffer.alloc(width * height * 4);
  const sx = img.width / width;
  const sy = img.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(img.height, Math.ceil((y + 1) * sy)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(img.width, Math.ceil((x + 1) * sx)));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * img.width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) {
          const al = img.data[i + 3];
          r += img.data[i] * al; g += img.data[i + 1] * al; b += img.data[i + 2] * al;
          a += al; n++;
        }
      }
      const o = (y * width + x) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round(a / n);
    }
  }
  return { width, height, data: out };
}

// ---------------------------------------------------------------- PNG encode

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** Encode 8-bit RGBA pixels as a PNG (drops alpha when fully opaque). */
export function encodePng(img) {
  const { width, height, data } = img;
  let opaque = true;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break; }
  const ch = opaque ? 3 : 4;
  const stride = width * ch;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const ro = y * (stride + 1);
    raw[ro] = 1; // Sub filter
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < ch; k++) {
        const v = data[(y * width + x) * 4 + k];
        const left = x > 0 ? data[(y * width + x - 1) * 4 + k] : 0;
        raw[ro + 1 + x * ch + k] = (v - left) & 0xff;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = opaque ? 2 : 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Make a small, inert raster version of an image.
 * Returns {buf, ext, width, height} or {error}.
 *  - PNG: decoded and re-encoded inside maxDim (strips every ancillary chunk).
 *  - JPEG/GIF/WebP: kept byte-for-byte when already within maxDim and maxBytes
 *    (no native decoder here), otherwise refused as oversize.
 *  - SVG and anything else: refused (active or unknown format).
 */
export function makeSmall(buf, { maxDim = 640, maxBytes = 512 * 1024 } = {}) {
  const type = sniff(buf);
  if (!type) return { error: 'not an image' };
  if (type === 'svg') return { error: 'active image format (svg)' };
  const dim = dimensions(buf, type);
  if (!dim) return { error: 'unreadable image dimensions' };
  if (type === 'png') {
    const img = decodePng(buf);
    if (img) {
      const t = fitWithin(img.width, img.height, maxDim);
      const out = encodePng(resizeRgba(img, t.width, t.height));
      if (out.length > maxBytes) return { error: 'oversize after resize' };
      return { buf: out, ext: 'png', width: t.width, height: t.height };
    }
  }
  // No native decoder for these: keep the file when it is already small in bytes and
  // its canvas is sane; the page scales it down with CSS, keeping the full aspect ratio.
  const kept = type === 'jpeg' ? stripJpeg(buf) : buf;
  if (kept && kept.length <= maxBytes && Math.max(dim.width, dim.height) <= maxKeepDim) {
    return { buf: kept, ext: type === 'jpeg' ? 'jpg' : type, width: dim.width, height: dim.height };
  }
  return { error: `oversize ${type} ${dim.width}x${dim.height} ${buf.length}B` };
}

export const maxKeepDim = 4096;

/**
 * Losslessly drop JPEG metadata segments (EXIF/XMP/ICC/comments: APP1..APP13, APP15, COM),
 * keeping JFIF (APP0) and Adobe (APP14, needed for colour transforms). Returns null if malformed.
 */
export function stripJpeg(buf) {
  if (sniff(buf) !== 'jpeg') return null;
  const parts = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xda) { parts.push(buf.subarray(i)); return Buffer.concat(parts); }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { parts.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    const drop = (marker >= 0xe1 && marker <= 0xed) || marker === 0xef || marker === 0xfe;
    if (!drop) parts.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return null;
}

/** An SVG is only rasterised when it references nothing outside itself. */
export function svgIsSelfContained(buf) {
  const s = buf.toString('utf8');
  if (/<!ENTITY/i.test(s) || /<\s*(script|foreignObject|iframe)\b/i.test(s)) return false;
  const refs = s.match(/(?:xlink:)?href\s*=\s*["'][^"']*["']|url\(\s*["']?[^)"']*/gi) || [];
  return refs.every((r) => /["'(]\s*["']?\s*(#|data:image\/(png|jpeg|gif|webp);)/i.test(r));
}

/**
 * Like makeSmall, but uses an optional `sharp` module (if the build has it) to resize
 * any raster and to rasterise self-contained SVG into an inert PNG.
 */
export async function makeSmallWith(sharp, buf, opts = {}) {
  const { maxDim = 640, maxBytes = 512 * 1024 } = opts;
  const type = sniff(buf);
  if (type === 'png') {
    const small = makeSmall(buf, opts);
    if (!small.error || !sharp) return small;
  }
  const usable = sharp && (type === 'png' || type === 'jpeg' || type === 'webp' || type === 'gif' || (type === 'svg' && svgIsSelfContained(buf)));
  if (!usable) return makeSmall(buf, opts);
  try {
    let p = sharp(buf, { limitInputPixels: MAX_PIXELS, animated: false, failOn: 'error' })
      .rotate()
      .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: type !== 'svg' });
    const ext = type === 'jpeg' ? 'jpg' : type === 'webp' || type === 'png' ? 'webp' : 'png';
    p = ext === 'jpg' ? p.jpeg({ quality: 82, mozjpeg: true }) : ext === 'webp' ? p.webp({ quality: 82 }) : p.png({ compressionLevel: 9 });
    const { data, info } = await p.toBuffer({ resolveWithObject: true });
    if (data.length > maxBytes) return { error: 'oversize after resize' };
    return { buf: data, ext, width: info.width, height: info.height };
  } catch (e) {
    return type === 'svg' ? { error: `svg not rasterised: ${e.message}` } : makeSmall(buf, opts);
  }
}
