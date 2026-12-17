// appcaster: sidenotes. Public notes stored as events on one contract (Sidenotes, launch 3737,
// https://sidenotes.imd.site). The reading, decoding and the post encoding follow sidenotes.js 1.1;
// appcaster draws its own rows and threads. Loaded by home.mjs start() with import(): it fills the
// NOTES hooks feed.mjs exports, so the feed, app pages and site pages draw notes without importing this file.
//
// The only wallet moment: "post note", "reply", "like" and "hide" ask window.ethereum for one
// transaction to the Sidenotes contract calling post(text, target, parent, kind), with no ether.
// No connect button: eth_accounts is read silently, only to show "hide" on the visitor's own notes.

import { h, link, appName, leadOf, timeText, num, buildFeed, foldAppEvents, mintId, resultPic, walletLabel, safeUrl } from './home.mjs';
import { NOTES, walletName, appNameMark, mintLabel, groupFeed, partsText, cutTitle, actButtonOf, rowBarOf, rowSig } from './feed.mjs';
import { launchTitle } from './names.mjs';
import { srcOf } from './actors.mjs';
import { INTAKE } from './intake-ids.mjs';
import { completedUri, readJobOf } from './deliveries.mjs';
import { rpcCall, DEFAULT_RPC, SECOND_RPC } from './chain.mjs';
import { matchApps } from './search.mjs';
import { sitesList, loadSites, retrySites, sitesState } from './sites-store.mjs';

export const SIDENOTES = '0x6225e2eacdf209fa4c28c14e645135176b805898';
export const DEPLOY_BLOCK = 26631398;
export const TOPIC = '0x94d608d7839641065dab138f6f1de153b120f8e2ab086f1b58f7a91c50e0197c';
const SEL_POST = '0xa117a895'; // post(string,string,bytes32,uint8)
const ETH_USD = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419'; // chainlink ETH / USD, 8 decimals
const EXPLORER = 'https://etherscan.io';
export const ZERO_ID = `0x${'0'.repeat(64)}`;
export const MAX_BYTES = 4000;
const SEL_LAST_GLOBAL = '0x4313c30f'; // lastGlobal(): the block of the newest note on the contract
const MAX_STEPS = 300; // single-block reads in one pass; the cursor is kept and the next pass goes on from it
const POLL_MS = 60000;
const lc = (a) => String(a ?? '').toLowerCase();
const enc = new TextEncoder(); const dec = new TextDecoder();
export const bytesOf = (s) => enc.encode(String(s ?? '')).length;

