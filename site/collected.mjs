// appcaster: what a wallet collected through indexed apps, and the days it was active.
// Pure functions, shared by the build (scripts/split.mjs writes each wallet's list into its data file) and the
// profile page (site/views-profile.mjs adds what the live read found since). Only the events appcaster already
// reads: a mint (Transfer or TransferSingle from the zero address) to this wallet, whoever sent it, and a mint that
// appcaster attributes to this wallet (its "person", the minter), whoever received it. No balance is read and
// nothing is valued: a piece may have moved since.

const ZERO = `0x${'0'.repeat(40)}`;
const lc = (s) => String(s ?? '').toLowerCase();
const ADDR = /^0x[0-9a-f]{40}$/;
export const DAY = 86400;
/** The UTC day number of a unix time (seconds), or null. */
export const dayOf = (t) => (Number.isFinite(Number(t)) && t !== null && t !== '' ? Math.floor(Number(t) / DAY) : null);
export const STRIP_DAYS = 30;
export const SHOW_MAX = 30;

/** The recipient of a mint event, or null when the event is not a mint. */
export function mintTo(e) {
  if (!e || (e.event !== 'Transfer' && e.event !== 'TransferSingle')) return null;
  if (lc(e.args?.from) !== ZERO) return null;
  const to = lc(e.args?.to);
  return ADDR.test(to) && to !== ZERO ? to : null;
}

/** The wallet appcaster credits with an event (views.mjs attributedPerson: its person, else nobody here). */
const minterOf = (e) => { const p = lc(e?.person); return ADDR.test(p) && p !== ZERO ? p : null; };

/**
 * The mints to `wallet`, and the mints attributed to it (it minted them), among `events`, one compact entry each:
 * { app, c: token contract, id, b: block, t: time, n: copies, tx, li: log index, d: door day (when the app's own
 * event in the same transaction names the door of this token), txt: the wish it was made with (one line) }.
 */
export function collectedOf(events, wallet) {
  const w = lc(wallet);
  const list = Array.isArray(events) ? events : [];
  // door days by transaction and token id ("Taken(day, wallet, tokenId)" and the like)
  const doors = new Map();
  for (const e of list) {
    const day = e?.args?.day; const tid = e?.args?.tokenId ?? e?.tokenId;
    if (day != null && /^\d+$/.test(String(day)) && tid != null && e.event !== 'Transfer') doors.set(`${lc(e.tx)}:${tid}`, Number(day));
  }
  // the words a token was made with ("Contributed(round, tokenId, contributor, amount, wish)"), same key
  const words = new Map();
  for (const e of list) {
    const tid = e?.args?.tokenId ?? e?.tokenId; const t = wishOf(e);
    if (t && tid != null) words.set(`${lc(e.tx)}:${tid}`, t);
  }
  const out = [];
  const seen = new Set();
  for (const e of list) {
    const to = mintTo(e);
    if (!to || (to !== w && minterOf(e) !== w)) continue;
    const k = `${lc(e.tx)}:${Number(e.logIndex) || 0}:${lc(e.contract || e.app)}`;
    if (seen.has(k)) continue; // the same log given twice (as a mint to it and as its own event)
    seen.add(k);
    const id = String(e.event === 'TransferSingle' ? (e.args?.id ?? e.tokenId) : (e.args?.tokenId ?? e.tokenId));
    if (!/^\d+$/.test(id)) continue;
    const v = e.event === 'TransferSingle' ? Number(e.args?.value ?? 1) : 1;
    const x = { app: lc(e.app), c: lc(e.contract || e.app), id, b: Number(e.block) || 0, t: Number(e.time) || null, n: Number.isFinite(v) && v > 0 ? Math.min(v, 1e6) : 1, tx: lc(e.tx), li: Number(e.logIndex) || 0 };
    const d = doors.get(`${x.tx}:${id}`);
    if (d != null) x.d = d;
    const txt = words.get(`${x.tx}:${id}`);
    if (txt) x.txt = txt;
    out.push(x);
  }
  return out;
}

