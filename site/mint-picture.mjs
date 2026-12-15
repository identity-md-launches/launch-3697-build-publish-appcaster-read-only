import TABLES from './feed-tables.json' with { type: 'json' };
import { pictureCandidates } from './names.mjs';
// appcaster mint pictures: an image-only source check, the whole-picture figure with a
// square plain-text fallback, and a deduplicated, bounded loader for mints entering view.
// Read-only. Nothing here parses chain text as HTML: text goes in as text nodes, image
// sources go in through setAttribute only after mintImageSrc accepted them.

export const MAX_DATA_IMAGE = 512 * 1024;
const DATA_IMAGE = /^data:image\/(png|jpeg|jpg|gif|webp|avif|svg\+xml)(;[a-z0-9=._+-]+)*(;base64)?,/i;

/**
 * An image source the page may load for a mint, else null:
 *  - a bundled relative path (media/…), no scheme, no protocol-relative //host;
 *  - a public https URL;
 *  - a bounded data:image/(png|jpeg|gif|webp|avif|svg+xml) URI.
 * Used for pictures only; ordinary links keep home.mjs's safeUrl (http(s) only).
 */
export function mintImageSrc(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!s || /[\u0000-\u001f\u007f]/.test(s)) return null;
  if (/^data:/i.test(s)) {
    if (s.length > MAX_DATA_IMAGE || !DATA_IMAGE.test(s)) return null;
    if (/[\s<>"`\\]/.test(s)) return null;
    return s;
  }
  if (/[\s<>"'`\\]/.test(s)) return null;
  if (/^https:\/\/[^/?#\s]+/i.test(s)) {
    let url;
    try { url = new URL(s); } catch { return null; }
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return null;
    return s;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//') || s.startsWith('/\\')) return null;
  return s; // relative path to a picture copied into the site at build time
}

const cleanCardText = (t) => (typeof t === 'string' || typeof t === 'number')
  ? String(t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() : '';

function el(doc, tag, cls, text) {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.appendChild(doc.createTextNode(String(text)));
  return e;
}

export const MORE_AT = 280;

/** The first MORE_AT characters (code points), cut at a word end when one is near, plus "…". */
export function shortText(text, max = MORE_AT) {
  const chars = Array.from(String(text ?? ''));
  if (chars.length <= max) return null;
  let cut = chars.slice(0, max).join('');
  const sp = cut.search(/\s\S*$/);
  if (sp > max * 0.7) cut = cut.slice(0, sp);
  return `${cut.replace(/\s+$/, '')}…`;
}

/**
 * A <tag> holding chain text as a text node. Text longer than 280 characters shows its
 * first 280 and a "more" button that reveals the rest ("less" folds it again).
 */
export function clampText(doc, tag, cls, text) {
  const full = String(text ?? '');
  const node = el(doc, tag, cls);
  const short = shortText(full);
  if (short == null) { node.appendChild(doc.createTextNode(full)); return node; }
  const span = el(doc, 'span', 'clamped', short);
  const btn = el(doc, 'button', 'more', 'more');
  btn.setAttribute('type', 'button');
  btn.setAttribute('aria-expanded', 'false');
  if (typeof btn.addEventListener === 'function') {
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      setChildren(span, [doc.createTextNode(open ? full : short)]);
      setChildren(btn, [doc.createTextNode(open ? 'less' : 'more')]);
      btn.setAttribute('aria-expanded', String(open));
      node.setAttribute('data-open', String(open));
    });
  }
  node.appendChild(span);
  node.appendChild(doc.createTextNode(' '));
  node.appendChild(btn);
  return node;
}

/** Plain-text card (the mint's own text, else its label): light blue, sized to its text. */
export function textCard(doc, text, label) {
  const fig = el(doc, 'figure', 'pic textcard');
  fig.appendChild(clampText(doc, 'p', null, cleanCardText(text) || cleanCardText(label) || 'no picture'));
  return fig;
}

/** A grey box that holds a picture's place while it is looked up or loads. */
/** The stored picture size of a contract's tokens (site/feed-tables.json), or null. */
export function storedSize(app) {
  const z = TABLES?.sizes?.[String(app || '').toLowerCase()];
  return Array.isArray(z) && z[0] > 0 && z[1] > 0 ? z : null;
}
/** Shown whole up to twice the width: a taller picture's frame is 1:2 and the picture fills it from the top (as sizedFigure in feed.mjs). */
const tallOf = (z) => Boolean(z && z[1] > 2 * z[0]);
const ratioOf = (z) => (tallOf(z) ? '1 / 2' : `${z[0]} / ${z[1]}`);
export function placeholder(doc, label = '', app = null) {
  const z = storedSize(app);
  const fig = el(doc, 'figure', z ? 'pic placeholder sized' : 'pic placeholder');
  // the contract's stored picture size holds the picture's space while its address is read (CSSOM: the CSP refuses style attributes)
  if (z && fig.style) fig.style.aspectRatio = ratioOf(z);
  if (tallOf(z)) fig.classList?.add('tall');
  fig.setAttribute('aria-hidden', 'true'); void label; // a grey box: nothing to read until the picture is there
  return fig;
}

function setChildren(node, kids) {
  if (typeof node.replaceChildren === 'function') { node.replaceChildren(...kids); return; }
  while (node.firstChild) node.removeChild(node.firstChild);
  for (const k of kids) node.appendChild(k);
}

/** Turn `fig` into the text card in place (keeps its place in the feed). */
export function toTextCard(fig, text, label) {
  const doc = fig.ownerDocument;
  fig.mintImg = null; // an earlier picture's late answer no longer belongs to this figure
  fig.className = 'pic textcard'; fig.removeAttribute?.('aria-hidden'); if (fig.style) fig.style.aspectRatio = ''; shown(fig);
  setChildren(fig, [clampText(doc, 'p', null, cleanCardText(text) || cleanCardText(label) || 'no picture')]);
  return fig;
}
/** Every source of `fig`'s picture answered with an error: its text, inside the frame the picture had (same size). */
function toFailedFrame(fig, z, text, label) {
  fig.mintImg = null;
  fig.className = `pic mint-pic failed${tallOf(z) ? ' tall' : ''}${z ? '' : ' unsized'}`; shown(fig);
  setChildren(fig, [clampText(fig.ownerDocument, 'p', null, cleanCardText(text) || cleanCardText(label) || 'no picture')]);
}

export const GATEWAY_WAIT_MS = 8000;
/** A row waits this long for its picture; then the empty box goes away, and the picture shows when it does arrive. */
export const PICTURE_WAIT_MS = 5000;
/**
 * Hide `fig` when it is still an empty, unsized box PICTURE_WAIT_MS after it came into view. A figure whose picture
 * request is in flight (it holds an <img>), or whose box already has its stored size, keeps its reserved space for as
 * long as the request runs: only an answer ends it (the picture fades in; a failed one leaves its text in the same
 * frame, or the figure is removed by its error handler).
 */
export function hideIfSlow(fig, waitMs = PICTURE_WAIT_MS) {
  if (fig.slowTimer || typeof globalThis.setTimeout !== 'function') return;
  if (fig.querySelector?.('img') || /\bsized\b/.test(String(fig.className))) return;
  fig.slowTimer = globalThis.setTimeout(() => {
    fig.slowTimer = null;
    if (!/\b(?:placeholder|loading|waiting)\b/.test(String(fig.className))) return;
    if (fig.querySelector?.('img') || /\bsized\b/.test(String(fig.className))) return; // a request began meanwhile
    fig.setAttribute('hidden', ''); fig.slow = true;
  }, waitMs);
  fig.slowTimer?.unref?.();
}
function shown(fig) { if (fig.slow) { fig.slow = false; fig.removeAttribute?.('hidden'); } }

/**
 * Fill `fig` with a mint's picture: the whole image in its own shape (never cropped), on a grey
 * placeholder while it loads. IPFS pictures are tried through imd-ipfs.xyz first, then other
 * gateways (each but the last gets GATEWAY_WAIT_MS once it is on screen). The last one keeps its request and its
 * frame for as long as it runs: no timer ends it. When every source answered with an error the frame stays, at the
 * same size, with the mint's text in it; only a mint with no valid image address at all is the small text card.
 * m: {src, text} from media.json or live.mjs mintMedia. Returns true when an <img> was placed.
 */
export function fillMint(fig, m, { label = '', eager = false, waitMs = GATEWAY_WAIT_MS, app = null } = {}) {
  const doc = fig.ownerDocument;
  const src = m && typeof m === 'object' ? mintImageSrc(m.src) : null;
  const text = m && typeof m === 'object' ? m.text : null;
  if (!src) { toTextCard(fig, text, label); return false; }
  const list = [...new Set(pictureCandidates(src).map(mintImageSrc).filter(Boolean))];
  if (!list.length) list.push(src);
  const img = doc.createElement('img');
  img.setAttribute('alt', label || 'minted picture');
  // the stored size (scripts/split.mjs): the row reserves the picture's space before it loads
  const z = m && Number(m.w) > 0 && Number(m.h) > 0 ? [Number(m.w), Number(m.h)] : storedSize(app);
  if (z) { img.setAttribute('width', String(z[0])); img.setAttribute('height', String(z[1])); }
  img.setAttribute('loading', eager ? 'eager' : 'lazy');
  img.setAttribute('decoding', 'async');
  img.setAttribute('referrerpolicy', 'no-referrer');
  let at = 0; let timer = null; let seen = false; let done = false;
  fig.mintImg = img; // the picture this figure shows; a replaced one's late load, error or timer changes nothing
  const mine = () => fig.mintImg === img;
  const T = globalThis.setTimeout; const C = globalThis.clearTimeout;
  const arm = () => {
    // a candidate with another one after it gets the wait; the last one's request runs until it answers
    if (typeof T !== 'function' || at >= list.length - 1 || done) return;
    if (timer) C(timer);
    const was = at;
    timer = T(() => { if (!done && at === was && !(img.complete && img.naturalWidth)) next(); }, waitMs);
  };
  const next = () => {
    if (done) return;
    if (timer) { C(timer); timer = null; }
    if (!mine()) { done = true; return; }
    at++;
    if (at >= list.length) { done = true; toFailedFrame(fig, z, text, label); return; }
    img.setAttribute('src', list[at]);
    if (seen) arm();
  };
  if (typeof img.addEventListener === 'function') {
    img.addEventListener('error', () => next());
    img.addEventListener('load', () => { done = true; if (timer) C(timer); if (!mine()) return; fig.className = `pic mint-pic${tallOf(z) ? ' tall' : ''}${z ? '' : ' unsized'}`; img.classList?.add('in'); shown(fig); });
  }
  img.setAttribute('src', list[0]);
  // no stored size: a square frame, before and after the picture loads, so the row never changes height
  fig.className = `pic mint-pic loading${tallOf(z) ? ' tall' : ''}${z ? '' : ' unsized'}`; fig.removeAttribute?.('aria-hidden');
  img.setAttribute('class', 'fade'); // fades in over 150 ms once loaded (style.css)
  img.setAttribute('tabindex', '0'); img.setAttribute('role', 'button');
  // the picture itself, for a click (home.mjs openPicture): its own address when the row shows a small copy
  const whole = mintImageSrc(pictureCandidates(m.img || '')[0] || '') || null; if (whole && whole !== list[0]) img.setAttribute('data-full', whole);
  // a cached copy whose original address the build could not record: its corner button waits for the live read (recheckMint)
  else if (!whole && /^media\//.test(String(m.src || ''))) img.setAttribute('data-full-pending', '1');
  if (z && fig.style) fig.style.aspectRatio = ratioOf(z);
  const vsrc = m && typeof m === 'object' ? videoSrc(m.video) : null;
  setChildren(fig, vsrc ? [img, playButton(fig, vsrc, list[0], label)] : [img]);
  if (vsrc) sayVideo(fig);
  // The wait per gateway starts once the picture is on screen (lazy pictures do not load before).
  const IO = globalThis.IntersectionObserver;
  if (eager || typeof IO !== 'function') { seen = true; arm(); hideIfSlow(fig); }
  else {
    try {
      const io = new IO((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); seen = true; arm(); hideIfSlow(fig); } });
      io.observe(fig);
    } catch { seen = true; arm(); }
  }
  return true;
}

/** A video address the page may play: ipfs:// (through the gateway) or https, .mp4 or .webm. */
export const VIDEO_GATEWAY = 'https://imd-ipfs.xyz/ipfs/';
export function videoSrc(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  const m = /^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9]{46,}\/[A-Za-z0-9._\-/]+\.(?:mp4|webm))$/i.exec(s);
  if (m) return VIDEO_GATEWAY + m[1];
  return /^https:\/\/[^\s"'<>]+\.(mp4|webm)$/i.test(s) ? s : null;
}
/**
 * The poster stays until the visitor presses play: only then is a <video> made (controls, sound
 * off, never autoplay before the click, nothing preloaded), in place of the poster.
 */
function playButton(fig, src, poster, label) {
  const doc = fig.ownerDocument;
  const b = doc.createElement('button');
  b.setAttribute('type', 'button');
  b.className = 'play';
  b.setAttribute('aria-label', `play the video${label ? ` of ${label}` : ''}`);
  b.textContent = '▶';
  b.addEventListener?.('click', (e) => {
    e.preventDefault?.(); e.stopPropagation?.();
    const v = doc.createElement('video');
    v.setAttribute('controls', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('preload', 'none');
    v.muted = true; v.setAttribute('muted', '');
    if (poster) v.setAttribute('poster', poster);
    v.setAttribute('src', src);
    fig.mintImg = null;
    fig.className = 'pic mint-pic has-video';
    setChildren(fig, [v]);
    try { const p = v.play?.(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* controls remain */ }
    v.focus?.();
  });
  return b;
}
/** The item's sentence says "took its video" when what was taken is a video. Plain text only. */
function sayVideo(fig) {
  const li = fig.closest?.('li') || null;
  const run = () => {
    const host = fig.closest?.('li') || li;
    if (!host || !host.ownerDocument?.createTreeWalker) return false;
    const w = host.ownerDocument.createTreeWalker(host, 4);
    let said = false;
    let n; while ((n = w.nextNode())) {
      if (n.nodeValue && n.nodeValue.includes('took its picture')) { n.nodeValue = n.nodeValue.replace('took its picture', 'took its video'); said = true; }
      else if (n.nodeValue && n.nodeValue.includes('took its video')) said = true;
    }
    // a sentence of the app's own ("gave the word 'bullish' to door 6") ends with what was taken
    const sentence = host.querySelector?.('.sentence');
    if (!said && sentence) sentence.appendChild(host.ownerDocument.createTextNode(' and took its video'));
    return true;
  };
  if (!run()) globalThis.setTimeout?.(run, 0);
}

/** A new figure for a mint with known media (null m -> text card). */
export function mintFigure(doc, m, opts = {}) {
  const fig = doc.createElement('figure');
  fillMint(fig, m, opts);
  return fig;
}

/**
 * Deduplicated lookups with bounded concurrency.
 * load(app, id) -> Promise<{src,text}|null>; each key is looked up at most once.
 * watch(node, app, id, apply): look up when `node` enters view (IntersectionObserver when the
 * page has one, else at once), then apply(result) — also for later nodes with the same key.
 */
export function createMintLoader({ load, concurrency = 3, Observer = globalThis.IntersectionObserver, rootMargin = '600px 0px' } = {}) {
  const results = new Map(); // key -> Promise
  const queue = [];
  let running = 0; let peak = 0; let calls = 0;
  const pump = () => {
    while (running < Math.max(1, concurrency) && queue.length) {
      const job = queue.shift();
      running++; peak = Math.max(peak, running); calls++;
      Promise.resolve().then(() => load(job.app, job.id)).then((r) => r || null, () => null)
        .then((r) => { running--; job.resolve(r); pump(); });
    }
  };
  const get = (app, id) => {
    const key = `mint:${String(app).toLowerCase()}:${id}`;
    let p = results.get(key);
    if (!p) {
      p = new Promise((resolve) => queue.push({ app: String(app).toLowerCase(), id: String(id), resolve }));
      results.set(key, p);
      pump();
    }
    return p;
  };
  const pending = new Map(); // node -> fn
  let io = null;
  if (typeof Observer === 'function') {
    try {
      io = new Observer((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.unobserve(e.target);
          const fn = pending.get(e.target);
          pending.delete(e.target);
          if (fn) fn();
        }
      }, { rootMargin });
    } catch { io = null; }
  }
  const watch = (node, app, id, apply) => {
    const run = () => { if (node && /placeholder/.test(String(node.className))) hideIfSlow(node); return get(app, id).then((r) => { try { apply(r); } catch { /* keep the card */ } }); };
    if (io && node) { pending.set(node, run); io.observe(node); } else run();
  };
  return { get, watch, stats: () => ({ calls, peak, running, queued: queue.length, keys: results.size }) };
}