// ---------- ABI ----------
const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const hexOf = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
function encString(s) { const b = enc.encode(s); let x = hexOf(b); while (x.length % 64) x += '0'; return word(b.length) + x; }
/** post(text, target, parent, kind) calldata, as sidenotes.js encodePost. */
export function encodePost(text, target, parent, kind) {
  const t = encString(text);
  return SEL_POST + word(128) + word(128 + t.length / 2) + String(parent).replace(/^0x/, '').padStart(64, '0') + word(kind) + t + encString(target);
}
const wordAt = (d, i) => d.substr(i * 64, 64);
function strAt(d, off) { const len = parseInt(d.substr(off * 2, 64), 16); const hx = d.substr(off * 2 + 64, len * 2); const a = new Uint8Array(hx.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(hx.substr(i * 2, 2), 16); return dec.decode(a); }
/** One Note log: id, author, parent, kind (0 note, 1 like, 2 hide), target (lowercase), text, block, tx. */
export function decodeNote(log) {
  try {
    const d = String(log.data).replace(/^0x/, '');
    return {
      id: lc(log.topics[1]), author: lc(`0x${log.topics[2].slice(26)}`), parent: lc(`0x${wordAt(d, 0)}`),
      kind: parseInt(wordAt(d, 1), 16), prevGlobal: parseInt(wordAt(d, 4), 16), target: strAt(d, parseInt(wordAt(d, 6), 16)).trim().toLowerCase(), text: strAt(d, parseInt(wordAt(d, 7), 16)),
      block: parseInt(log.blockNumber, 16), logIndex: parseInt(log.logIndex, 16), tx: lc(log.transactionHash),
    };
  } catch { return null; }
}

// ---------- the store ----------
const store = { notes: [], byId: new Map(), byTx: new Set(), version: 0, state: 'reading', times: new Map(), account: null };
const listeners = new Set();
function changed() { store.version++; for (const f of listeners) { try { f(); } catch { /* next change redraws */ } } }
const call = (m, p) => rpcCall(DEFAULT_RPC, m, p);
export function addNotes(list) {
  let n = 0;
  for (const x of list) if (x && !store.byId.has(x.id)) { store.byId.set(x.id, x); store.notes.push(x); const t = RE_TX.exec(x.target); if (t) store.byTx.add(t[1]); n++; }
  if (n) { store.notes.sort((a, b) => b.block - a.block || b.logIndex - a.logIndex); askLists(); }
  return n;
}
// The contract's own index, as the Sidenotes page reads it: lastGlobal() names the block of the newest note and every
// Note carries prevGlobalBlock, the block of the note before it. Each read asks for one block, so a node that refuses
// broad log ranges still answers. Stretches of that chain still to read are kept as gaps ({ from: next block to read,
// stop: a block already read, 0 for the start }); a failed read leaves its gap where it was and the next pass retries it.
const walk = { top: 0, gaps: [], running: null, installed: false, failed: false };
const hexBlock = (b) => `0x${b.toString(16)}`;
/** One pass over the index: new notes since the last pass first, then anything an earlier pass left unread. Each block's notes are drawn as it answers. */
export function readNotes(ask = call) {
  if (walk.running) return walk.running;
  walk.running = (async () => {
    let steps = 0;
    try {
      const r = String(await ask('eth_call', [{ to: SIDENOTES, data: SEL_LAST_GLOBAL }, 'latest']) || '').replace(/^0x/, '');
      const last = parseInt(r.slice(0, 64) || '0', 16) || 0;
      if (last > walk.top) { walk.gaps.unshift({ from: last, stop: walk.top }); walk.top = last; }
      while (walk.gaps.length && steps < MAX_STEPS) {
        const g = walk.gaps[0];
        if (!g.from || g.from <= g.stop || g.from < DEPLOY_BLOCK) { walk.gaps.shift(); continue; }
        const logs = await ask('eth_getLogs', [{ address: SIDENOTES, fromBlock: hexBlock(g.from), toBlock: hexBlock(g.from), topics: [TOPIC] }]);
        steps++;
        const ns = (logs || []).map(decodeNote).filter(Boolean).sort((a, b) => a.logIndex - b.logIndex);
        g.from = ns.length && ns[0].prevGlobal < g.from ? ns[0].prevGlobal : 0; // the cursor moves only once the block is read
        // the notes go to the page now; their times are filled in when the blocks answer (a slow one holds nothing back)
        if (addNotes(ns)) { changed(); readTimes(); }
      }
      if (!walk.gaps.length) { walk.failed = false; if (store.state !== 'live') { store.state = 'live'; changed(); } await readCost(ask); }
    } catch {
      // what was read stays; with nothing read yet the threads say so, and the kept gap is asked again soon
      if (store.state === 'reading' && !store.notes.length) store.state = 'error';
      // the first walk down to the build's notes did not finish: an empty-looking profile says so (NOTES.failed)
      if (store.state !== 'live') { walk.failed = true; changed(); }
    } finally { walk.running = null; }
    if (walk.installed && walk.gaps.length) setTimeout(() => readNotes(), steps >= MAX_STEPS ? 500 : 10000);
  })();
  return walk.running;
}
export const _walk = walk; // tests
/** The build's notes (scripts/notes-snapshot.mjs): raw Note logs up to the build's block, with their blocks' times. */
export function loadBuilt(d) {
  if (!d || !Array.isArray(d.logs)) return 0;
  for (const [b, t] of Object.entries(d.times || {})) if (Number.isFinite(Number(t))) store.times.set(Number(b), Number(t));
  const ns = d.logs.map(decodeNote).filter(Boolean);
  for (const x of ns) BUILT.add(x.id);
  builtAnswers(d.hidden, ns);
  const n = addNotes(ns);
  const top = ns.reduce((m, x) => Math.max(m, x.block), 0);
  if (top > walk.top) walk.top = top;
  store.builtTo = Number(d.toBlock) || top;
  return n;
}
/** The build's last block for notes (null before data/notes.json is read). */
export const builtTo = () => store.builtTo ?? null;
export const costLine = () => costText;
const timesAsked = new Set(); // blocks whose time is being read: each is asked once at a time
/** Reads the times of blocks with notes, each on its own: every block redraws when it answers, never waiting for a slower one. */
export function readTimes(ask = call) {
  const need = [...new Set(store.notes.filter((n) => !store.times.has(n.block) && !timesAsked.has(n.block)).map((n) => n.block))].slice(0, 40);
  return Promise.all(need.map((b) => { timesAsked.add(b); return ask('eth_getBlockByNumber', [`0x${b.toString(16)}`, false]).then((blk) => { if (blk) { store.times.set(b, parseInt(blk.timestamp, 16)); changed(); } }, () => {}).finally(() => timesAsked.delete(b)); }));
}
export const noteTime = (n) => store.times.get(n.block) ?? n.time ?? null;
/** For placing a note whose block time is still being read: the nearest known block's time, 12 s a block. */
function placeTime(n) {
  const t = noteTime(n); if (t != null) return t;
  let best = null; for (const [b, x] of store.times) if (!best || Math.abs(b - n.block) < Math.abs(best[0] - n.block)) best = [b, x];
  return best ? best[1] + (n.block - best[0]) * 12 : null;
}
/** A note's time in words; empty while its block is read. */
const noteWhen = (n, now) => (noteTime(n) == null ? '' : timeText(noteTime(n), now));

// ---------- what shows ----------
// The feed's accepted cut: notes newer than the block the visitor was shown wait behind "N new · show", in its
// rows' replies, threads, likes and counts too. A note this visitor posted in this visit shows at once.
const MINE = new Set();
let CUT = null;
// Which notes are accepted is decided by note, never by block: a note read later from a lower block (the index is
// walked newest first) still waits behind "N new · show" after an earlier batch was shown.
const BUILT = new Set(); // ids of the notes known at build time (data/home.json "notes" or data/notes.json)
const ACCEPTED = new Set(); // ids queued when the visitor pressed "N new · show"
/** Turns the feed's cut on (any number) or off (null: every note read shows, on pages without "N new · show"). */
export function setCut(b) {
  const v = b == null || !Number.isFinite(Number(b)) ? null : Number(b);
  if (v !== CUT) { CUT = v; store.version++; memo.clear(); }
}
export const cutOf = () => CUT;
/** Whether a note may show in the feed's rows: known at build time, shown by "N new · show", or posted in this visit. */
export const accepted = (n) => Boolean(n) && (BUILT.has(n.id) || ACCEPTED.has(n.id) || MINE.has(n.id));
/** "N new · show": exactly the notes read so far (the ones it counted) join; anything read after waits for the next press. */
/** Likes and hides read after the first draw and not accepted yet: "N new · show" offers them too, also alone. */
export function pendingActs() { if (CUT == null) return 0; let k = 0; for (const n of store.notes) if ((n.kind === 1 || n.kind === 2) && !accepted(n) && countable(n)) k++; return k; }
/** The key of a reply box: one per note and per panel, so two open boxes for one note keep their own label, focus and draft. */
export const replyKey = (id, panel) => `reply:${id}@${panel}`;
let BOX_N = 0;
/** Likes and hides read after the cut: they change a count or remove a note on a row already shown, so they are taken
 * at once (no "N new · show" for them). Returns how many were taken. */
export function acceptActs() { if (CUT == null) return 0; let k = 0; for (const n of store.notes) if ((n.kind === 1 || n.kind === 2) && !accepted(n)) { ACCEPTED.add(n.id); k++; } if (k) { store.version++; memo.clear(); } return k; }
export function acceptNotes() { let k = 0; for (const n of store.notes) if (!accepted(n)) { ACCEPTED.add(n.id); k++; } if (k) { store.version++; memo.clear(); } return k; }
const seen = (n) => CUT == null || accepted(n);
/** The notes rows may show now: every note read, up to the accepted cut. */
const notesNow = () => (CUT == null ? store.notes : store.notes.filter(seen));
// ---------- hide lists (https://hidelists.imd.site) ----------
// Every note (kind 0) is asked of the page's pinned ./hidelists.js: hidelists.check(ref, author, block) answers
// {action: "show"} or {action: "hide", reason}. A note is drawn only on "show". The build's answers come with its
// notes (data/home.json, data/notes.json "hidden", scripts/hidelists.mjs), so the first draw already leaves hidden
// notes out; the script reads the lists again in the background. A note this visitor posted shows at once.
export const HL_LISTS = ['b9c08bf8-dc01-4140-b2ce-554b816e095a', '88b52f3c-9b7d-4310-acd2-7534595882dc'];
export const noteRef = (id) => `eip155:1:${SIDENOTES}/${lc(id)}`;
const HL = { answers: new Map(), later: new Map(), asked: new Set(), builtHidden: new Map(), state: 'built', timer: null, wait: 1000, noScript: false, readAt: 0, readApi: null, unread: false, refreshing: null, keep: 10 * 60 * 1000 };
/** The note ids the lists hide, with their reasons (what is in force now). */
export const HIDE_LIST = new Map();
const SHOW = Object.freeze({ action: 'show', reason: '' });
function setAnswer(id, a) { HL.answers.set(id, a); if (a.action === 'hide') HIDE_LIST.set(id, a.reason); else HIDE_LIST.delete(id); }
// A panel the visitor opened or switched (a thread, a replies panel, a notes tab or its "everything" / "just the app")
// is drawn with the newest answers, waiting ones included, as they were when it was opened (a later answer waits for
// the next one); every other row keeps the answers it was drawn with until the page changes.
const FRESH_KEYS = new Map(); // panel key -> the waiting answers when the visitor last opened or switched it
let SNAP = null; // those answers while that panel is being drawn
/** The visitor opened or switched the panel `key`: it is drawn with the answers known now. */
export function markFresh(key) { FRESH_KEYS.set(key, new Map(HL.later)); }
function freshly(key, fn) { const snap = FRESH_KEYS.get(key); if (!snap) return fn(); const prev = SNAP; SNAP = snap; try { return fn(); } finally { SNAP = prev; } }
/** The answer a note has where it is being drawn now. */
const ansOf = (id) => (SNAP && SNAP.get(id)) || HL.answers.get(id);
/** The build's answers: every built note "show" unless a list hid it then (`hidden.ids`: note id -> reason). */
export function builtAnswers(hidden, ns = []) {
  const ids = hidden && typeof hidden.ids === 'object' && hidden.ids ? hidden.ids : null;
  if (!ids) return 0;
  if (!HL.noScript) for (const [id, reason] of Object.entries(ids)) HL.builtHidden.set(lc(id), String(reason || 'hidden'));
  // the build could not read a list: the footer says so until a read in this visit succeeds
  if (hidden.read === false && HL.state === 'built') { HL.state = 'unreadable'; sayLists(); }
  let k = 0;
  for (const n of ns) if (n.kind === 0 && !HL.answers.has(n.id)) { setAnswer(n.id, HL.builtHidden.has(n.id) ? { action: 'hide', reason: HL.builtHidden.get(n.id) } : SHOW); k++; }
  return k;
}
const hlApi = () => { const a = WIN.hidelists || globalThis.hidelists; return a && typeof a.check === 'function' ? a : null; };
/** The script's answer for a note: a first answer is used at once; one that turns a shown note hidden (or back) waits (settleLater). */
function decide(id, a) {
  const ans = a && a.action === 'hide' ? { action: 'hide', reason: String(a.reason || '') } : SHOW;
  const cur = HL.answers.get(id);
  // a note this visitor posted in this visit shows at once; a first "hide" for it waits like any later answer
  if (!cur && MINE.has(id) && ans.action === 'hide') { setAnswer(id, SHOW); HL.later.set(id, ans); return false; }
  if (!cur) { setAnswer(id, ans); return true; }
  if (cur.action === ans.action) { if (cur.reason !== ans.reason) setAnswer(id, ans); HL.later.delete(id); return false; }
  HL.later.set(id, ans);
  return false;
}
/** Without the script (./hidelists.js could not load) no list can be read: every note shows (data-fallback="show"), build hides too. */
function noScript(fresh) {
  HL.noScript = true; HL.builtHidden.clear();
  let k = 0;
  for (const n of fresh) {
    HL.asked.add(n.id);
    const cur = HL.answers.get(n.id);
    if (!cur) { setAnswer(n.id, SHOW); k++; } else if (cur.action === 'hide') {
      // a note already drawn as hidden somewhere keeps that until the next explicit draw or page; else it shows now
      if (onScreenAny()) HL.later.set(n.id, SHOW); else { setAnswer(n.id, SHOW); k++; }
    }
  }
  if (HL.state !== 'unreadable') HL.state = 'unreadable';
  sayLists();
  if (k) { store.version++; memo.clear(); }
}
/** Asks the script about every note not asked yet. Without the script (it could not load) notes show: data-fallback="show". */
function askLists() {
  const fresh = store.notes.filter((n) => n.kind === 0 && !HL.asked.has(n.id));
  if (!fresh.length) return;
  const api = hlApi();
  if (!api) { noScript(fresh); return; }
  // the last read of the lists failed: a new note shows (data-fallback="show") until a read succeeds and asks it again
  if (HL.unread) { for (const n of fresh) { HL.asked.add(n.id); if (!HL.answers.has(n.id)) setAnswer(n.id, SHOW); } store.version++; memo.clear(); return; }
  // a note the build already knows a list hides stays out while the script reads (no flash of it)
  for (const n of fresh) if (!HL.answers.has(n.id) && HL.builtHidden.has(n.id)) setAnswer(n.id, { action: 'hide', reason: HL.builtHidden.get(n.id) });
  // the lists are read in the background, after the first rows are drawn
  if (HL.timer) return;
  const run = () => {
    HL.timer = null;
    const batch = store.notes.filter((n) => n.kind === 0 && !HL.asked.has(n.id));
    for (const n of batch) HL.asked.add(n.id);
    checkAll(api, batch);
  };
  HL.timer = typeof setTimeout === 'function' ? setTimeout(run, HL.wait) : (run(), null);
}
/** Asks `api` about `batch`, then says in the footer whether the lists could be read (after every read, even unchanged). */
function checkAll(api, batch) {
  return Promise.all(batch.map((n) => Promise.resolve().then(() => api.check(noteRef(n.id), n.author, n.block)).then((a) => decide(n.id, a), () => decide(n.id, SHOW))))
    .then((got) => {
      let unread = false; try { unread = /skipped/.test(String(api.line([]) || '')); } catch { unread = true; }
      HL.state = unread ? 'unreadable' : 'read';
      if (unread) { HL.unread = true; dropWaiting(); }
      // the lists' age is the age of this instance's first read; asking it about newer notes does not make them younger
      if (api !== HL.readApi) { HL.readApi = api; HL.readAt = Date.now(); }
      sayLists();
      if (got.some(Boolean)) changed(); else if (settleLater() || HL.later.size) changed();
    });
}
/**
 * The pinned checker reads its lists once and keeps them for ten minutes. After that a fresh instance of the same
 * file (./hidelists.js, same tag settings) reads them again in the background and every note is asked again: a note
 * it newly hides waits (decide) and leaves on the next explicit draw of its panel or the next page.
 */
export function refreshLists(force = false) {
  const doc = WIN.document;
  if (HL.noScript || HL.refreshing || !HL.readAt || !doc?.createElement || !doc.head) return null;
  if (!force && Date.now() - HL.readAt < HL.keep) return null;
  const tag = doc.querySelector?.('script[src="./hidelists.js"]');
  const s = doc.createElement('script');
  s.src = './hidelists.js';
  for (const a of ['data-lists', 'data-show', 'data-fallback']) s.setAttribute(a, tag?.getAttribute?.(a) || { 'data-lists': HL_LISTS.join(','), 'data-show': 'all', 'data-fallback': 'show' }[a]);
  HL.refreshing = new Promise((done) => {
    const end = () => { s.remove?.(); HL.refreshing = null; done(); };
    const prev = hlApi();
    s.addEventListener('load', () => {
      const api = hlApi();
      if (!api || api === prev) { unreadable(); end(); return; }
      HL.unread = false;
      checkAll(api, store.notes.filter((n) => n.kind === 0 && HL.asked.has(n.id))).finally(end);
    });
    // the copy could not load again: the lists cannot be read now. Notes show (data-fallback="show") from the next
    // explicit draw on, the footer says so, and the next tick tries again in a minute
    s.addEventListener('error', () => { unreadable(); end(); });
  });
  doc.head.appendChild(s);
  return HL.refreshing;
}
/**
 * The lists cannot be read: no answer still waiting from an earlier read may apply. Every waiting answer is dropped and
 * every hidden note is queued to show (on the next explicit draw), as the footer's "hide lists could not be read" says.
 */
function dropWaiting() {
  for (const [id, a] of [...HL.later]) if (a.action === 'hide') HL.later.delete(id);
  for (const [id, a] of HL.answers) if (a.action === 'hide') HL.later.set(id, SHOW);
  for (const snap of FRESH_KEYS.values()) for (const [id, a] of [...snap]) if (a.action === 'hide') snap.set(id, SHOW);
}
/** A read again failed: every hidden note is queued to show (it waits for the next explicit draw), the footer warns, retry in a minute. */
function unreadable() {
  HL.readAt = Date.now() - HL.keep + 60000;
  HL.unread = true; HL.state = 'unreadable'; sayLists();
  dropWaiting();
  if (HL.later.size) changed();
}
const drawnIn = (doc, x) => Boolean(doc.querySelector(`[data-note="${x}"],[data-key="note:${x}"]`));
function onScreenAny() { const doc = WIN.document; return Boolean(doc?.querySelector?.('[data-note],[data-key^="note:"]')); }
/** Whether a note (or one of its replies) is in the page now: a row the visitor may be looking at keeps its place. */
function onScreen(id) {
  const doc = WIN.document;
  if (!doc?.querySelector) return false;
  return drawnIn(doc, id) || store.notes.some((x) => x.kind === 0 && answers(x, id) && drawnIn(doc, x.id));
}
/** Changed answers take effect where they move nothing: a newly hidden note once it is not in the page; everything on a page change (`all`). */
export function settleLater(all = false) {
  let k = 0;
  for (const [id, a] of [...HL.later]) {
    if (!all && (a.action === 'show' || onScreen(id))) continue;
    HL.later.delete(id); setAnswer(id, a); k++;
  }
  if (all) FRESH_KEYS.clear();
  if (k) { store.version++; memo.clear(); }
  return k;
}
/** The footer: "hide lists could not be read" when the script or a list could not be read (notes then show). */
function sayLists() {
  const el = WIN.document?.getElementById?.('hl-state');
  const want = HL.state === 'unreadable' ? ' · hide lists could not be read' : '';
  if (el && el.textContent !== want) el.textContent = want;
}
export const hideListsState = () => HL.state;
/** A note a list hides, by its own answer (a note this visitor posted too, once a list has answered "hide" for it). */
const listHidden = (n) => Boolean(n) && n.kind === 0 && ansOf(n.id)?.action === 'hide';
/** Whether the lists have answered "show" for a note; a note this visitor posted shows while no list has answered. */
const listShows = (n) => { const a = ansOf(n.id); return a ? a.action === 'show' : MINE.has(n.id); };
/** The notes above `n`, nearest first: the whole chain, each once (a chain that loops ends where it repeats). */
function* ancestors(n) { const seen = new Set([n.id]); let p = store.byId.get(n.parent); while (p && !seen.has(p.id)) { seen.add(p.id); yield p; p = store.byId.get(p.parent); } }
/** A note under a hidden note, at any depth: not shown either. */
function underHidden(n) { for (const p of ancestors(n)) if (listHidden(p)) return true; return false; }
/** Whether a like, a hide or a note counts anywhere: not a hidden note, nor anything about one. */
export function countable(n) { return Boolean(n) && !listHidden(n) && !underHidden(n) && !(n.kind === 0 && aimedAtOther(n)); }
/** The script's own line ("1 note hidden: spam") for the answers of the hidden notes; empty when none. */
export function hiddenLine(list) {
  const as = list.map((n) => ansOf(n.id)).filter((a) => a && a.action === 'hide');
  if (!as.length) return '';
  const api = WIN.hidelists || globalThis.hidelists;
  try { if (api && typeof api.line === 'function') return String(api.line(as) || ''); } catch { /* the same words below */ }
  const order = ['threat', 'doxxing', 'scam', 'illegal', 'spam']; const rs = order.filter((r) => as.some((a) => a.reason === r));
  return `${as.length} ${as.length === 1 ? 'note' : 'notes'} hidden${rs.length ? `: ${rs.join(', ')}` : ''}`;
}
function hlLine(doc, list) { const t = hiddenLine(list); return t ? h(doc, 'p', { class: 'hl-line note-meta' }, t) : null; }
export const _hl = HL; // tests
export const _mine = MINE; // tests

function hiddenByAuthor(n) {
  return notesNow().some((x) => x.kind === 2 && x.parent === n.id && x.author === n.author);
}
/** The one place that decides whether a note shows: a note (kind 0), not hidden by its own author, answered "show" by the hide lists, and not under a hidden note. */
export function noteShows(n) { return Boolean(n) && n.kind === 0 && !aimedAtOther(n) && !hiddenByAuthor(n) && listShows(n) && !underHidden(n); }
// ---------- posts ----------
// A post is a note (kind 0) about a wallet, written by that wallet: target eip155:1:<its own address>. A note aimed at a
// wallet that is neither an app nor its own author is never drawn, counted or written: nobody pins notes on other people.
// A reply in a post's thread keeps the post's target (as every reply keeps its note's), so it belongs to that post.
const isAppAddr = (a) => Boolean(a) && (a === SIDENOTES || Boolean(appsNow()[a]));
/** The wallet address a target names, written eip155:1:0x… or as a bare 0x… address; else null. */
const walletOf = (t) => { const m = RE_ADDR.exec(t) || RE_BARE.exec(t); return m ? m[1] : null; };
/** A wallet's own post: kind 0, top level, its target the author's own address (not an app). */
export function isPost(n) {
  const a = n && n.kind === 0 ? walletOf(n.target) : null;
  return Boolean(a && a === n.author && !isAppAddr(a) && (!n.parent || n.parent === ZERO_ID));
}
/** The post a note sits under (itself when it is one), else null: replies in a post's thread carry the post's target. */
export function postOf(n) {
  if (!n || !walletOf(n.target)) return null;
  if (isPost(n)) return n;
  let root = null; for (const p of ancestors(n)) root = p;
  return root && isPost(root) && root.target === n.target ? root : null;
}
/** A note about a wallet that is not an app and not a post (or a reply in one): someone else's wallet. */
export function aimedAtOther(n) {
  const a = n ? walletOf(n.target) : null;
  if (!a || isAppAddr(a)) return false;
  return !postOf(n);
}
/** Where a reply to `n` is written: a post's thread keeps the post's target; anything else, as a new note on it. */
export function replyTarget(n) { return postOf(n) ? n.target : writeTarget(n.target); }
/** Notes of a thread the hide lists keep out (the ones its line counts). */
function hiddenIn(pick) { return notesNow().filter((n) => listHidden(n) && !hiddenByAuthor(n) && !underHidden(n) && pick(n)); }
/** Likes of a thing (a kind-1 note with the thing as target and no parent), once per author. */
export function thingLikes(t) { return new Set(notesNow().filter((x) => x.kind === 1 && x.target === t && (!x.parent || x.parent === ZERO_ID)).map((x) => x.author)); }
/** What this visitor liked in this visit (a note id or a thing), so the heart fills at once. */
export const LIKED = new Set();
/** Likes, once per author; none on a hidden note. */
export function likesOf(id) { if (listHidden(store.byId.get(id))) return new Set(); return new Set(notesNow().filter((x) => x.kind === 1 && x.parent === id).map((x) => x.author)); }

// ---------- subjects ----------
export const appSubject = (a) => `eip155:1:${lc(a)}`;
export const tokenSubject = (c, id) => `eip155:1:${lc(c)}/${id}`;
export const siteSubject = (host) => `https://${lc(host)}`;
export const jobSubject = (id) => `imd:job:${lc(id)}`;
const RE_TOKEN = /^eip155:1:(0x[0-9a-f]{40})\/(\d+)$/;
const RE_ADDR = /^eip155:1:(0x[0-9a-f]{40})$/;
const RE_BARE = /^(0x[0-9a-f]{40})$/; // a wallet written without its chain: classified as a wallet target all the same
const RE_SITE = /^https:\/\/([a-z0-9.-]+\.[a-z]{2,})\/?$/;
const RE_JOB = /^imd:job:([0-9a-z-]+)$/;
const RE_TX = /(?:^|[:/])(?:tx[:/])?(0x[0-9a-f]{64})$/;
const S = () => globalThis.appcaster?.state || {};
const appsNow = () => S().apps || {};
function swarmRowOf(job) { return (S().swarmRows || []).find((r) => lc(r.job) === job) || null; }
function siteRowOf(host) { return (S().swarmRows || []).find((r) => lc(r.host) === host) || null; }
function appOfAddr(a) { const apps = appsNow(); const l = apps[a] ? leadOf(apps, a) : null; return l && apps[l] ? l : null; }

// What sites, jobs and swarm deliveries sit under, from every one the build knows (data/owners.json, scripts/split.mjs
// ownersData): never only from the feed rows a visitor has loaded. Newer ones come from the live rows and deliveries.
const owners = { sites: {}, jobs: {}, tx: {}, read: false };
export function setOwners(d) { for (const k of ['sites', 'jobs', 'tx']) if (d?.[k] && typeof d[k] === 'object') owners[k] = d[k]; owners.read = true; memo.clear(); }
const readJson = async (rel) => { try { const r = await (WIN.fetch || fetch)(`./data/${rel}`); return r.ok ? await r.json() : null; } catch { return null; } };
let siteMap = null; let siteMapOf = null;
/** host -> app, from every app's own siteUrl (live launches too). */
function appSites() {
  const apps = appsNow();
  if (siteMapOf !== apps) {
    siteMap = new Map(); siteMapOf = apps;
    for (const [a, x] of Object.entries(apps)) { try { const k = new URL(x.siteUrl).host.toLowerCase(); if (!siteMap.has(k)) siteMap.set(k, appOfAddr(a)); } catch { /* no site */ } }
  }
  return siteMap;
}

// ---------- transactions ----------
const oldTx = new Map(); // transaction -> its events read from the history files (null while reading)
/** The events of a transaction: the loaded ones, else its history page (data/tx/{xx}.json says which), read once. */
function txEvents(tx) {
  const now = (S().events || []).filter((e) => lc(e?.tx) === tx);
  if (now.length) return now;
  if (!oldTx.has(tx) && store.byTx.has(tx)) {
    oldTx.set(tx, null);
    readJson(`tx/${tx.slice(2, 4)}.json`).then(async (d) => {
      const n = num(d?.tx?.[tx.slice(4, 16)]); if (n == null) return;
      const evs = ((await readJson(n === 0 ? 'home.json' : `page/${n}.json`))?.events || []).filter((e) => lc(e?.tx) === tx);
      if (evs.length) { oldTx.set(tx, evs); memo.clear(); changed(); }
    });
  }
  const old = oldTx.get(tx);
  return old ? foldAppEvents(appsNow(), old) : [];
}
const memo = new Map(); let memoOf = [];
/** The feed item appcaster draws for a transaction (its sentence, app and mints), or null when it is not in the feed. */
function txGroup(tx) {
  const s = S();
  if (memoOf[0] !== s.events || memoOf[1] !== s.apps) { memo.clear(); memoOf = [s.events, s.apps]; }
  if (!memo.has(tx)) memo.set(tx, groupFeed(buildFeed(appsNow(), txEvents(tx)).filter((i) => lc(i.tx) === tx), appsNow())[0] || null);
  return memo.get(tx);
}
/** Every token a transaction's events transferred or minted, the minted ones first. */
function txTokens(g) {
  const evs = g.events || []; const out = [];
  const add = (e, id) => { const t = id != null && /^\d+$/.test(String(id)) ? tokenSubject(srcOf(e), String(id)) : null; if (t && !out.includes(t)) out.push(t); };
  for (const e of g.mints || []) add(e, mintId(e));
  for (const e of evs) {
    if (e.event === 'Transfer' || e.event === 'TransferSingle') add(e, mintId(e));
    else if (e.event === 'TransferBatch') for (const id of [].concat(e.args?.ids ?? [])) add(e, id);
    // an issue's publication: issue id N is token N of the contract that publishes it (rowSubject draws the row on it)
    else if (e.event === 'IssuePublished' && isAddr(srcOf(e))) add(e, e.args?.issueId);
  }
  return out;
}
const liveJobs = new Map(); // a delivery newer than the build -> { job, app }; job null while it is read
const COMPLETED = '0xd4ad2d2ef4e8ea9995103f34e322dbefb2534f3a52984a308f7db8e257b76fa1'; // Completed(bytes32,uint8,bytes32,string,bool)
/** The job a swarm delivery answers: the build's table, the result picture's job, else its result read live, once. */
function jobOfDelivery(tx, app = null) {
  const t = lc(tx); const known = owners.tx[t] || resultPic(t)?.job || liveJobs.get(t)?.job;
  if (known) return lc(known);
  if (owners.read && TX64.test(t) && !liveJobs.has(t)) {
    liveJobs.set(t, { job: null, app });
    call('eth_getTransactionReceipt', [t]).then((r) => {
      const l = (r?.logs || []).find((x) => lc(x.address) === INTAKE && lc(x.topics?.[0]) === COMPLETED);
      return l ? readJobOf(completedUri(l.data)) : null;
    }).then((job) => { if (job) { liveJobs.set(t, { job, app }); changed(); } }, () => { /* the row keeps no notes control */ });
  }
  return null;
}
const TX64 = /^0x[0-9a-f]{64}$/;
const isAddr = (a) => /^0x[0-9a-f]{40}$/.test(lc(a));

/** Everything a target sits directly under: a token under its app, a site under its app, a job under its site or app, a transaction under every token it carries, the job it delivered and its apps. */
export function parentsOf(t) {
  let m; const app = (a) => { const l = appOfAddr(lc(a)); return l ? [appSubject(l)] : []; };
  if ((m = RE_TOKEN.exec(t))) return app(m[1]);
  if ((m = RE_ADDR.exec(t))) return app(m[1]).filter((x) => x !== t);
  if ((m = RE_SITE.exec(t))) {
    const to = appSites().get(m[1]) || siteRowOf(m[1])?.app || owners.sites[m[1]];
    if (!to) return [];
    return /^0x/.test(to) ? app(to) : to === m[1] ? [] : [siteSubject(to)];
  }
  if ((m = RE_JOB.exec(t))) {
    const r = swarmRowOf(m[1]); const to = owners.jobs[m[1]]?.[0] || r?.host || r?.app || r?.orderer || [...liveJobs.values()].find((x) => x.job === m[1])?.app;
    return !to ? [] : /^0x/.test(to) ? app(to) : [siteSubject(to)];
  }
  if ((m = RE_TX.exec(t))) {
    const g = txGroup(m[1]); if (!g) return [];
    const job = g.who === 'swarm' ? jobOfDelivery(g.tx, g.app) : null;
    return [...new Set([...(job ? [jobSubject(job)] : []), ...txTokens(g), ...app(g.app), ...(g.events || []).flatMap((e) => app(e.app))])];
  }
  return [];
}
/** A note on `t` belongs to the thread of `subject` when it is about the subject or anything under it. */
export function inScope(t, subject) {
  const seen = new Set([t]);
  for (const x of seen) { if (x === subject) return true; if (seen.size < 200) for (const p of parentsOf(x)) seen.add(p); }
  return false;
}
/** What a new note on `t` is written to: an app, token, site or job. A transaction stands for the job it delivered, the token it carries or its app. null: nothing appcaster may write to. */
export function writeTarget(t) {
  const m = RE_TX.exec(t);
  if (m) { const g = txGroup(m[1]); return !g || (g.who === 'swarm' && !jobOfDelivery(g.tx, g.app)) ? null : parentsOf(t)[0] || null; }
  const a = RE_ADDR.exec(t);
  if (a) return isAppAddr(a[1]) ? t : null; // never a wallet: a post is written to the poster's own address by sendPost (self)
  return RE_TOKEN.test(t) || RE_SITE.test(t) || RE_JOB.test(t) ? t : null;
}
/** "door 14" when the token's own name says so ("Swarmvent Calendar door 14 #99"), else null. */
function tokenWords(app, c, id) {
  const name = String(S().media?.[`mint:${c}:${id}`]?.text || '').split('\n')[0]; const nm = `${appName(appsNow(), app)} `;
  const own = name.startsWith(nm) && name.endsWith(` #${id}`) ? name.slice(nm.length, -(id.length + 2)) : '';
  if (/^[a-z]+ \d+$/i.test(own)) return own.toLowerCase();
  const took = (S().events || []).find((e) => e?.args?.day != null && srcOf(e) === c && mintId(e) === id);
  return took ? `door ${took.args.day}` : null;
}
/** A swarm job's title, from the build's table or its row; else its short id (never just "a swarm job"). */
function jobTitle(id) { const r = swarmRowOf(id); return owners.jobs[id]?.[1] || cutTitle(r?.title || (r?.jt || [])[0] || '', 60) || `job ${id.slice(0, 8)}`; }
/** The label of a box that writes a new note on `to`: "add a note on door 15 of …", "add a note on this swarm job: {title}". */
export function boxLabel(to) { const m = RE_JOB.exec(to); return m ? `add a note on this swarm job: ${jobTitle(m[1])}` : `add a note on ${thingWords(to, true)}`; }
/** What a target is, in words, for a label ("door 14", "a swarm job: painting door 13", "the site: x.imd.site"). */
export function thingWords(t, withApp = true) {
  const apps = appsNow(); let m;
  if ((m = RE_TOKEN.exec(t))) {
    const a = appOfAddr(m[1]) || m[1];
    const full = mintLabel(apps, { app: a, contract: m[1] }, m[2]);
    const nm = appName(apps, a);
    const short = tokenWords(a, m[1], m[2]) || (full.startsWith(`${nm} `) ? full.slice(nm.length + 1) : full);
    return withApp ? `${short} of ${nm}` : short;
  }
  if ((m = RE_ADDR.exec(t))) return apps[m[1]] ? appName(apps, m[1]) : `${m[1].slice(0, 6)}…${m[1].slice(-4)}`;
  if ((m = RE_SITE.exec(t))) return `the site: ${m[1]}`;
  if ((m = RE_JOB.exec(t))) { const r = swarmRowOf(m[1]); const ti = owners.jobs[m[1]]?.[1] || cutTitle(r?.title || (r?.jt || [])[0] || '', 60); return ti ? `a swarm job: ${ti}` : 'a swarm job'; }
  if ((m = RE_TX.exec(t))) { const g = txGroup(m[1]); const s = !g ? '' : g.kind === 'launch' ? `new app: ${launchTitle(apps, g.app, g.launchNumber)}` : partsText(g.parts || [], S().names || null); return s ? `a transaction: ${s}` : 'a transaction'; }
  return t;
}
const appOfTarget = (t) => { const seen = new Set([t]); for (const x of seen) { const m = RE_ADDR.exec(x); if (m && appOfAddr(m[1]) === m[1]) return m[1]; if (seen.size < 200) for (const p of parentsOf(x)) seen.add(p); } return null; };

/** The visible notes of a thread, newest first; `only` keeps the subject's own. A reply follows the note it answers: one to a note about a transaction is written to the thing under it. */
export function threadNotes(subject, only = false) {
  const scope = new Map();
  // the whole parent chain, without recursion (a deep chain) and each note once (a chain that loops)
  const has = (n) => {
    if (!n) return false;
    if (scope.has(n.id)) return scope.get(n.id);
    const path = [n]; let ok = inScope(n.target, subject);
    if (!ok) for (const p of ancestors(n)) { if (scope.has(p.id)) { ok = scope.get(p.id); break; } path.push(p); if (inScope(p.target, subject)) { ok = true; break; } }
    for (const x of path) scope.set(x.id, ok);
    return ok;
  };
  return notesNow().filter((n) => noteShows(n) && (only ? n.target === subject : has(n)));
}
export const threadCount = (subject, only = false) => threadNotes(subject, only).length;

// ---------- the visitor's wallet (read silently, never a prompt) ----------
function readAccount(win) {
  const eth = win.ethereum;
  if (!eth?.request) return;
  eth.request({ method: 'eth_accounts' }).then((a) => { store.account = lc(a?.[0] || '') || null; changed(); }, () => {});
  eth.on?.('accountsChanged', (a) => { store.account = lc(a?.[0] || '') || null; changed(); });
}

// ---------- cost ----------
let costText = null; let costAsked = null; // the newest note the line was worked out from
/** "recent notes cost 5 to 19 cents · public forever" from the newest receipts; under 3 receipts, "posting costs gas · public forever". */
export function costWords(cents) {
  if (!Array.isArray(cents) || cents.length < 3) return 'posting costs gas · public forever';
  const lo = Math.min(...cents); const hi = Math.max(...cents);
  if (hi < 1) return 'recent notes cost under a cent · public forever';
  // both ends in one unit: cents while the dearest is under a dollar, else dollars ("$0.05 to $5.00")
  let a; let b; let unit = '';
  if (hi < 99.5) { a = lo < 1 ? 'under 1' : `${Math.round(lo)}`; b = `${Math.round(hi)}`; unit = b === '1' ? ' cent' : ' cents'; }
  else { const d = (c) => `$${(Math.max(c, 1) / 100).toFixed(2)}`; a = lo < 1 ? 'under $0.01' : d(lo); b = d(hi); }
  return `recent notes cost ${a === b ? '' : `${a} to `}${b}${unit} · public forever`;
}
async function readCost(ask = call) {
  // asked once the notes are read, so the newest receipts are known
  const notes = store.notes.filter((n) => n.kind === 0);
  if (store.state !== 'live' || costAsked === (notes[0]?.id || '')) return; costAsked = notes[0]?.id || '';
  if (notes.length < 3) { costText = costWords([]); changed(); return; }
  try {
    // the newest notes (kind 0) only: a like or a hide is not a note and never counts toward the three receipts
    const txs = [...new Set(store.notes.filter((n) => n.kind === 0).map((n) => n.tx))].slice(0, 8);
    const rs = (await Promise.all(txs.map((t) => ask('eth_getTransactionReceipt', [t]).catch(() => null))))
      .filter((r) => r && r.status === '0x1' && r.gasUsed && r.effectiveGasPrice);
    const d = String(await ask('eth_call', [{ to: ETH_USD, data: '0xfeaf968c' }, 'latest'])).replace(/^0x/, '');
    const answer = BigInt(`0x${d.substr(64, 64)}`); const updated = parseInt(d.substr(192, 64), 16);
    if (rs.length < 3 || answer <= 0n || d.substr(64, 1) >= '8' || Date.now() / 1000 - updated > 86400) { costText = costWords([]); changed(); return; }
    const cents = rs.map((r) => Number(BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice || '0x0') * answer * 100n / 10n ** 22n) / 10000);
    costText = costWords(cents); changed();
  } catch { costText = costWords([]); changed(); }
}