/** Entries from the build and from the live read, each mint once (by transaction and log index). */
export function mergeCollected(...lists) {
  const seen = new Map();
  for (const l of lists) for (const x of Array.isArray(l) ? l : []) {
    if (!x || !x.c || x.id == null) continue;
    const k = `${x.tx}:${x.li}:${x.c}:${x.id}`;
    if (!seen.has(k)) seen.set(k, x);
  }
  return [...seen.values()];
}

/** The wish an app's event carries for a token ("wish", "text" or "message"), on one line, cut a little after TILE_CHARS; or null. */
export const TILE_CHARS = 60;
const oneLine = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
const charsOf = (t, n) => Array.from(t).slice(0, n).join('');
export function wishOf(e) {
  const a = e?.args; const t = a && [a.wish, a.text, a.message].find((v) => typeof v === 'string' && v.trim());
  return t ? charsOf(oneLine(t), TILE_CHARS + 20) : null;
}
/** The text a tile shows: its first 60 characters, and whether there is more. */
export function tileWords(t) {
  const s = oneLine(t);
  return { text: charsOf(s, TILE_CHARS), cut: Array.from(s).length > TILE_CHARS };
}
/** Two names compared by their letters and digits only ("changeme" and "Changeme" are one). */
const bare = (s) => lc(s).replace(/[^\p{L}\p{N}]+/gu, '');

const firstLine = (t) => (typeof t === 'string' ? t.split('\n')[0].trim() : '');
const DOOR_RE = /\bdoor (\d{1,3})\b/i;
const ISSUE_RE = /\bissue\s*#\s*(\d+)/i;
const SET_RE = /\bof (\d{1,4}) doors\b/i;

/**
 * One piece's name and kind. `label(x)` may give the feed's own label for a token ("IMD Daily issue #48").
 * door: "door 15"; issue: "issue #55"; else the token's own name ("Sworn #1"), else "#id". A name that is only the
 * app's (`namesOf(x)` gives the app's names) says nothing: "#id". A piece without a picture that carries text (a wish,
 * or the words under an app-only name) has those `words` for its tile, and "#id" under it.
 */