// ---------- posting ----------
/** Asks window.ethereum for one transaction: post(text, target, parent, kind) to Sidenotes, no ether. */
export async function sendPost(win, { text = '', target = null, parent = ZERO_ID, kind = 0, author = null, self = false, onSent = null }, say) {
  const eth = win.ethereum;
  if (!eth?.request) throw new Error('posting needs a browser wallet in this browser; reading works without one');
  // a new note or reply is about an app, a token, a site or a swarm job, never a transaction; a like or a hide names its note and keeps that note's target, so every reader finds it there
  // a post (self) has no target yet: it is the poster's own address, read when the wallet answers below
  const pn = parent && parent !== ZERO_ID ? store.byId.get(lc(parent)) : null;
  const okTarget = self || (pn && postOf(pn) ? target === pn.target : writeTarget(target) === target);
  if (kind === 0 && !okTarget) throw new Error('appcaster writes notes about apps, tokens, sites, swarm jobs and your own profile only');
  if (bytesOf(text) > MAX_BYTES) throw new Error(`a note holds up to ${MAX_BYTES.toLocaleString('en-US')} bytes`);
  const accs = await eth.request({ method: 'eth_requestAccounts' });
  const from = lc(accs?.[0]);
  if (!from) throw new Error('the wallet gave no account');
  store.account = from;
  if (author && author !== from) throw new Error('only the author of a note can hide it');
  if (self) target = `eip155:1:${from}`; // a post: the wallet that answered is the one it is about
  const chain = await eth.request({ method: 'eth_chainId' });
  if (parseInt(chain, 16) !== 1) await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1' }] });
  say('confirm in your wallet');
  const hash = lc(await eth.request({ method: 'eth_sendTransaction', params: [{ from, to: SIDENOTES, value: '0x0', data: encodePost(text, target, parent, kind) }] }));
  // the row that shows at once names the wallet that sent it and the target it was sent with, not whoever is active later
  onSent?.(hash, { from, target });
  say('waiting for the transaction to confirm…');
  for (let i = 0; i < 120; i++) {
    const r = await call('eth_getTransactionReceipt', [hash]).catch(() => null);
    if (r) {
      if (r.status !== '0x1') { const e = new Error('the transaction failed; nothing was posted'); e.hash = hash; throw e; }
      const logs = (r.logs || []).filter((l) => lc(l.address) === SIDENOTES && l.topics?.[0] === TOPIC).map(decodeNote).filter(Boolean);
      for (const n of logs) { store.times.set(n.block, Math.floor(Date.now() / 1000)); MINE.add(n.id); }
      addNotes(logs); changed();
      return { hash, note: logs[0] || null, kind };
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
  const e = new Error('no receipt yet; check the transaction'); e.hash = hash; throw e;
}
const txLink = (doc, hash, words = 'view transaction') => (/^0x[0-9a-f]{64}$/.test(hash || '') ? link(doc, `${EXPLORER}/tx/${hash}`, words, 'q', true) : null);

// ---------- drawing ----------
const OPEN = new Map(); // row key -> subject whose thread is open in place
const DRAFTS = new Map(); // box key -> draft text, so a redraw keeps what was typed
const FLASH = new Map(); // owner + box key -> { key, owner, text, hash, error }: two panels showing one note keep their own messages
const fkey = (key, owner) => `${owner}\u0000${key}`;
const REPLYING = new Map(); // thread key -> ids of the notes whose replies and reply box are open
const isReplying = (tkey, id) => Boolean(REPLYING.get(tkey)?.has(id));
function setReplying(tkey, id, on) {
  const s = REPLYING.get(tkey) || REPLYING.set(tkey, new Set()).get(tkey);
  if (on) s.add(id); else { s.delete(id); if (!s.size) REPLYING.delete(tkey); }
}
let WIN = globalThis;
// Every message belongs to the panel (or row bar) that started it: its owner. A page change moves PAGE_GEN on and a
// panel that closes moves its own number on, so a wallet answer that arrives later is kept out of every status line.
const GEN = new Map(); // owner -> generation
let PAGE_GEN = 0;
const tokOf = (owner) => { if (!GEN.has(owner)) GEN.set(owner, 0); return `${PAGE_GEN}:${GEN.get(owner)}`; };
/** Closes an owner and everything opened inside it ("row:x" closes "row:x|reply:7" too). */
function retire(owner) { for (const o of [...GEN.keys()]) if (o === owner || o.startsWith(`${owner}|`)) GEN.set(o, GEN.get(o) + 1); }
const flashOf = (key, owner) => { const f = FLASH.get(fkey(key, owner)); return f && f.tok === tokOf(owner) ? f : null; };
function setFlash(key, owner, f) { FLASH.set(fkey(key, owner), { ...f, key, owner, tok: tokOf(owner) }); }

function fillStatus(doc, p, key, owner) {
  const f = flashOf(key, owner);
  p.className = `note-status${f?.error ? ' err' : ''}`;
  p.replaceChildren(...(f ? [doc.createTextNode(f.text)] : []));
  const a = f ? txLink(doc, f.hash) : null;
  if (a) { p.appendChild(doc.createTextNode(' · ')); p.appendChild(a); }
}
function status(doc, key, owner) {
  const p = h(doc, 'p', { class: 'note-status', role: 'status', 'data-status': key, 'data-owner': owner });
  fillStatus(doc, p, key, owner);
  return p;
}
const BUSY = new Set(); // keys with a wallet request or a receipt still open: one at a time for each box or note
/**
 * Runs one wallet action for `owner` (the panel or row bar it was started in). Its words go to that owner's status
 * lines as well as to FLASH, so a result that reads the same as the last one still replaces "asking your wallet…".
 * Once the owner closed or the page changed, the words go nowhere; the transaction's own bookkeeping still runs.
 */
function act(doc, key, owner, done, fn) {
  if (BUSY.has(key)) return;
  BUSY.add(key);
  const tok = tokOf(owner);
  const say = (f) => {
    if (tokOf(owner) !== tok) return;
    setFlash(key, owner, f);
    for (const p of Array.from(doc.querySelectorAll?.('[data-status]') || [])) if (p.getAttribute('data-status') === key && p.getAttribute('data-owner') === owner) fillStatus(doc, p, key, owner);
  };
  const end = (f) => { BUSY.delete(key); say(f); done(); changed(); };
  say({ text: 'asking your wallet…' }); done();
  fn((text) => say({ text })).then((r) => end({ text: 'posted', hash: r.hash, hide: r.kind === 2 }),
    (e) => end({ text: e?.code === 4001 ? 'you declined in your wallet; nothing was sent' : `not posted: ${e?.message || e}`, hash: e?.hash || null, error: true }));
}
/** A "like" or "hide" button: off while this note's last action is still open. */
const NO_WALLET = 'not sent: this needs a browser wallet in this browser';
/** A like or a hide: without a browser wallet it says so and asks nothing. */
function pressAct(doc, k, owner, done, kind, post) {
  if (!WIN.ethereum?.request) { setFlash(k, owner, { text: NO_WALLET, error: true }); changed(); return; }
  act(doc, k, owner, done, (say) => post(say).then((r) => { if (kind === 1 && r?.hash) LIKED.add(r.likeOf); return r; }));
}
function actButton(doc, n, kind, words, owner, attrs = {}) {
  const k = `act:${n.id}`;
  const b = h(doc, 'button', { type: 'button', class: 'q-btn', 'data-focus': `note:${n.id}:${kind === 2 ? 'hide' : 'like'}`, ...attrs }, words);
  b.disabled = BUSY.has(k);
  b.addEventListener?.('click', () => pressAct(doc, k, owner, () => { b.disabled = BUSY.has(k); }, kind, (say) => sendPost(WIN, { target: n.target, parent: n.id, kind, author: kind === 2 ? n.author : null }, say).then((r) => ({ ...r, likeOf: n.id }))));
  return b;
}
/** The heart of a bar: likes the note (`n`) or the thing (`thing`); filled once this visitor liked it. */
function heart(doc, { n = null, thing = null }, owner) {
  const set = n ? likesOf(n.id) : thingLikes(thing);
  const id = n ? n.id : thing;
  const k = `act:${id}`;
  const liked = LIKED.has(id) || Boolean(store.account && set.has(store.account));
  const b = actButtonOf(doc, 'like', set.size, { 'aria-pressed': String(liked), 'data-focus': `like:${id}`, 'aria-label': `like${set.size ? ` · ${set.size}` : ''}` });
  if (liked) b.classList?.add('on');
  b.disabled = BUSY.has(k);
  const target = n ? n.target : writeTarget(thing);
  b.addEventListener?.('click', () => pressAct(doc, k, owner, () => { b.disabled = BUSY.has(k); }, 1,
    (say) => sendPost(WIN, { target, parent: n ? n.id : ZERO_ID, kind: 1 }, say).then((r) => ({ ...r, likeOf: id }))));
  return b;
}

/** The post box: a labelled text area counted in bytes as typed, "post note", and the cost line. */
export function postBox(doc, target, { parent = null, label = null, key = null, posted = null, onEscape = null, owner = null } = {}) {
  const k = key || `box:${target}:${parent?.id || ''}`;
  const own = owner || k; // the panel the box sits in: its messages go when that panel closes
  // the label points at this box's own text area: every drawn box gets an id of its own (two boxes never share one)
  const id = `nb-${Math.abs([...k].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)).toString(36)}-${++BOX_N}`;
  const ta = h(doc, 'textarea', { id, class: 'note-input', rows: '3', placeholder: parent ? 'write a reply' : 'write a note', spellcheck: 'true' });
  ta.value = DRAFTS.get(k) || '';
  const count = h(doc, 'span', { class: 'note-count', 'aria-live': 'polite' });
  const btn = h(doc, 'button', { type: 'submit', class: 'btn primary note-post' }, parent ? 'reply' : 'post note');
  // paint() only draws the count and the button; typing is what stores the draft, so a box a redraw has replaced
  // never writes its old text back over a newer draft
  const paint = () => { const n = bytesOf(ta.value); count.textContent = `${n.toLocaleString('en-US')} / 4,000 bytes`; count.classList?.toggle('over', n > MAX_BYTES); btn.disabled = BUSY.has(k) || n > MAX_BYTES || !ta.value.trim(); };
  ta.addEventListener?.('input', () => { DRAFTS.set(k, ta.value); paint(); }); paint();
  // Escape closes an open note or reply box while it is empty
  if (onEscape) ta.addEventListener?.('keydown', (e) => { if (e.key === 'Escape' && !ta.value.trim() && !BUSY.has(k)) { e.preventDefault(); FLASH.delete(fkey(k, own)); onEscape(); } });
  if (!costText) readCost();
  const form = h(doc, 'form', { class: 'note-box', 'data-box': k },
    h(doc, 'label', { for: id, class: 'note-label' }, label || (parent ? 'reply' : 'add a note')),
    ta,
    h(doc, 'div', { class: 'note-row' }, btn, count),
    h(doc, 'p', { class: 'note-cost' }, costText || 'posting costs gas · public forever'),
    status(doc, k, own));
  form.addEventListener?.('submit', (e) => {
    e.preventDefault();
    if (BUSY.has(k) || !ta.value.trim() || bytesOf(ta.value) > MAX_BYTES) return;
    const text = ta.value;
    act(doc, k, own, paint, (say) => sendPost(WIN, { text, target, parent: parent?.id || ZERO_ID, kind: 0 }, say).then((r) => {
      // a draft changed while the first one was being sent stays in its box (the redraw fills the box from DRAFTS);
      // a reply's box stays open under the replies, the new one among them, with "posted · view transaction"
      const same = (DRAFTS.get(k) || '') === text;
      if (same) { DRAFTS.delete(k); if (ta.value === text) ta.value = ''; }
      posted?.();
      return r;
    }));
  });
  return form;
}

/**
 * One note in a thread, built like every row: sentence ("{author} left a note", "… replied to {author}", "on {thing}"
 * when it is about something under the subject), time, text, then the bar. The bubble opens this note's replies
 * with a reply box (closed, they are not drawn); the heart likes it; "all 3 notes on {thing}" (onAll) after the heart.
 */
function noteItem(doc, n, subject, kidsOf, tkey, onLabel, self = null, onAll = null) {
  const names = S().names || null;
  const rkey = `${tkey}|reply:${n.id}`; // the open replies are a panel of their own inside the thread: its children are drawn under it
  if (self && n.id === self) {
    const kids = kidsOf(tkey);
    // the note the row already shows: marked, not repeated (its own hide stays here for its author)
    const hideSelf = store.account && store.account === n.author ? actButton(doc, n, 2, 'hide', tkey) : null;
    return h(doc, 'li', { class: 'note note-self', 'data-note': n.id },
      h(doc, 'p', { class: 'note-meta' }, 'this note', hideSelf ? ' · ' : null, hideSelf), status(doc, `act:${n.id}`, tkey),
      kids && kids.length ? h(doc, 'ol', { class: 'note-replies' }, ...kids) : null);
  }
  const k = `act:${n.id}`;
  const to = replyTarget(n);
  const nReplies = repliesOf(n.id).length;
  const who = walletLabel(n.author, names);
  const open = isReplying(tkey, n.id);
  let me = null; // this note's element: its bubble changes only its own replies and reply box (tail), nothing above it
  let talk = null;
  const tail = () => {
    const kids = isReplying(tkey, n.id) ? kidsOf(rkey) : [];
    // the open reply thread's own hidden notes: the script's line right under its replies, closing with them
    const line = isReplying(tkey, n.id) ? hlLine(doc, hiddenIn((x) => answers(x, n.id))) : null;
    line?.setAttribute?.('data-tail', '');
    return [kids.length ? h(doc, 'ol', { class: 'note-replies', 'data-tail': '' }, ...kids) : null, line,
      to && isReplying(tkey, n.id) ? postBox(doc, to, { parent: n, label: `reply to ${who}`, key: replyKey(n.id, rkey), onEscape: closeReply, owner: rkey }) : null].filter(Boolean);
  };
  const retail = () => {
    if (!me) return;
    if (HL.later.size) { local(me); return; } // answers came since this thread was drawn: its panel is drawn again with them
    // the bubble keeps its place on screen: measured before, put back after (a shorter page near its end would pull it)
    const top0 = talk?.getBoundingClientRect?.().top;
    for (const c of Array.from(me.children || [])) if (c.hasAttribute?.('data-tail') || c.getAttribute?.('data-box') === replyKey(n.id, rkey)) me.removeChild(c);
    for (const c of tail()) me.appendChild(c);
    talk?.setAttribute?.('aria-expanded', String(isReplying(tkey, n.id)));
    syncSig(rowOf(me));
    if (talk && top0 != null) keepRow(me.ownerDocument || doc, talk, top0);
  };
  const closeReply = () => { setReplying(tkey, n.id, false); dropFlash(rkey); FLASH.delete(fkey(replyKey(n.id, rkey), rkey)); const back = me?.contains?.(WIN.document?.activeElement) && WIN.document.activeElement !== talk; retail(); if (back) talk?.focus?.({ preventScroll: true }); };
  const apps = S().apps || {};
  const app = appOfTarget(n.target);
  const bar = rowBarOf(doc, { tx: n.tx, ...outOf(n.target, app, apps) });
  if (to) {
    talk = actButtonOf(doc, 'talk', nReplies, { 'aria-expanded': String(open), 'data-focus': `note:${n.id}:reply`, 'aria-label': nReplies ? `${nReplies} ${nReplies === 1 ? 'reply' : 'replies'} to ${who} · reply` : `reply to ${who}` });
    talk.addEventListener?.('click', () => { if (isReplying(tkey, n.id)) closeReply(); else { setReplying(tkey, n.id, true); retail(); } });
    talk.addEventListener?.('keydown', (e) => { if (e.key === 'Escape' && isReplying(tkey, n.id) && boxEmpty(me, (f) => f.parentNode === me)) { e.preventDefault(); closeReply(); } });
    bar.replaceChild(talk, bar.querySelector('[data-slot="talk"]'));
  } else bar.removeChild(bar.querySelector('[data-slot="talk"]'));
  const like = heart(doc, { n }, tkey);
  bar.replaceChild(like, bar.querySelector('[data-slot="like"]'));
  let after = like;
  // "all 3 notes on {thing}" when the thing has other notes and the link leads somewhere this thread is not
  const count = threadCount(n.target);
  const go = count > 1 && onAll && !postOf(n) ? onAll(n.target) : null;
  if (go) {
    const th = h(doc, 'button', { type: 'button', class: 'q-btn all-notes', 'data-focus': `note:${n.id}:thing` }, `all ${count} notes on ${thingWords(n.target, true)}`);
    th.addEventListener?.('click', go);
    const wrap = allWrap(doc, th);
    bar.insertBefore(wrap, after.nextSibling); after = wrap;
  }
  // "hide" stays a word, inside an open thread, on the visitor's own notes only
  const hide = store.account && store.account === n.author ? actButton(doc, n, 2, 'hide', tkey) : null;
  if (hide) { hide.classList?.add('bar-hide'); bar.insertBefore(hide, after.nextSibling); }
  const s = h(doc, 'p', { class: 'sentence' }, walletName(doc, n.author, names));
  const parent = store.byId.get(n.parent);
  if (parent && parent.kind === 0) { s.appendChild(doc.createTextNode(' replied to ')); s.appendChild(walletName(doc, parent.author, names)); }
  else s.appendChild(doc.createTextNode(' left a note'));
  if (n.target !== subject && !postOf(n)) {
    const label = h(doc, 'button', { type: 'button', class: 'note-on' }, thingWords(n.target, false));
    label.addEventListener?.('click', () => onLabel(n.target));
    s.appendChild(doc.createTextNode(' on ')); s.appendChild(label);
  }
  // the time line is drawn from the start (empty until the block's time is read), so nothing below it moves
  const when = noteTime(n) != null ? h(doc, 'p', { class: 'sub' }, h(doc, 'span', { 'data-time': noteTime(n) }, noteWhen(n))) : h(doc, 'p', { class: 'sub' });
  me = h(doc, 'li', { class: 'note', 'data-note': n.id },
    s, when,
    h(doc, 'p', { class: 'note-text' }, n.text),
    bar,
    status(doc, k, tkey),
    ...(open ? tail() : []));
  return me;
}
/** "all 3 notes on {thing}" in a bar: its own box, so a long label scrolls inside the bar's one line. */
function allWrap(doc, th) { return h(doc, 'span', { class: 'all-notes-wrap' }, th); }
/** The feed, app or profile row an element sits in (its content signature is kept in step). */
function rowOf(el) { let e = el; while (e && e.rowSig === undefined) e = e.parentNode; return e || null; }
/** Notes of a thread the visitor hid in this visit: gone from the thread, but their "posted · view transaction" line stays in their place. */
function goneNotes(subject, only, owner) {
  const keep = new Set(threadNotes(subject, only).map((n) => n.id));
  return notesNow().filter((n) => n.kind === 0 && !keep.has(n.id) && flashOf(`act:${n.id}`, owner)?.hide && (only ? n.target === subject : inScope(n.target, subject)));
}
function goneItem(doc, n, owner) {
  return h(doc, 'li', { class: 'note note-gone', 'data-note': n.id }, h(doc, 'p', { class: 'note-meta' }, 'you hid this note'), status(doc, `act:${n.id}`, owner));
}
/** Where no note shows: still reading, the read failed, or there are none. */
const emptyWords = () => (store.state === 'reading' ? 'reading notes…' : store.state === 'error' ? 'notes could not be read just now' : 'no notes yet');
const SHOWN = new Map(); // panel key -> ids of the notes drawn in it (their messages go when the panel closes)
function shownIn(key, ids) { const s = SHOWN.get(key) || SHOWN.set(key, new Set()).get(key); for (const id of ids) if (id) s.add(id); }
/** A thread: notes newest first, replies indented under their note (oldest first) once its bubble is pressed. */
export function threadList(doc, subject, only, tkey, onLabel, self = null, onAll = null) {
  const shown = threadNotes(subject, only);
  const gone = goneNotes(subject, only, tkey);
  shownIn(tkey, [...shown.map((n) => n.id), ...gone.map((n) => n.id)]);
  const ids = new Set(shown.map((n) => n.id));
  const kidsOf = new Map();
  for (const n of shown) if (ids.has(n.parent)) (kidsOf.get(n.parent) || kidsOf.set(n.parent, []).get(n.parent)).push(n);
  // a note's replies are drawn under its own replies panel (owner), so closing it drops their messages too
  const item = (n, owner = tkey) => (n.gone ? goneItem(doc, n.note, owner) : noteItem(doc, n, subject, (o) => (kidsOf.get(n.id) || []).slice().reverse().map((x) => item(x, o)), owner, onLabel, self, onAll));
  const top = [...shown.filter((n) => !ids.has(n.parent)), ...gone.map((n) => ({ gone: true, note: n, block: n.block, logIndex: n.logIndex }))]
    .sort((a, b) => b.block - a.block || b.logIndex - a.logIndex);
  if (!top.length) return h(doc, 'p', { class: 'empty note-empty' }, emptyWords());
  return h(doc, 'ol', { class: 'thread' }, ...top.map((x) => item(x)));
}
/** Under a thread or a notes tab with hidden notes: the script's line ("1 note hidden: spam"). No way to reveal them. */
export function threadLine(doc, subject, only = false) {
  const scoped = (n) => (only ? n.target === subject : inScope(n.target, subject) || (() => { for (const p of ancestors(n)) if (inScope(p.target, subject)) return true; return false; })());
  return hlLine(doc, hiddenIn(scoped));
}
/** The replies to one note (and replies to those), oldest first, without the note itself. */
export function repliesOf(id) {
  const out = []; const want = new Set([id]);
  for (const n of [...notesNow()].reverse()) if (want.has(n.parent) && n.kind === 0 && noteShows(n)) { want.add(n.id); out.push(n); }
  return out;
}
/** Whether `x` answers the note `id`, or a reply to it. */
function answers(x, id) { if (!x) return false; if (x.parent === id) return true; for (const p of ancestors(x)) if (p.parent === id) return true; return false; }
/** Under a note row: only that note's replies (never the note again), then "reply to {author}", which posts a reply to it. */
export function repliesInPlace(doc, n, rowKey, onLabel, onEscape = null) {
  const key = `${rowKey}|replies`; // the replies panel owns its messages; they go when it closes (dropFlash(rowKey))
  const shown = repliesOf(n.id);
  const ids = new Set(shown.map((x) => x.id));
  // a reply the visitor hid in this visit leaves its "posted · view transaction" line in its place
  const gone = new Set(notesNow().filter((x) => !ids.has(x.id) && x.kind === 0 && flashOf(`act:${x.id}`, key)?.hide && answers(x, n.id)));
  const list = [...shown, ...gone].sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);
  shownIn(key, list.map((x) => x.id));
  const kidsOf = new Map();
  for (const x of list) if (ids.has(x.parent)) (kidsOf.get(x.parent) || kidsOf.set(x.parent, []).get(x.parent)).push(x);
  // a reply's "all 3 notes on {thing}" opens the thing's thread under the row
  const onAll = (t) => () => onLabel(t);
  const item = (x, owner = key) => (gone.has(x) ? goneItem(doc, x, owner) : noteItem(doc, x, n.target, (o) => (kidsOf.get(x.id) || []).map((y) => item(y, o)), owner, onLabel, null, onAll));
  const to = replyTarget(n);
  const who = walletLabel(n.author, S().names || null);
  const hideOwn = store.account && store.account === n.author ? actButton(doc, n, 2, 'hide', key) : null;
  return h(doc, 'div', { class: 'thread-box replies-box' },
    hideOwn ? h(doc, 'p', { class: 'quiet note-acts' }, h(doc, 'span', { class: 'note-meta' }, 'your note'), hideOwn) : null,
    // the hide's "asking your wallet…", "posted" or "not posted" belongs to this panel and goes when it closes
    hideOwn ? status(doc, `act:${n.id}`, key) : null,
    list.length ? h(doc, 'ol', { class: 'thread' }, ...list.filter((x) => !ids.has(x.parent)).map((x) => item(x))) : null,
    hlLine(doc, hiddenIn((x) => answers(x, n.id))),
    to ? postBox(doc, to, { parent: n, label: `reply to ${who}`, key: replyKey(n.id, key), onEscape, owner: key }) : null);
}
const VIEW = new Map(); // host key -> subject being shown after a label was pressed
/** A thread in place (under a feed row): the thread, then the post box at its end. */
export function threadInPlace(doc, subject, key, { self = null, onEscape = null, chooser = null } = {}) {
  const cur = VIEW.get(key) || subject;
  const to = writeTarget(cur);
  const back = cur !== subject ? h(doc, 'button', { type: 'button', class: 'q-btn note-back' }, `← back to ${thingWords(subject, true)}`) : null;
  let box = null;
  back?.addEventListener?.('click', () => { VIEW.delete(key); local(box); });
  const view = (t) => { VIEW.set(key, t); local(box); };
  // "all 3 notes on {thing}" on a note about something under this thread's subject shows that thing's notes here
  const onAll = (t) => (t === cur ? null : () => view(t));
  box = h(doc, 'div', { class: 'thread-box' },
    chooser,
    cur !== subject ? h(doc, 'p', { class: 'note-meta' }, `notes on ${thingWords(cur, true)}`) : null, back,
    threadList(doc, cur, false, key, view, self, onAll),
    threadLine(doc, cur, false),
    to ? postBox(doc, to, { label: boxLabel(to), key: `box:${key}:${to}`, posted: () => { if (to !== cur) VIEW.set(key, to); }, onEscape, owner: key }) : null);
  return box;
}

/** The thing a feed row is about: a minted token, a site row's site (an app's site too), a swarm work row's or delivery's job, else the app. */
export function rowSubject(it, apps) { const c = rowChoices(it, apps); return c.thing || c.job; }
/**
 * What a row's note may be about: the thing (a token such as a door, else the app, else the site) and the swarm job
 * that made it. A new note goes to the thing by default; the row's chooser offers the job too when there are both.
 */
export function rowChoices(it, apps) {
  if (it.kind === 'note') return { thing: it.subject, job: null };
  const appOf = (x) => { const a = x && apps?.[lc(x)] ? leadOf(apps, lc(x)) : null; return a ? appSubject(a) : null; };
  if (it.kind === 'swarmrow') {
    // the order the row names them: its app (a site that belongs to an app reads as the app's), else its site
    return { thing: appOf(it.app) || (it.host ? siteSubject(it.host) : null) || (isAddr(it.orderer) ? appOf(it.orderer) : null), job: it.job ? jobSubject(it.job) : null };
  }
  // a swarm delivery: the job is known from the build's table or read live; the thing is there at once
  const job = it.who === 'swarm' && it.kind === 'tx' ? jobOfDelivery(it.tx, lc(it.app)) : null;
  return { thing: rowThing(it, apps), job: job ? jobSubject(job) : null };
}
/** A row's thing: a minted token, an issue, a painted door's first token, else its app. */
function rowThing(it, apps) {
  const m = (it.mints || []).find((e) => (e.tokenId ?? e.args?.tokenId ?? e.args?.id) != null);
  if (m) return tokenSubject(lc(m.contract || m.app), String(m.tokenId ?? m.args?.tokenId ?? m.args?.id));
  // an issue published by the app that holds its tokens (IMD Daily's IssuePublished: issue id 53 is token 53, printed #54)
  const pub = (it.events || []).find((e) => e?.event === 'IssuePublished' && /^\d+$/.test(String(e.args?.issueId ?? '')) && isAddr(srcOf(e)));
  if (pub) return tokenSubject(srcOf(pub), String(pub.args.issueId));
  const door = (it.events || []).find((e) => e?.args?.day != null && /^\d+$/.test(String(e.args.day)) && isAddr(srcOf(e)));
  const dt = door ? doorToken(srcOf(door), String(door.args.day)) : null;
  if (dt) return dt;
  const a = it.app && apps?.[lc(it.app)] ? leadOf(apps, lc(it.app)) : lc(it.app);
  return /^0x[0-9a-f]{40}$/.test(a || '') ? appSubject(a) : null;
}
/** A door's token: the lowest token id the loaded events or cached pictures give that door ("door 15"), else null. */
export function doorToken(c, day) {
  let best = null;
  const take = (id) => { if (/^\d+$/.test(String(id ?? '')) && (best == null || Number(id) < best)) best = Number(id); };
  for (const e of S().events || []) if (e?.args?.day != null && String(e.args.day) === day && srcOf(e) === c) take(mintId(e));
  const nm = `${appName(appsNow(), appOfAddr(c) || c)} door ${day} #`;
  for (const [k, v] of Object.entries(S().media || {})) if (k.startsWith(`mint:${c}:`) && String(v?.text || '').startsWith(nm)) take(k.slice(c.length + 6));
  return best == null ? null : tokenSubject(c, String(best));
}
/** Drops the messages of a panel that closes (its boxes, and the notes and likes shown in it). */
function dropFlash(key, ids = []) {
  retire(key); // an answer still on its way for this panel is kept out of every status line
  const all = [...ids, ...(SHOWN.get(key) || [])];
  for (const s of [...SHOWN.keys()]) if (s.startsWith(`${key}|`)) { all.push(...SHOWN.get(s)); SHOWN.delete(s); }
  SHOWN.delete(key);
  for (const r of [...REPLYING.keys()]) if (r === key || r.startsWith(`${key}|`)) REPLYING.delete(r);
  // every message this panel (or a panel inside it) owns goes, a pending one's too; the row's own bar loses the
  // messages of the notes shown here. Another panel's messages stay, even for the same note: that panel owns them.
  const owned = (f) => f && typeof f.owner === 'string' && (f.owner === key || f.owner.startsWith(`${key}|`));
  for (const [k, f] of [...FLASH]) {
    const raw = String(f?.key ?? '');
    if (owned(f) || (!BUSY.has(raw) && (raw.includes(key) || (f?.owner === `bar:${key}` && all.some((id) => raw === `act:${id}` || raw === `reply:${id}` || raw.startsWith(`reply:${id}@`)))))) FLASH.delete(k);
  }
}
const focusSoon = (sel) => WIN.setTimeout?.(() => WIN.document?.querySelector?.(`[data-focus="${sel}"]`)?.focus?.({ preventScroll: true }), 60);
/** Whether every note box whose key holds one of `parts` is empty (Escape on a bubble closes only an empty box). */
const draftsEmpty = (...parts) => ![...DRAFTS].some(([k, v]) => String(v || '').trim() && parts.some((p) => k.includes(p)));
/** Whether the box drawn in this panel (`host`'s own, never a box nested deeper or in another panel) is empty. */
function boxEmpty(host, pick) {
  const forms = Array.from(host?.querySelectorAll?.('form.note-box') || []).filter((f) => pick(f));
  return forms.every((f) => !String(f.querySelector?.('textarea')?.value || '').trim());
}
/** A row's content signature again after it was repainted in place, so a later page redraw keeps it (adoptRows). */
function syncSig(li) {
  if (!li || li.rowSig === undefined) return;
  li.rowSig = `${li.className || ''}|${rowSig(li)}`;
  const unit = li.foldedIn || li;
  if (unit.unitSig !== undefined) unit.unitSig = [unit, ...(unit.foldRows || [])].map((x) => x.rowSig).join('\n');
}
/**
 * Opening or closing a thread, a reply box or a note box repaints only the row or panel it is in (its host's
 * notesRepaint), never the page: nothing above the row moves, pictures stay loaded and the list is not redrawn.
 * Focus goes back to the same control (by data-focus) without scrolling.
 */
function local(el) {
  let e = el; while (e && !e.notesRepaint) e = e.parentNode;
  if (!e || e.isConnected === false) { changed(); return; }
  const doc = e.ownerDocument; const a = doc?.activeElement;
  settleLater(); // a newly hidden note is left out when this thread is drawn again
  // the panel the visitor opened, closed or switched is drawn with the newest answers (its counts and line too)
  if (e.freshKey) markFresh(e.freshKey);
  const fk = a && e.contains?.(a) ? a.getAttribute?.('data-focus') : null;
  const top0 = e.getBoundingClientRect?.().top;
  const nu = e.notesRepaint() || e;
  syncSig(nu);
  // a notes tab drawn again: its "notes · N" tab counts what the tab now shows
  if (String(e.freshKey || '').startsWith('panel:')) { const tab = doc?.querySelector?.('[data-focus="notes-tab:notes"]'); const want = `notes · ${panelCount(e.freshKey.slice(6))}`; if (tab && tab.textContent !== want) tab.textContent = want; }
  keepRow(doc, nu, top0);
  if (fk) { const b = Array.from(nu.querySelectorAll?.('[data-focus]') || []).find((x) => x.getAttribute('data-focus') === fk); b?.focus?.({ preventScroll: true }); }
}
// A panel that closes near the end of the page makes the page shorter than where the reader is, and the browser pulls
// the scroll up to the new end, moving the row down the screen. Room is kept at the page's end (#keep-room) so the row
// stays where it was; the room shrinks as the reader scrolls back into the shorter page and goes on a page change.
function room(doc, make) {
  let sp = doc.getElementById?.('keep-room');
  if (!sp && make) { sp = doc.createElement('div'); sp.id = 'keep-room'; sp.setAttribute('aria-hidden', 'true'); sp.style.height = '0px'; doc.body.appendChild(sp); }
  return sp || null;
}
const roomOf = (sp) => parseFloat(sp?.style?.height || '0') || 0;
function keepRow(doc, row, top0) {
  const win = doc?.defaultView;
  if (!win || top0 == null || !Number.isFinite(top0) || !row?.getBoundingClientRect || row.isConnected === false) return;
  const d = row.getBoundingClientRect().top - top0;
  if (Math.abs(d) < 0.5) return;
  const want = win.scrollY + d;
  const max = doc.documentElement.scrollHeight - win.innerHeight;
  if (want > max) { const sp = room(doc, true); sp.style.height = `${Math.ceil(roomOf(sp) + want - max)}px`; }
  win.scrollTo(win.scrollX, Math.max(0, want));
  if (!keepRow.on) {
    keepRow.on = true;
    win.addEventListener('scroll', () => {
      const sp = room(doc, false); const h0 = roomOf(sp); if (!h0) return;
      const spare = doc.documentElement.scrollHeight - (win.scrollY + win.innerHeight); // room the reader is not using
      if (spare > 0) sp.style.height = `${Math.max(0, h0 - spare)}px`;
    }, { passive: true });
    win.addEventListener('hashchange', () => { const sp = room(doc, false); if (sp) sp.style.height = '0px'; });
  }
}
/** Fills a row's bar: the bubble opens the thing's thread with its note box, the heart likes the thing. */
const CHOICE = new Map(); // row key -> 'job' when the visitor chose "the swarm job that made it"
function rowBar(doc, li, it, apps) {
  const subject = rowSubject(it, apps);
  const key0 = `row:${li?.getAttribute?.('data-key') || subject}`;
  return freshly(key0, () => rowBarNow(doc, li, it, apps, subject));
}
function rowBarNow(doc, li, it, apps, subject) {
  const bar = Array.from(li?.children || []).find((c) => c.classList?.contains('bar'));
  if (!subject || !li || !bar) return li;
  const key = `row:${li.getAttribute?.('data-key') || subject}`;
  const n = threadCount(subject);
  const open = OPEN.has(key);
  const close = () => { OPEN.delete(key); CHOICE.delete(key); dropFlash(key, [subject]); local(li); focusSoon(`${key}:notes`); };
  const talk = actButtonOf(doc, 'talk', n, { 'aria-expanded': String(open), 'data-focus': `${key}:notes`, 'data-slot': 'talk', 'aria-label': n ? `${n} ${n === 1 ? 'note' : 'notes'} on ${thingWords(subject, true)}` : `add a note on ${thingWords(subject, true)}` });
  talk.addEventListener?.('click', () => { if (OPEN.has(key)) close(); else { OPEN.set(key, subject); local(li); } });
  // Escape while focus is still on the bubble closes the open, empty box
  talk.addEventListener?.('keydown', (e) => { if (e.key === 'Escape' && OPEN.has(key) && boxEmpty(li, (f) => f.parentNode?.parentNode === li && f.parentNode?.classList?.contains('thread-box'))) { e.preventDefault(); close(); } });
  bar.replaceChild(talk, bar.querySelector('[data-slot="talk"]'));
  const like = heart(doc, { thing: subject }, `bar:${key}`); like.setAttribute?.('data-slot', 'like');
  bar.replaceChild(like, bar.querySelector('[data-slot="like"]'));
  // a repaint of this row: its own status line and thread go, the new ones come
  for (const k of Array.from(li.children || [])) if (k.classList?.contains('thread-box') || k.getAttribute?.('data-status') === `act:${subject}`) li.removeChild(k);
  li.insertBefore(status(doc, `act:${subject}`, `bar:${key}`), bar.nextSibling);
  if (open) {
    // "about: door 15 ▾": the thing (default) or the swarm job that made it; only when the row has both
    const ch = rowChoices(it, apps);
    const pick = ch.thing && ch.job && CHOICE.get(key) === 'job' ? ch.job : subject;
    const chooser = ch.thing && ch.job ? aboutControl(doc, {
      label: `about: ${pick === ch.job ? 'the swarm job' : shortThing(ch.thing)}`, focusKey: `${key}:about`, cls: 'about-row',
      options: [[ch.thing, shortThing(ch.thing)], [ch.job, 'the swarm job that made it']], current: pick,
      onPick: (t) => {
        // the words typed so far go with the switch to the newly chosen target's box, and focus goes into that box
        const boxes = () => Array.from(li.querySelectorAll?.('.thread-box > form.note-box') || []);
        const box0 = boxes().find((f) => String(f.getAttribute('data-box') || '').startsWith(`box:${key}:`));
        const typed = box0?.querySelector?.('textarea')?.value || '';
        const old = box0?.getAttribute?.('data-box') || null;
        if (t === ch.job) CHOICE.set(key, 'job'); else CHOICE.delete(key); VIEW.delete(key);
        const to = writeTarget(t); const nk = to ? `box:${key}:${to}` : null;
        if (typed.trim() && nk && nk !== old && !BUSY.has(old)) { DRAFTS.set(nk, typed); if (old) DRAFTS.delete(old); }
        local(li);
        const ta = nk ? boxes().find((f) => f.getAttribute('data-box') === nk)?.querySelector?.('textarea') : null;
        (ta || li.querySelector?.(`[data-focus="${key}:about"]`))?.focus?.({ preventScroll: true });
      },
    }) : null;
    li.appendChild(threadInPlace(doc, pick, key, { onEscape: close, chooser }));
  }
  li.notesRepaint = () => { rowBar(doc, li, it, apps); return li; };
  li.freshKey = key;
  return li;
}

/** Note rows for the feed: "{author} left a note on {thing} of {app}"; likes and hides are never rows. `all`: past the cut too (the feed counts those for "N new · show"). */
export function noteGroups(filterApp = null, all = false) {
  const out = [];
  for (const n of all ? store.notes : notesNow()) {
    if (!noteShows(n)) continue;
    const app = appOfTarget(n.target);
    if (filterApp && app !== filterApp && lc(filterApp) !== SIDENOTES) continue;
    out.push({ kind: 'note', note: n, subject: n.target, app: app || SIDENOTES, time: placeTime(n), block: n.block, tx: n.tx, key: `note:${n.id}`, who: 'person', author: n.author });
  }
  // a note sent from the top box whose block has not come yet: its row is there from the wallet's hash on
  for (const n of SENT.values()) {
    const app = appOfTarget(n.target);
    if (filterApp && app !== filterApp && lc(filterApp) !== SIDENOTES) continue;
    out.push({ kind: 'note', note: n, subject: n.target, app: app || SIDENOTES, time: n.time, block: n.block, tx: n.tx, key: `note:${n.id}`, who: 'person', author: n.author });
  }
  return out;
}
function noteRow(doc, it, apps, names, now, ctx = {}) { return freshly(`row:note:${it.note.id}`, () => noteRowNow(doc, it, apps, names, now, ctx)); }
function noteRowNow(doc, it, apps, names, now, ctx = {}) {
  const n = it.note;
  const parent = store.byId.get(n.parent);
  const app = appOfTarget(n.target);
  const post = postOf(n); // a post ("{author} posted") or a reply in one: no thing, no "app ↗", no "all notes on"
  const thing = post || (RE_ADDR.test(n.target) && app === RE_ADDR.exec(n.target)[1]) ? null : thingWords(n.target, false);
  // on the author's own profile the row starts with what it did, like the other rows there
  // a top-level post always reads "{author} posted", on its author's profile too
  const own = !isPost(n) && lc(ctx?.view?.wallet) === n.author;
  const s = h(doc, 'p', { class: 'sentence' }, own ? null : walletName(doc, n.author, names));
  if (parent && parent.kind === 0) { s.appendChild(doc.createTextNode(own ? 'replied to ' : ' replied to ')); s.appendChild(walletName(doc, parent.author, names)); if (!post) s.appendChild(doc.createTextNode(' on ')); }
  else if (post) s.appendChild(doc.createTextNode(own ? 'posted' : ' posted'));
  else s.appendChild(doc.createTextNode(own ? 'left a note on ' : ' left a note on '));
  // the app is named once: a transaction's sentence or a job's title often says it already
  const named = Boolean(thing && app && (RE_TX.test(n.target) || RE_JOB.test(n.target)) && thing.toLowerCase().includes(appName(apps, app).toLowerCase()));
  if (thing) s.appendChild(doc.createTextNode(app && !named ? `${thing} of ` : thing));
  if (app && !named) s.appendChild(appNameMark(doc, apps, app, appName(apps, app)));
  const key = `row:note:${n.id}`;
  // the bubble opens this note's replies and the box that answers it; "all 3 notes on {thing}" opens the thing's thread
  const replies = repliesOf(n.id).length;
  const count = threadCount(n.target);
  const mode = OPEN.get(key) || null; // 'replies' | 'thing'
  const others = !post && (count > 1 || mode === 'thing'); // an open thread stays open when a hide leaves one note
  let li = null; // this row; a toggle repaints only it
  const close = (m) => { OPEN.delete(key); VIEW.delete(key); dropFlash(key, [n.id, ...repliesOf(n.id).map((x) => x.id)]); local(li); focusSoon(`${key}:${m === 'thing' ? 'thing' : 'replies'}`); };
  const toggle = (m) => {
    if (OPEN.get(key) === m) { close(m); return; }
    if (OPEN.has(key)) { const fk = fkey(`act:${n.id}`, `bar:${key}`); const own = FLASH.get(fk); dropFlash(key); if (own) FLASH.set(fk, own); }
    OPEN.set(key, m); VIEW.delete(key); local(li);
  };
  // Escape while focus is still on the bubble (or "all 3 notes") closes the open, empty box
  // only the box of the panel that is open counts: a draft kept in the other (closed) panel stays where it is
  const escClose = (m) => (e) => { if (e.key === 'Escape' && OPEN.get(key) === m && boxEmpty(li, (f) => f.parentNode?.parentNode === li && f.parentNode?.classList?.contains('thread-box'))) { e.preventDefault(); close(m); } };
  const who = walletLabel(n.author, names);
  const rep = actButtonOf(doc, 'talk', replies, { 'aria-expanded': String(mode === 'replies'), 'data-focus': `${key}:replies`, 'aria-label': replies ? `${replies} ${replies === 1 ? 'reply' : 'replies'} to ${who}` : `reply to ${who}` });
  rep.addEventListener?.('click', () => toggle('replies'));
  rep.addEventListener?.('keydown', escClose('replies'));
  const thingName = thingWords(n.target, true);
  const th = others ? h(doc, 'button', { type: 'button', class: 'q-btn all-notes', 'aria-expanded': String(mode === 'thing'), 'data-focus': `${key}:thing` }, `all ${count} ${count === 1 ? 'note' : 'notes'} on ${thingName}`) : null;
  th?.addEventListener?.('click', () => toggle('thing'));
  th?.addEventListener?.('keydown', escClose('thing'));
  const onLabel = (t) => { OPEN.set(key, 'thing'); VIEW.set(key, t); local(li); };
  const bar = rowBarOf(doc, { tx: n.tx, ...(post ? {} : outOf(n.target, app, apps)) });
  bar.replaceChild(rep, bar.querySelector('[data-slot="talk"]'));
  const like = heart(doc, { n }, `bar:${key}`);
  bar.replaceChild(like, bar.querySelector('[data-slot="like"]'));
  if (th) bar.insertBefore(allWrap(doc, th), like.nextSibling);
  if (n.sent) { rep.disabled = true; like.disabled = true; } // a note not in a block yet has no id to reply to or like
  const when = noteTime(n) != null ? h(doc, 'p', { class: 'sub' }, h(doc, 'span', { 'data-time': noteTime(n) }, noteWhen(n, now))) : h(doc, 'p', { class: 'sub' });
  li = h(doc, 'li', { class: 'item note-item who-person', 'data-key': it.key, 'data-tx': n.tx },
    h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, s, when)),
    h(doc, 'p', { class: 'note-text note-card' }, n.text),
    bar,
    status(doc, `act:${n.id}`, `bar:${key}`),
    mode === 'replies' ? repliesInPlace(doc, n, key, onLabel, () => close('replies')) : mode === 'thing' ? threadInPlace(doc, n.target, key, { self: n.id, onEscape: () => close('thing') }) : null);
  // a repaint draws the row again and puts it in this one's place (a folded row keeps its fold)
  const me = li;
  me.notesRepaint = () => {
    const nu = noteRow(doc, it, apps, names, now, ctx);
    if (me.hasAttribute?.('hidden')) nu.setAttribute('hidden', '');
    if (me.rowSig !== undefined) nu.rowSig = me.rowSig;
    if (me.unitSig !== undefined) nu.unitSig = me.unitSig;
    if (me.foldedIn) { nu.foldedIn = me.foldedIn; const f = me.foldedIn.foldRows || []; const i = f.indexOf(me); if (i >= 0) f[i] = nu; }
    me.parentNode?.replaceChild(nu, me);
    return nu;
  };
  me.freshKey = key;
  return li;
}
/** The out button of a note: a note about a site opens that site ("site ↗"); else its app's site ("app ↗"). */
function outOf(target, app, apps) {
  if (RE_SITE.test(target)) return { site: safeUrl(target), siteWord: 'site' };
  return { site: app ? safeUrl(apps?.[app]?.siteUrl) : null, siteWord: 'app' };
}

const PANEL = new Map(); // subject -> 'all' | 'own'
/**
 * Notes sent from the top box and not in a block yet, by transaction hash: drawn as rows ("sent · view transaction")
 * from the wallet's hash until the receipt answers. Its reply and like wait for the block (they need its id).
 */
const SENT = new Map();
export const _sent = SENT; // tests
/** An app's or site's notes tab: the post box first, "everything · 12" / "just the app · 4", then the thread. */
export function notesPanel(doc, subject, ownWord = 'just the app', onClose = null) { return freshly(`panel:${subject}`, () => notesPanelNow(doc, subject, ownWord, onClose)); }
function notesPanelNow(doc, subject, ownWord, onClose) {
  // Escape in the empty box closes it: the page goes back to its first tab and focus returns to the "notes" tab that opened it
  const escPanel = () => { if (!onClose) return; dropFlash(`panel:${subject}`); onClose(); WIN.setTimeout?.(() => WIN.document?.querySelector?.('[data-focus="notes-tab:notes"]')?.focus?.(), 150); };
  const mode = PANEL.get(subject) || 'all';
  const all = threadCount(subject); const own = threadCount(subject, true);
  let panel = null;
  const chip = (k, words) => { const b = h(doc, 'button', { type: 'button', class: `chip${mode === k ? ' on' : ''}`, 'aria-pressed': String(mode === k), 'data-focus': `panel:${subject}:${k}` }, words); b.addEventListener?.('click', () => { PANEL.set(subject, k); local(panel); }); return b; };
  const key = `panel:${subject}`;
  const cur = VIEW.get(key);
  const to = cur ? writeTarget(cur) : subject;
  const back = cur ? h(doc, 'button', { type: 'button', class: 'q-btn note-back' }, '← back to all notes') : null;
  back?.addEventListener?.('click', () => { VIEW.delete(key); local(panel); });
  const view = (t) => { VIEW.set(key, t); local(panel); };
  // "all 3 notes on {app}" under "everything" shows the app's own notes ("just the app"); on a thing under it, that thing's notes
  // never on a note about the tab's own thing: that list is the one being read
  const onAll = (t) => (cur ? (t === cur ? null : () => view(t)) : t === subject ? null : () => view(t));
  panel = h(doc, 'div', { class: 'notes-panel' },
    to ? postBox(doc, to, { label: boxLabel(to), key: `box:${key}:${to}`, posted: () => { if (cur && to !== cur) VIEW.set(key, to); }, onEscape: onClose ? escPanel : null, owner: key }) : null,
    cur ? h(doc, 'p', { class: 'note-meta' }, `notes on ${thingWords(cur, true)} `, back) : h(doc, 'div', { class: 'chips', role: 'group', 'aria-label': 'which notes' }, chip('all', `everything · ${all}`), chip('own', `${ownWord} · ${own}`)),
    threadList(doc, cur || subject, cur ? false : mode === 'own', key, view, null, onAll),
    threadLine(doc, cur || subject, cur ? false : mode === 'own'));
  const me = panel;
  me.notesRepaint = () => { const nu = notesPanel(doc, subject, ownWord, onClose); me.parentNode?.replaceChild(nu, me); return nu; };
  me.freshKey = key;
  return panel;
}
/** An app's or site's notes tab closes (another tab was chosen): its open replies, boxes and messages go with it. */
export function closePanel(subject) { const key = `panel:${subject}`; dropFlash(key); VIEW.delete(key); FRESH_KEYS.delete(key); }
/** The visitor opens an app's or site's notes tab: it (and its "notes · N") is drawn with the answers known now. */
export function openPanel(subject) { markFresh(`panel:${subject}`); }
/** "notes · N" on an app or site page: counted as its notes tab draws them. */
export const panelCount = (subject) => freshly(`panel:${subject}`, () => threadCount(subject));