export function pieceName(x, media, label = null, namesOf = null) {
  const m = media?.[`mint:${x.c}:${x.id}`];
  const text = firstLine(m?.text);
  if (x.d != null) return { kind: 'door', key: `door:${x.c}:${x.d}`, name: `door ${x.d}` };
  const dm = DOOR_RE.exec(text);
  if (dm) return { kind: 'door', key: `door:${x.c}:${Number(dm[1])}`, name: `door ${Number(dm[1])}` };
  const im = ISSUE_RE.exec(text) || ISSUE_RE.exec(typeof label === 'function' ? String(label(x) || '') : '');
  if (im) return { kind: 'issue', key: `issue:${x.c}:${Number(im[1])}`, name: `issue #${Number(im[1])}` };
  const key = `tok:${x.c}:${x.id}`;
  const names = text && typeof namesOf === 'function' ? (namesOf(x) || []).map(bare).filter(Boolean) : [];
  const own = text && !names.includes(bare(text)) ? text : '';
  const words = m?.src ? '' : x.txt || (text && !own ? oneLine(String(m.text).slice(String(m.text).indexOf(text) + text.length)) : '');
  return { kind: 'piece', key, name: (words ? '' : own) || `#${x.id}`, words };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The collected pieces grouped by app (`leadOf(app)` gives the app a token belongs to), apps with the newest piece
 * first, pieces newest first. Copies of one piece (the same door, the same issue, the same token) are one piece
 * with n copies. `kindOf(app)` may name the app's own kind of piece ('door', 'issue'). A piece's picture is the stored one (media "mint:{contract}:{id}"), of its newest copy that has one.
 */
export function collectedGroups(entries, { media = {}, leadOf = (a) => a, label = null, setOf = () => null, kindOf = () => null, namesOf = null } = {}) {
  const byApp = new Map();
  const sorted = [...(entries || [])].sort((x, y) => (y.b - x.b) || (y.li - x.li));
  for (const x of sorted) {
    const app = lc(leadOf(x.app) || x.app);
    if (!byApp.has(app)) byApp.set(app, { app, latest: x.b, latestLi: x.li, pieces: new Map(), kinds: new Set(), set: null });
    const g = byApp.get(app);
    const nm = pieceName(x, media, label, namesOf);
    g.kinds.add(nm.kind);
    const m = media?.[`mint:${x.c}:${x.id}`];
    const set = SET_RE.exec(String(m?.text || ''));
    if (set && !g.set) g.set = Number(set[1]);
    let p = g.pieces.get(nm.key);
    if (!p) { p = { key: nm.key, kind: nm.kind, name: nm.name, words: nm.words || '', txt: x.txt || null, c: x.c, id: x.id, ids: [], b: x.b, t: x.t, n: 0, src: null, w: null, h: null, d: x.d ?? null }; g.pieces.set(nm.key, p); }
    p.n += x.n;
    p.ids.push(x.id);
    if (!p.src && m && typeof m.src === 'string' && m.src) { p.src = m.src; p.w = Number(m.w) || null; p.h = Number(m.h) || null; }
  }
  // the app with the newest piece first: its block, then its log index in that block, then the address
  return [...byApp.values()].sort((x, y) => (y.latest - x.latest) || (y.latestLi - x.latestLi) || (x.app < y.app ? -1 : 1)).map((g) => {
    const pieces = [...g.pieces.values()];
    // the app's own word for what it makes when appcaster knows it (kindOf: IMD Daily's issues, Swarmvent Calendar's
    // doors), whatever a single token's title prints; else the word every piece's name shares; issues with and
    // without a printed number are still issues
    const own0 = kindOf(g.app);
    const ks = [...g.kinds];
    const kind = own0 === 'door' || own0 === 'issue' ? own0
      : ks.length === 1 ? ks[0] : ks.length === 2 && g.kinds.has('issue') && g.kinds.has('piece') ? 'issue' : 'piece';
    // a fixed set's size: the app's own (setOf, e.g. Swarmvent Calendar's 24 doors), else read from a piece's metadata
    const own = Number(setOf(g.app));
    if (Number.isInteger(own) && own > 0) g.set = own;
    const count = kind === 'door' && g.set ? `${plural(pieces.length, 'door')} of ${g.set}`
      : kind === 'door' ? plural(pieces.length, 'door') : kind === 'issue' ? plural(pieces.length, 'issue') : plural(pieces.length, 'piece');
    return { app: g.app, latest: g.latest, kind, count, pieces };
  });
}

/** The number of pieces over all apps (the tab's N). */
export const pieceCount = (groups) => (groups || []).reduce((s, g) => s + g.pieces.length, 0);

/**
 * The last STRIP_DAYS UTC days, oldest first, ending today: [{ day, on }] where on is true when the wallet did
 * anything that day. `days` is any iterable of UTC day numbers.
 */
export function stripDays(days, now) {
  const set = new Set([...(days || [])].filter((d) => Number.isFinite(d)));
  const today = dayOf(now);
  const out = [];
  for (let i = STRIP_DAYS - 1; i >= 0; i--) { const day = today - i; out.push({ day, on: set.has(day) }); }
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "2 dec" (UTC), with the year when it is not the year of `now`. */
export function sinceWords(t, now) {
  if (!Number.isFinite(Number(t)) || t == null) return null;
  const d = new Date(Number(t) * 1000); const n = new Date(Number(now) * 1000);
  const s = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === n.getUTCFullYear() ? s : `${s} ${d.getUTCFullYear()}`;
}

/**
 * Swarmvent Calendar's one season, as its own code defines it (https://swarmvent.imd.site/chain.mjs:
 * START = Date.UTC(2026, 11, 1), DOORS 24, each door open for one UTC day from its opensAt): door N opens at
 * START + (N - 1) days and closes a day later. It is a fixed set of 24 doors.
 */
export const SWARMVENT = { start: Date.UTC(2026, 11, 1) / 1000, doors: 24 };

/** The door the calendar has open at `now` (unix seconds) inside its season, else null (before it, or after). */
export function openDoor(now, season = SWARMVENT) {
  const t = Number(now);
  if (!Number.isFinite(t) || t < season.start) return null;
  const n = Math.floor((t - season.start) / DAY) + 1;
  return n >= 1 && n <= season.doors ? n : null;
}