/** Every wallet that wrote a note, a reply, a like or a hide, with how many it wrote since `since` (null: all time). */
export function notePeople(since = null) {
  const m = new Map();
  for (const n of store.notes) {
    if (!countable(n)) continue;
    const t = placeTime(n);
    if (since != null && t != null && t < since) continue;
    const r = m.get(n.author) || { addr: n.author, count: 0, mints: 0, last: -1 };
    r.count++; r.last = Math.max(r.last, n.block);
    m.set(n.author, r);
  }
  return [...m.values()].sort((x, y) => (y.count - x.count) || (y.last - x.last) || (x.addr < y.addr ? -1 : 1)).map((r) => ({ ...r, apps: [[SIDENOTES, r.count]] }));
}
/** One wallet's notes and replies as feed rows, and how many Note logs (likes and hides too) it wrote. */
export function notesBy(addr) {
  const a = lc(addr);
  const mine = noteGroups().filter((g) => g.author === a);
  // the wallet's own posts, newest first, for its profile's "posts" section; everything else it wrote is activity
  return { rows: mine.filter((g) => !isPost(g.note)), posts: mine.filter((g) => isPost(g.note)), events: store.notes.filter((n) => n.author === a && countable(n)).length };
}
// ---------- the "about" chooser: one control for the top box and the rows ----------
/** "door 15", "Swarmvent Calendar", "x.imd.site": a thing in a few words, for a chooser. */
function shortThing(t) { const m = RE_SITE.exec(t); return m ? m[1] : thingWords(t, false); }
const OPEN_ABOUT = { close: null };
/**
 * A button ("about… ▾", "about: door 15 ▾") that opens a small list under it, over the page (nothing moves). With
 * `search`, the list starts with a field and shows what search(query) answers; else it shows `options` ([target, words]).
 * Arrow keys move between the field and the options, Enter or a click picks, Escape closes and focus goes back.
 */
export function aboutControl(doc, { label, options = [], current = null, search = null, onPick, focusKey, cls = '' }) {
  const id = `about-${++BOX_N}`;
  const btn = h(doc, 'button', { type: 'button', class: 'about-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': id, 'data-focus': focusKey },
    h(doc, 'span', { class: 'about-lab' }, label), h(doc, 'span', { class: 'about-arrow', 'aria-hidden': 'true' }, ' ▾'));
  const pop = h(doc, 'div', { class: 'about-pop', id, hidden: '' });
  const wrap = h(doc, 'span', { class: `about ${cls}`.trim() }, btn, pop);
  const list = h(doc, 'ul', { class: 'about-list', role: 'list' });
  // no autocorrect or capitals on a phone (a pending word committed on blur would search again), and 16 px in style.css
  const field = search ? h(doc, 'input', { type: 'search', class: 'about-q', 'aria-label': 'search apps and sites by name', placeholder: 'app or site name', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false' }) : null;
  const hint = search ? h(doc, 'p', { class: 'about-hint', 'aria-live': 'polite' }) : null;
  // the answers drawn now, by target: one click listener on the list reads the tapped option's data-target
  let shown = null; const byTarget = new Map();
  // an option being pressed (pointerdown until its click, or a moment after pointerup) stays mounted: a fill that lands
  // then (a late sites list, a phone's blur committing a word) waits until the press is over
  let pressed = null; let pending = false; let pressTimer = null;
  const release = () => {
    pressed = null; if (pressTimer != null) { WIN.clearTimeout?.(pressTimer); pressTimer = null; }
    if (pending) { pending = false; if (!pop.hidden) fill(); }
  };
  const fill = () => {
    if (pressed && list.contains(pressed)) { pending = true; return; }
    const rows = search ? search(field.value) : options;
    // targets drawn before stay pickable until the redraw (the pressed one's click may still come)
    for (const r of rows) byTarget.set(r[0], r);
    // the same targets in the same order: the buttons stay (on a phone, tapping an option blurs the field, which can
    // fire "input" between the touch and its click; a replaced button would never get the click)
    const same = shown != null && rows.length === shown.length && rows.every((r, i) => r[0] === shown[i]);
    if (same) {
      const bs = Array.from(list.querySelectorAll('button'));
      rows.forEach(([, words], i) => { if (bs[i] && bs[i].textContent !== words) bs[i].textContent = words; });
    } else {
      // results can arrive while an option has focus (the sites list loads): keep focus on the same target, else the field
      const had = list.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-target') : null;
      // each option is kept by its data-target (a result added or moved never replaces the buttons already drawn):
      // the ones no longer answered go first, new ones are put in their place, kept ones move only if the order changed
      const old = new Map(Array.from(list.children).map((li) => [li.querySelector?.('button')?.getAttribute('data-target'), li]));
      const want = new Set(rows.map((r) => r[0]));
      for (const [t, li] of old) if (!want.has(t)) { li.remove(); old.delete(t); byTarget.delete(t); }
      let at = list.firstChild;
      for (const [t, words] of rows) {
        let li = old.get(t);
        if (li) { const b = li.querySelector('button'); if (b.textContent !== words) b.textContent = words; }
        else li = h(doc, 'li', null, h(doc, 'button', { type: 'button', class: 'about-opt', 'aria-pressed': String(t === current), 'data-target': t }, words));
        if (li === at) at = at.nextSibling; else list.insertBefore(li, at);
      }
      while (at) { const nx = at.nextSibling; at.remove(); at = nx; }
      shown = rows.map((r) => r[0]);
      if (had != null && !pop.hidden && !list.contains(doc.activeElement)) {
        const again = Array.from(list.querySelectorAll('button')).find((x) => x.getAttribute('data-target') === had);
        (again || field || btn).focus({ preventScroll: true });
      }
    }
    if (hint) hint.textContent = !field.value.trim() ? 'type a name to find an app or site' : rows.length ? '' : search.loading?.() ? 'reading the sites list…' : `no app or site called "${field.value.trim()}"`;
  };
  // the press's own pointer is followed on the whole page (capture), so a release over the field or anywhere else ends it
  let pressId = null;
  const unwatch = () => { doc.removeEventListener('pointerup', onUp, true); doc.removeEventListener('pointercancel', onUp, true); pressId = null; };
  list.addEventListener('pointerdown', (e) => {
    const b = e.target?.closest?.('button[data-target]');
    if (!b || !list.contains(b)) return;
    pressed = b; if (pressTimer != null) { WIN.clearTimeout?.(pressTimer); pressTimer = null; }
    pressId = e.pointerId ?? null;
    doc.addEventListener('pointerup', onUp, true); doc.addEventListener('pointercancel', onUp, true);
  });
  // a click follows pointerup (on a phone, after the compatibility mouse events): the press ends then, or soon after
  const later = () => { if (!pressed) return; if (pressTimer != null) WIN.clearTimeout?.(pressTimer); pressTimer = WIN.setTimeout ? WIN.setTimeout(release, 700) : null; if (pressTimer == null) release(); };
  function onUp(e) { if (pressId != null && e?.pointerId != null && e.pointerId !== pressId) return; unwatch(); later(); }
  // one listener on the list (event delegation): the tapped option's data-target names the pick
  list.addEventListener('click', (e) => {
    const b = e.target?.closest?.('button[data-target]');
    if (!b || !list.contains(b)) { release(); return; }
    const r = byTarget.get(b.getAttribute('data-target'));
    if (!r) { release(); return; }
    const [t, words, name] = r;
    pending = false; release();
    close(false); onPick(t, words, name || words);
  });
  if (field) { field.addEventListener('input', fill); pop.appendChild(field); pop.appendChild(hint); }
  pop.appendChild(list);
  const items = () => [...(field ? [field] : []), ...Array.from(list.querySelectorAll('button'))];
  const outside = (e) => { if (!wrap.contains(e.target)) close(false); };
  function close(back = true) {
    if (pop.hidden) return;
    pop.hidden = true; btn.setAttribute('aria-expanded', 'false');
    doc.removeEventListener('pointerdown', outside, true);
    // a press that never became a pick ends with the list: the next open searches afresh
    unwatch(); pressed = null; pending = false; if (pressTimer != null) { WIN.clearTimeout?.(pressTimer); pressTimer = null; }
    if (OPEN_ABOUT.close === close) OPEN_ABOUT.close = null;
    if (back) btn.focus({ preventScroll: true });
  }
  const open = () => {
    OPEN_ABOUT.close?.(false);
    fill(); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); OPEN_ABOUT.close = close;
    // the sites catalogue may still be unread on this visit: read it now and search again with the same words
    search?.load?.(() => { if (!pop.hidden) fill(); });
    doc.addEventListener('pointerdown', outside, true);
    (items().find((x) => x.getAttribute?.('aria-pressed') === 'true') || items()[0])?.focus({ preventScroll: true });
  };
  btn.addEventListener('click', () => (pop.hidden ? open() : close()));
  btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && pop.hidden) { e.preventDefault(); open(); } });
  pop.addEventListener('keydown', (e) => {
    const all = items(); const i = all.indexOf(doc.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); all[Math.min(all.length - 1, i + 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[Math.max(0, i - 1)]?.focus(); }
    else if (e.key === 'Enter' && e.target === field) { e.preventDefault(); list.querySelector('button')?.click(); }
  });
  wrap.addEventListener('focusout', (e) => { if (!pop.hidden && e.relatedTarget && !wrap.contains(e.relatedTarget)) close(false); });
  return wrap;
}
/** Apps and sites by name, as the header search knows them: [target, name], apps first. */
export function aboutSearch(q, max = 8) {
  const query = String(q || '').trim().toLowerCase();
  if (!query) return [];
  // [target, words shown in the list, the name itself]: the name may hold " · " too ("OG · Swarm map")
  const out = matchApps(appsNow(), query, 6).map((m) => [appSubject(m.addr), m.name, m.name]);
  // one entry per target: an app and its own site are two targets, so both are offered
  const have = new Set(out.map((x) => x[0]));
  for (const s of sitesList()?.sites || []) {
    if (out.length >= max) break;
    const nm = String(s.name || s.host || ''); const host = lc(s.host); const t = siteSubject(host);
    if (!host || s.hide || have.has(t)) continue;
    if (nm.toLowerCase().includes(query) || host.includes(query)) { out.push([t, nm === host ? host : `${nm} · ${host}`, nm || host]); have.add(t); }
  }
  return out.slice(0, max);
}
/** The sites catalogue (data/sites.json) is read when the chooser opens, on any page; `done` runs when it arrives. */
aboutSearch.load = (done) => {
  const f = typeof WIN.fetch === 'function' ? WIN.fetch.bind(WIN) : globalThis.fetch;
  const p = sitesState() === 'error' ? retrySites(f) : loadSites(f);
  if (p && typeof p.then === 'function') p.then(() => done(), () => {});
};
aboutSearch.loading = () => sitesState() === 'loading';

// ---------- the note box at the top of the feed ----------
// One element for the visit: closed it is one line, "write a note"; open, the text area, "about… ▾", where the note
// goes, the byte counter and "post", then the cost line. With nothing picked the note is a post: its target is the
// poster's own address, read when the wallet answers. The wallet is asked only when "post" is pressed.
const COMPOSE = { open: false, pick: null, el: null, key: 'compose:top', busy: false, status: null };
export const _compose = COMPOSE; // tests
export function composeBox(doc) {
  if (COMPOSE.el && COMPOSE.el.ownerDocument === doc) return COMPOSE.el;
  COMPOSE.el = h(doc, 'div', { class: 'compose', 'data-compose': '' });
  paintCompose(doc, false);
  return COMPOSE.el;
}
/** The feed's filter leaves notes out ("onchain", "sites & swarm", "with pictures"): it switches to "notes", where the new row shows. */
function showNotesFilter() {
  const hash = String(WIN.location?.hash || '');
  const m = /[?&]filter=([a-z]+)/.exec(hash);
  if (!m || m[1] === 'notes' || m[1] === 'all') return;
  const chip = WIN.document?.querySelector?.('[data-filter="notes"]');
  if (chip) chip.click(); else WIN.location.hash = '#/?filter=notes';
}
function paintCost() { const p = COMPOSE.el?.querySelector?.('.note-cost'); const t = costText || 'posting costs gas · public forever'; if (p && p.textContent !== t) p.textContent = t; }
function paintCompose(doc, focus) {
  const el = COMPOSE.el; const k = COMPOSE.key;
  if (!COMPOSE.open) {
    const b = h(doc, 'button', { type: 'button', class: 'compose-open', 'aria-expanded': 'false', 'data-focus': 'compose:open' }, 'write a note');
    b.addEventListener('click', () => { COMPOSE.open = true; paintCompose(doc, true); });
    el.replaceChildren(b);
    if (focus) b.focus({ preventScroll: true });
    return;
  }
  const ta = h(doc, 'textarea', { id: 'compose-text', class: 'note-input', rows: '3', placeholder: 'write a note', spellcheck: 'true', 'data-focus': 'compose:text' });
  ta.value = DRAFTS.get(k) || '';
  const count = h(doc, 'span', { class: 'note-count', 'aria-live': 'polite' });
  const post = h(doc, 'button', { type: 'submit', class: 'btn primary note-post' }, COMPOSE.busy ? 'waiting for wallet' : 'post');
  const where = h(doc, 'span', { class: 'compose-where' });
  const say = h(doc, 'p', { class: 'note-status compose-status', role: 'status' });
  const paintSay = () => {
    const f = COMPOSE.status;
    say.className = `note-status compose-status${f?.error ? ' err' : ''}`;
    say.replaceChildren(...(f ? [doc.createTextNode(f.text)] : []));
    const a = f ? txLink(doc, f.hash) : null;
    if (a) { say.appendChild(doc.createTextNode(' · ')); say.appendChild(a); }
  };
  const paint = () => {
    const n = bytesOf(ta.value);
    count.textContent = `${n.toLocaleString('en-US')} / 4,000 bytes`; count.classList.toggle('over', n > MAX_BYTES);
    post.disabled = COMPOSE.busy || n > MAX_BYTES || !ta.value.trim();
    post.textContent = COMPOSE.busy === 'wallet' ? 'waiting for wallet' : 'post';
    // while the wallet holds the request, where it goes cannot change: the line shows what the wallet was asked
    const hold = COMPOSE.busy === 'wallet';
    const ab = about.querySelector('.about-btn'); if (ab) ab.disabled = hold;
    const x = where.querySelector('.about-clear'); if (x) x.disabled = hold;
    paintSay();
  };
  const paintWhere = () => {
    const p = COMPOSE.pick;
    where.replaceChildren(h(doc, 'span', { class: 'compose-where-t' }, p ? `posting on ${p.name}` : 'posting to your profile'));
    // the button shows the pick too ("about: {name} ▾"; a long name ends in "…" inside it, style.css), "about… ▾" when cleared
    const lab = about?.querySelector?.('.about-lab'); const want = p ? `about: ${p.name}` : 'about…';
    if (lab && lab.textContent !== want) lab.textContent = want;
    if (p) {
      const x = h(doc, 'button', { type: 'button', class: 'about-clear', 'aria-label': `clear: post to your profile instead of ${p.name}`, 'data-focus': 'compose:clear' }, '×');
      x.disabled = COMPOSE.busy === 'wallet';
      x.addEventListener('click', () => { if (COMPOSE.busy === 'wallet') return; COMPOSE.pick = null; paintWhere(); about.querySelector('.about-btn')?.focus({ preventScroll: true }); });
      where.appendChild(x);
    }
  };
  const about = aboutControl(doc, {
    label: COMPOSE.pick ? `about: ${COMPOSE.pick.name}` : 'about…', search: aboutSearch, focusKey: 'compose:about', cls: 'about-top', current: null,
    onPick: (t, words, name) => { COMPOSE.pick = { target: t, name: name || words }; paintWhere(); ta.focus({ preventScroll: true }); },
  });
  ta.addEventListener('input', () => { DRAFTS.set(k, ta.value); if (COMPOSE.status?.error) COMPOSE.status = null; paint(); });
  // Escape anywhere in the empty box closes it (the chooser's own list takes the first Escape and closes itself)
  const escape = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || ta.value.trim() || COMPOSE.busy) return;
    e.preventDefault(); OPEN_ABOUT.close?.(false); COMPOSE.open = false; COMPOSE.status = null; paintCompose(doc, true);
  };
  if (!costText) readCost();
  const form = h(doc, 'form', { class: 'note-box compose-box', 'data-box': k, 'aria-label': 'write a note' },
    h(doc, 'label', { for: 'compose-text', class: 'sr-only' }, 'write a note'),
    ta,
    h(doc, 'div', { class: 'compose-row' },
      h(doc, 'div', { class: 'compose-to' }, about, where),
      h(doc, 'div', { class: 'compose-go' }, count, post)),
    h(doc, 'p', { class: 'note-cost' }, costText || 'posting costs gas · public forever'),
    say);
  form.addEventListener('keydown', escape);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ta.value;
    if (COMPOSE.busy || !text.trim() || bytesOf(text) > MAX_BYTES) return;
    if (!WIN.ethereum?.request) { COMPOSE.status = { text: 'not posted: this needs a browser wallet in this browser', error: true }; paint(); return; }
    const pick = COMPOSE.pick;
    OPEN_ABOUT.close?.(false);
    COMPOSE.busy = 'wallet'; COMPOSE.status = null; paint();
    let sent = null;
    const box = () => COMPOSE.el?.querySelector?.('textarea') || null;
    sendPost(WIN, { text, target: pick ? pick.target : null, self: !pick, kind: 0, onSent: (hash, asked = {}) => {
      // sent: the text leaves the box and the new row is at the top of the feed at once, "sent · view transaction"
      COMPOSE.busy = 'sent'; COMPOSE.status = { text: 'sent · waiting for the block', hash };
      if ((DRAFTS.get(k) || '') === text) { DRAFTS.delete(k); const t = box(); if (t && t.value === text) t.value = ''; }
      const from = lc(asked.from || store.account || '');
      sent = { id: `sent-${hash}`, sent: true, author: from, target: asked.target || (pick ? pick.target : `eip155:1:${from}`), parent: ZERO_ID, kind: 0, text,
        block: Number.MAX_SAFE_INTEGER, logIndex: 0, tx: hash, time: Math.floor(Date.now() / 1000) };
      SENT.set(hash, sent); MINE.add(sent.id);
      setFlash(`act:${sent.id}`, `bar:row:note:${sent.id}`, { text: 'sent', hash });
      paint(); showNotesFilter(); changed();
    } }, () => {}).then((r) => {
      if (sent) SENT.delete(sent.tx);
      COMPOSE.busy = false; COMPOSE.status = { text: 'posted', hash: r.hash };
      if (r.note) setFlash(`act:${r.note.id}`, `bar:row:note:${r.note.id}`, { text: 'posted', hash: r.hash });
      paint(); changed();
    }, (err) => {
      COMPOSE.busy = false;
      if (sent) {
        // sent but not posted (a failed or missing receipt): the row goes and the text comes back to the box
        SENT.delete(sent.tx);
        if (!String(DRAFTS.get(k) || '').trim()) { DRAFTS.set(k, text); const t = box(); if (t && !t.value.trim()) t.value = text; }
        changed();
      }
      COMPOSE.status = { text: err?.code === 4001 ? 'not posted' : `not posted: ${err?.message || err}`, hash: err?.hash || null, error: true };
      paint();
    });
  });
  el.replaceChildren(form);
  paintWhere(); paint();
  if (focus) ta.focus({ preventScroll: true });
}

/** Fills the hooks and starts reading. Each change redraws the page (rows that did not change are kept). */
export function install(win = globalThis, { built = 'file' } = {}) {
  WIN = win;
  Object.assign(NOTES, {
    ready: true, row: noteRow, bar: rowBar, groups: noteGroups, panel: notesPanel, closePanel, count: threadCount, setCut, accepted, acceptNotes, acceptActs, pendingActs,
    sig: () => `${store.version}`, empty: emptyWords, appSubject, siteSubject, sidenotes: SIDENOTES,
    openPanel, panelCount, builtTo, compose: composeBox, settleAll: () => settleLater(true), isPost, events: () => store.notes.filter(countable).length, isSidenotes: (a) => lc(a) === SIDENOTES, people: notePeople, by: notesBy,
    // the times of everything a wallet did on sidenotes (notes, replies, posts, likes, hides): its profile's activity strip
    times: (a) => store.notes.filter((n) => n.author === lc(a) && countable(n)).map(noteTime).filter((t) => t != null),
    // the feed's note box, opened before the feed is drawn ("write" on an empty profile)
    openCompose: () => { COMPOSE.open = true; if (COMPOSE.el) paintCompose(COMPOSE.el.ownerDocument, false); },
  });
  listeners.add(() => paintCost());
  let t = null;
  listeners.add(() => { clearTimeout(t); t = setTimeout(() => { try { settleLater(); win.appcaster?.redraw?.(); } catch { /* next change */ } }, 30); });
  sayLists();
  readAccount(win);
  // opened threads, boxes and messages belong to their page: a new page starts with all of them closed
  const pageOf = () => String(win.location?.hash || '').split('?')[0].replace(/^#?\/?/, '');
  let page = pageOf();
  let addr = String(win.location?.hash || '');
  // called by home.mjs first thing on every hashchange, before the new page is drawn
  NOTES.leave = () => {
    const full = String(win.location?.hash || ''); const moved = full !== addr; addr = full;
    const now = pageOf();
    // the same page with another filter ("#/?filter=notes"): the list is drawn again on purpose, so every settled
    // answer applies to it (a note a list newly hides is left out); its open threads stay as they are
    if (now === page) { if (moved) { settleLater(true); refreshLists(); } return; }
    page = now;
    settleLater(true); // a note a list newly hides (or shows again) is left out (or drawn) on the next page
    refreshLists(); // lists read more than ten minutes ago are read again in the background
    OPEN.clear(); VIEW.clear(); REPLYING.clear(); SHOWN.clear(); CHOICE.clear();
    // every message of the page left goes, a pending one too: PAGE_GEN keeps its late answer off the new page
    PAGE_GEN++; FLASH.clear();
  };
  readJson('owners.json').then((d) => { setOwners(d); changed(); });
  walk.installed = true;
  // the notes known at build time come in the feed's own first file (data/home.json "notes"), so they are drawn with
  // its first rows, never after them; a visit that starts on another page reads them from data/notes.json. The
  // contract's index is then walked only down to the newest of them, so a visit reads only newer notes.
  let booted = null;
  NOTES.boot = new Promise((r) => { booted = r; });
  // home.json's copy is taken whenever it arrives, even after a visit that started on an app page asked for
  // data/notes.json: both are the same build, and addNotes keeps each note once, so the first feed has them in place
  let fileAsked = false;
  NOTES.built = (d) => {
    if (d && Array.isArray(d.logs)) { if (loadBuilt(d)) changed(); booted(); return; }
    if (fileAsked) return; fileAsked = true;
    readBuiltFile().finally(() => booted());
  };
  // data/notes.json, read once (and again by retry): an answer that is not the build's notes marks the file failed
  const readBuiltFile = () => readJson('notes.json').then((x) => {
    if (x && Array.isArray(x.logs)) { store.builtFailed = false; loadBuilt(x); } else store.builtFailed = true;
    changed();
  });
  // a wallet's notes are known once the contract's index has been walked down to the build's notes (or to its start,
  // when the build's file did not load): a note newer than the build is then read too. An empty profile waits for
  // this before it says "nothing yet" (views-profile.mjs); a profile with anything on it does not wait
  NOTES.resolved = () => store.state === 'live';
  // that walk failed (it is tried again on its own; "try again" asks now)
  NOTES.failed = () => !NOTES.resolved() && (walk.failed || store.state === 'error');
  NOTES.retry = () => {
    if (store.state === 'error') store.state = 'reading';
    walk.failed = false; store.builtFailed = false; changed();
    if (store.builtTo == null) readBuiltFile();
    readNotes();
  };
  if (built === 'file') NOTES.built(null);
  NOTES.first = NOTES.boot.then(() => readNotes());
  setInterval(() => readNotes(), POLL_MS);
  setInterval(() => refreshLists(), 60000);
}
export const _store = store; // tests
export { SECOND_RPC };
