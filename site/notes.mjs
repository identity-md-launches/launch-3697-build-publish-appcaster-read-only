// appcaster: sidenotes. Public notes stored as events on one contract (Sidenotes, launch 3737,
// https://sidenotes.imd.site). The reading, decoding and the post encoding follow sidenotes.js 1.1;
// appcaster draws its own rows and threads. Loaded by home.mjs start() with import(): it fills the
// NOTES hooks feed.mjs exports, so the feed, app pages and site pages draw notes without importing this file.
//
// The only wallet moment: "post note", "reply", "like" and "hide" ask window.ethereum for one
// transaction to the Sidenotes contract calling post(text, target, parent, kind), with no ether.
// No connect button: eth_accounts is read silently, only to show "hide" on the visitor's own notes.

import { h, link, appName, leadOf, timeText, num } from './home.mjs';
import { NOTES, walletName, appNameMark, mintLabel, groupFeed, partsText, cutTitle } from './feed.mjs';
import { rpcCall, DEFAULT_RPC, SECOND_RPC } from './chain.mjs';

export const SIDENOTES = '0x6225e2eacdf209fa4c28c14e645135176b805898';
export const DEPLOY_BLOCK = 26631398;
export const TOPIC = '0x94d608d7839641065dab138f6f1de153b120f8e2ab086f1b58f7a91c50e0197c';
const SEL_POST = '0xa117a895'; // post(string,string,bytes32,uint8)
const ETH_USD = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419'; // chainlink ETH / USD, 8 decimals
const EXPLORER = 'https://etherscan.io';
export const ZERO_ID = `0x${'0'.repeat(64)}`;
export const MAX_BYTES = 4000;
const WINDOW = 10000; // the largest eth_getLogs range a public node answers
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
      kind: parseInt(wordAt(d, 1), 16), target: strAt(d, parseInt(wordAt(d, 6), 16)).trim().toLowerCase(), text: strAt(d, parseInt(wordAt(d, 7), 16)),
      block: parseInt(log.blockNumber, 16), logIndex: parseInt(log.logIndex, 16), tx: lc(log.transactionHash),
    };
  } catch { return null; }
}

// ---------- the store ----------
const store = { notes: [], byId: new Map(), readTo: DEPLOY_BLOCK - 1, version: 0, state: 'reading', times: new Map(), account: null };
const listeners = new Set();
function changed() { store.version++; for (const f of listeners) { try { f(); } catch { /* next change redraws */ } } }
const call = (m, p) => rpcCall(DEFAULT_RPC, m, p);
export function addNotes(list) {
  let n = 0;
  for (const x of list) if (x && !store.byId.has(x.id)) { store.byId.set(x.id, x); store.notes.push(x); n++; }
  if (n) store.notes.sort((a, b) => b.block - a.block || b.logIndex - a.logIndex);
  return n;
}
/** Every Note log from the deploy block to the head, 10,000 blocks a call; each range is drawn as it answers. */
async function readNotes() {
  try {
    const head = parseInt(await call('eth_blockNumber', []), 16);
    for (let a = store.readTo + 1; a <= head; a += WINDOW) {
      const b = Math.min(head, a + WINDOW - 1);
      const logs = await call('eth_getLogs', [{ address: SIDENOTES, fromBlock: `0x${a.toString(16)}`, toBlock: `0x${b.toString(16)}`, topics: [TOPIC] }]);
      store.readTo = b;
      if (addNotes((logs || []).map(decodeNote))) { await readTimes(); changed(); }
    }
    if (store.state !== 'live') { store.state = 'live'; readCost(); changed(); }
  } catch { if (store.state === 'reading') { store.state = 'error'; changed(); } }
}
async function readTimes() {
  const need = [...new Set(store.notes.filter((n) => !store.times.has(n.block)).map((n) => n.block))].slice(0, 40);
  await Promise.all(need.map((b) => call('eth_getBlockByNumber', [`0x${b.toString(16)}`, false]).then((blk) => { if (blk) store.times.set(b, parseInt(blk.timestamp, 16)); }, () => {})));
}
export const noteTime = (n) => store.times.get(n.block) ?? n.time ?? null;

// ---------- what shows ----------
/** Extra ids to leave out (a hide list later); empty in this pass. */
export const HIDE_LIST = new Set();
function hiddenByAuthor(n) {
  return store.notes.some((x) => x.kind === 2 && x.parent === n.id && x.author === n.author);
}
/** The one place that decides whether a note shows: a note (kind 0), not hidden by its own author, not on the hide list. */
export function noteShows(n) { return Boolean(n) && n.kind === 0 && !hiddenByAuthor(n) && !HIDE_LIST.has(n.id); }
/** Likes, once per author. */
export function likesOf(id) { return new Set(store.notes.filter((x) => x.kind === 1 && x.parent === id).map((x) => x.author)); }

// ---------- subjects ----------
export const appSubject = (a) => `eip155:1:${lc(a)}`;
export const tokenSubject = (c, id) => `eip155:1:${lc(c)}/${id}`;
export const siteSubject = (host) => `https://${lc(host)}`;
export const jobSubject = (id) => `imd:job:${lc(id)}`;
const RE_TOKEN = /^eip155:1:(0x[0-9a-f]{40})\/(\d+)$/;
const RE_ADDR = /^eip155:1:(0x[0-9a-f]{40})$/;
const RE_SITE = /^https:\/\/([a-z0-9.-]+\.[a-z]{2,})\/?$/;
const RE_JOB = /^imd:job:([0-9a-z-]+)$/;
const RE_TX = /(?:^|[:/])(?:tx[:/])?(0x[0-9a-f]{64})$/;
const S = () => globalThis.appcaster?.state || {};
const appsNow = () => S().apps || {};
function swarmRowOf(job) { return (S().swarmRows || []).find((r) => lc(r.job) === job) || null; }
function siteOf(host) { return (S().swarmRows || []).find((r) => lc(r.host) === host) || null; }
function txEvents(tx) { return [...(S().newerEvents || []), ...(S().events || [])].filter((e) => lc(e?.tx) === tx); }
function txGroup(tx) { const evs = txEvents(tx); return evs.length ? groupFeed(evs, appsNow())[0] || null : null; }
function appOfAddr(a) { const apps = appsNow(); const l = apps[a] ? leadOf(apps, a) : null; return l && apps[l] ? l : null; }
/** The thing a target sits under: a token under its app, a site under its app, a job under its site or app, a transaction under its token or app. */
export function parentOf(t) {
  let m;
  if ((m = RE_TOKEN.exec(t))) { const a = appOfAddr(m[1]); return a ? appSubject(a) : null; }
  if ((m = RE_ADDR.exec(t))) { const a = appOfAddr(m[1]); return a && a !== m[1] ? appSubject(a) : null; }
  if ((m = RE_SITE.exec(t))) { const r = siteOf(m[1]); return r?.app && appsNow()[lc(r.app)] ? appSubject(leadOf(appsNow(), lc(r.app))) : null; }
  if ((m = RE_JOB.exec(t))) {
    const r = swarmRowOf(m[1]); if (!r) return null;
    if (r.host) return siteSubject(r.host);
    const a = appOfAddr(lc(r.app || r.orderer)); return a ? appSubject(a) : null;
  }
  if ((m = RE_TX.exec(t))) {
    const g = txGroup(m[1]); if (!g) return null;
    const mint = (g.mints || [])[0];
    const id = mint ? (mint.tokenId ?? mint.args?.tokenId ?? mint.args?.id) : null;
    if (mint && id != null) return tokenSubject(lc(mint.contract || mint.app), String(id));
    const a = appOfAddr(lc(g.app)); return a ? appSubject(a) : null;
  }
  return null;
}
/** A note on `t` belongs to the thread of `subject` when it is about the subject or anything under it. */
export function inScope(t, subject) {
  for (let x = t, i = 0; x && i < 5; x = parentOf(x), i++) if (x === subject) return true;
  return false;
}
/** What a target is, in words, for a label ("door 14", "a swarm job: painting door 13", "the site: x.imd.site"). */
export function thingWords(t, withApp = true) {
  const apps = appsNow(); let m;
  if ((m = RE_TOKEN.exec(t))) {
    const a = appOfAddr(m[1]) || m[1];
    const full = mintLabel(apps, { app: a, contract: m[1] }, m[2]);
    const nm = appName(apps, a);
    const short = full.startsWith(`${nm} `) ? full.slice(nm.length + 1) : full;
    return withApp ? `${short} of ${nm}` : full;
  }
  if ((m = RE_ADDR.exec(t))) return apps[m[1]] ? appName(apps, m[1]) : `${m[1].slice(0, 6)}…${m[1].slice(-4)}`;
  if ((m = RE_SITE.exec(t))) return `the site: ${m[1]}`;
  if ((m = RE_JOB.exec(t))) { const r = swarmRowOf(m[1]); const ti = cutTitle(r?.title || (r?.jt || [])[0] || '', 60); return ti ? `a swarm job: ${ti}` : 'a swarm job'; }
  if ((m = RE_TX.exec(t))) { const g = txGroup(m[1]); const s = g ? partsText(g.parts || [], S().names || null) : ''; return s ? `a transaction: ${s}` : 'a transaction'; }
  return t;
}
const appOfTarget = (t) => { for (let x = t, i = 0; x && i < 5; x = parentOf(x), i++) { const m = RE_ADDR.exec(x); if (m && appOfAddr(m[1]) === m[1]) return m[1]; } return null; };

/** The visible notes of a thread, newest first; `only` keeps the subject's own. */
export function threadNotes(subject, only = false) {
  return store.notes.filter((n) => noteShows(n) && (only ? n.target === subject : inScope(n.target, subject)));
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
let costText = null; let costAsked = false;
/** "recent notes cost 5 to 19 cents · public forever" from the newest receipts; under 3 receipts, "posting costs gas · public forever". */
export function costWords(cents) {
  if (!Array.isArray(cents) || cents.length < 3) return 'posting costs gas · public forever';
  const f = (c) => (c < 1 ? 'under a cent' : c < 99.5 ? `${Math.round(c)}` : `$${(c / 100).toFixed(2)}`);
  const lo = Math.min(...cents); const hi = Math.max(...cents);
  const unit = hi < 99.5 ? (Math.round(hi) === 1 ? ' cent' : ' cents') : '';
  if (hi < 1) return 'recent notes cost under a cent · public forever';
  const a = lo < 1 ? 'under a cent' : f(lo); const b = f(hi);
  return `recent notes cost ${a === b ? '' : `${a} to `}${b}${unit} · public forever`.replace('under a cent to', 'under 1 to');
}
async function readCost() {
  // asked once the notes are read, so the newest receipts are known
  if (costAsked || store.state !== 'live') return; costAsked = true;
  try {
    const txs = [...new Set(store.notes.map((n) => n.tx))].slice(0, 8);
    const rs = (await Promise.all(txs.map((t) => call('eth_getTransactionReceipt', [t]).catch(() => null)))).filter(Boolean);
    const d = String(await call('eth_call', [{ to: ETH_USD, data: '0xfeaf968c' }, 'latest'])).replace(/^0x/, '');
    const answer = BigInt(`0x${d.substr(64, 64)}`); const updated = parseInt(d.substr(192, 64), 16);
    if (rs.length < 3 || answer <= 0n || d.substr(64, 1) >= '8' || Date.now() / 1000 - updated > 86400) { costText = costWords([]); changed(); return; }
    const cents = rs.map((r) => Number(BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice || '0x0') * answer * 100n / 10n ** 22n) / 10000);
    costText = costWords(cents); changed();
  } catch { costText = costWords([]); changed(); }
}

// ---------- posting ----------
/** Asks window.ethereum for one transaction: post(text, target, parent, kind) to Sidenotes, no ether. */
export async function sendPost(win, { text = '', target, parent = ZERO_ID, kind = 0, author = null }, say) {
  const eth = win.ethereum;
  if (!eth?.request) throw new Error('posting needs a browser wallet in this browser; reading works without one');
  if (bytesOf(text) > MAX_BYTES) throw new Error(`a note holds up to ${MAX_BYTES.toLocaleString('en-US')} bytes`);
  const accs = await eth.request({ method: 'eth_requestAccounts' });
  const from = lc(accs?.[0]);
  if (!from) throw new Error('the wallet gave no account');
  store.account = from;
  if (author && author !== from) throw new Error('only the author of a note can hide it');
  const chain = await eth.request({ method: 'eth_chainId' });
  if (parseInt(chain, 16) !== 1) await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1' }] });
  say('confirm in your wallet');
  const hash = lc(await eth.request({ method: 'eth_sendTransaction', params: [{ from, to: SIDENOTES, value: '0x0', data: encodePost(text, target, parent, kind) }] }));
  say('waiting for the transaction to confirm…');
  for (let i = 0; i < 120; i++) {
    const r = await call('eth_getTransactionReceipt', [hash]).catch(() => null);
    if (r) {
      if (r.status !== '0x1') { const e = new Error('the transaction failed; nothing was posted'); e.hash = hash; throw e; }
      const logs = (r.logs || []).filter((l) => lc(l.address) === SIDENOTES && l.topics?.[0] === TOPIC).map(decodeNote).filter(Boolean);
      for (const n of logs) store.times.set(n.block, Math.floor(Date.now() / 1000));
      addNotes(logs); changed();
      return { hash, note: logs[0] || null };
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
  const e = new Error('no receipt yet; check the transaction'); e.hash = hash; throw e;
}
const txLink = (doc, hash, words = 'view transaction') => (/^0x[0-9a-f]{64}$/.test(hash || '') ? link(doc, `${EXPLORER}/tx/${hash}`, words, 'q', true) : null);

// ---------- drawing ----------
const OPEN = new Map(); // row key -> subject whose thread is open in place
const DRAFTS = new Map(); // box key -> draft text, so a redraw keeps what was typed
const FLASH = new Map(); // box key -> { text, hash, error }
const REPLYING = new Map(); // thread key -> note id with an open reply box
let WIN = globalThis;

function status(doc, key) {
  const f = FLASH.get(key);
  const p = h(doc, 'p', { class: `note-status${f?.error ? ' err' : ''}`, role: 'status' });
  if (f) { p.appendChild(doc.createTextNode(f.text)); const a = txLink(doc, f.hash); if (a) { p.appendChild(doc.createTextNode(' · ')); p.appendChild(a); } }
  return p;
}
function act(doc, key, btn, fn) {
  btn.disabled = true; FLASH.set(key, { text: 'asking your wallet…' });
  const st = btn.closest?.('.note-box, .note, .item')?.querySelector?.('.note-status');
  const say = (t) => { FLASH.set(key, { text: t }); if (st) st.textContent = t; };
  say('asking your wallet…');
  fn(say).then((r) => { FLASH.set(key, { text: 'posted', hash: r.hash }); changed(); },
    (e) => { FLASH.set(key, { text: e?.code === 4001 ? 'you declined in your wallet; nothing was sent' : `not posted: ${e?.message || e}`, hash: e?.hash || null, error: true }); btn.disabled = false; changed(); });
}

/** The post box: a labelled text area counted in bytes as typed, "post note", and the cost line. */
export function postBox(doc, target, { parent = null, label = null, key = null } = {}) {
  const k = key || `box:${target}:${parent?.id || ''}`;
  const id = `nb-${Math.abs([...k].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)).toString(36)}`;
  const ta = h(doc, 'textarea', { id, class: 'note-input', rows: '3', placeholder: parent ? 'write a reply' : 'write a note', spellcheck: 'true' });
  ta.value = DRAFTS.get(k) || '';
  const count = h(doc, 'span', { class: 'note-count', 'aria-live': 'polite' });
  const btn = h(doc, 'button', { type: 'submit', class: 'btn primary note-post' }, parent ? 'reply' : 'post note');
  const upd = () => { const n = bytesOf(ta.value); count.textContent = `${n.toLocaleString('en-US')} / 4,000 bytes`; count.classList?.toggle('over', n > MAX_BYTES); btn.disabled = n > MAX_BYTES || !ta.value.trim(); DRAFTS.set(k, ta.value); };
  ta.addEventListener?.('input', upd); upd();
  if (!costText) readCost();
  const form = h(doc, 'form', { class: 'note-box', 'data-box': k },
    h(doc, 'label', { for: id, class: 'note-label' }, label || (parent ? 'reply' : 'add a note')),
    ta,
    h(doc, 'div', { class: 'note-row' }, btn, count),
    h(doc, 'p', { class: 'note-cost' }, costText || 'posting costs gas · public forever'),
    status(doc, k));
  form.addEventListener?.('submit', (e) => {
    e.preventDefault();
    if (!ta.value.trim() || bytesOf(ta.value) > MAX_BYTES) return;
    const text = ta.value;
    act(doc, k, btn, (say) => sendPost(WIN, { text, target, parent: parent?.id || ZERO_ID, kind: 0 }, say).then((r) => { DRAFTS.delete(k); if (parent) REPLYING.clear(); return r; }));
  });
  return form;
}

/** One note in a thread: who, when, a label when it is about something under the subject, the text, reply · like · hide. */
function noteItem(doc, n, subject, kids, tkey, onLabel) {
  const names = S().names || null;
  const likes = likesOf(n.id);
  const liked = store.account && likes.has(store.account);
  const k = `act:${n.id}`;
  const reply = h(doc, 'button', { type: 'button', class: 'q-btn', 'aria-expanded': String(REPLYING.get(tkey) === n.id) }, 'reply');
  reply.addEventListener?.('click', () => { REPLYING.set(tkey, REPLYING.get(tkey) === n.id ? null : n.id); changed(); });
  const like = h(doc, 'button', { type: 'button', class: 'q-btn', 'aria-pressed': String(Boolean(liked)) }, likes.size ? `like · ${likes.size}` : 'like');
  like.addEventListener?.('click', () => act(doc, k, like, (say) => sendPost(WIN, { target: n.target, parent: n.id, kind: 1 }, say)));
  const own = store.account && store.account === n.author;
  const hide = own ? h(doc, 'button', { type: 'button', class: 'q-btn' }, 'hide') : null;
  hide?.addEventListener?.('click', () => act(doc, k, hide, (say) => sendPost(WIN, { target: n.target, parent: n.id, kind: 2, author: n.author }, say)));
  let label = null;
  if (n.target !== subject) {
    label = h(doc, 'button', { type: 'button', class: 'note-on' }, `on ${thingWords(n.target, false)}`);
    label.addEventListener?.('click', () => onLabel(n.target));
  }
  return h(doc, 'li', { class: 'note', 'data-note': n.id },
    h(doc, 'p', { class: 'note-meta' }, walletName(doc, n.author, names), ' · ', h(doc, 'span', { 'data-time': noteTime(n) }, timeText(noteTime(n))), label ? ' · ' : null, label),
    h(doc, 'p', { class: 'note-text' }, n.text),
    h(doc, 'p', { class: 'quiet note-acts' }, reply, like, hide),
    status(doc, k),
    REPLYING.get(tkey) === n.id ? postBox(doc, n.target, { parent: n, label: 'reply', key: `reply:${n.id}` }) : null,
    kids && kids.length ? h(doc, 'ol', { class: 'note-replies' }, ...kids) : null);
}
/** A thread: notes newest first, replies indented under their note (oldest first). */
export function threadList(doc, subject, only, tkey, onLabel) {
  const shown = threadNotes(subject, only);
  const ids = new Set(shown.map((n) => n.id));
  const kidsOf = new Map();
  for (const n of shown) if (ids.has(n.parent)) (kidsOf.get(n.parent) || kidsOf.set(n.parent, []).get(n.parent)).push(n);
  const item = (n) => noteItem(doc, n, subject, (kidsOf.get(n.id) || []).slice().reverse().map(item), tkey, onLabel);
  const top = shown.filter((n) => !ids.has(n.parent));
  if (!top.length) return h(doc, 'p', { class: 'empty note-empty' }, store.state === 'reading' ? 'reading notes…' : store.state === 'error' ? 'notes could not be read just now' : 'no notes yet');
  return h(doc, 'ol', { class: 'thread' }, ...top.map(item));
}
const VIEW = new Map(); // host key -> subject being shown after a label was pressed
/** A thread in place (under a feed row): the thread, then the post box at its end. */
export function threadInPlace(doc, subject, key) {
  const cur = VIEW.get(key) || subject;
  const back = cur !== subject ? h(doc, 'button', { type: 'button', class: 'q-btn note-back' }, `← back to ${thingWords(subject, true)}`) : null;
  back?.addEventListener?.('click', () => { VIEW.delete(key); changed(); });
  return h(doc, 'div', { class: 'thread-box' },
    cur !== subject ? h(doc, 'p', { class: 'note-meta' }, `notes on ${thingWords(cur, true)}`) : null, back,
    threadList(doc, cur, false, key, (t) => { VIEW.set(key, t); changed(); }),
    postBox(doc, cur, { label: `add a note on ${thingWords(cur, true)}`, key: `box:${key}:${cur}` }));
}

/** The thing a feed row is about: a minted token, a swarm row's job (a site row's site), else the app. */
export function rowSubject(it, apps) {
  if (it.kind === 'note') return it.subject;
  if (it.kind === 'swarmrow') {
    if (it.host && !it.app) return siteSubject(it.host);
    if (it.job) return jobSubject(it.job);
    if (it.host) return siteSubject(it.host);
    const a = it.app && apps?.[lc(it.app)] ? leadOf(apps, lc(it.app)) : null;
    return a ? appSubject(a) : null;
  }
  const m = (it.mints || []).find((e) => (e.tokenId ?? e.args?.tokenId ?? e.args?.id) != null);
  if (m) return tokenSubject(lc(m.contract || m.app), String(m.tokenId ?? m.args?.tokenId ?? m.args?.id));
  const a = it.app && apps?.[lc(it.app)] ? leadOf(apps, lc(it.app)) : lc(it.app);
  return /^0x[0-9a-f]{40}$/.test(a || '') ? appSubject(a) : null;
}
/** The right end of a row's bottom line: "3 notes" (opens the thread in place) or a quiet "add a note". */
function rowBar(doc, li, it, apps) {
  const subject = rowSubject(it, apps);
  if (!subject || !li) return li;
  const key = `row:${li.getAttribute?.('data-key') || subject}`;
  const n = threadCount(subject);
  const open = OPEN.has(key);
  const b = h(doc, 'button', { type: 'button', class: `notes-btn${n ? '' : ' quiet-add'}`, 'aria-expanded': String(open) }, n ? `${n} ${n === 1 ? 'note' : 'notes'}` : 'add a note');
  b.addEventListener?.('click', () => { if (OPEN.has(key)) OPEN.delete(key); else OPEN.set(key, subject); changed(); });
  let bottom = Array.from(li.children || []).reverse().find((c) => c.classList?.contains('quiet') && !c.classList.contains('more-mints-row'));
  if (!bottom) bottom = Array.from(li.querySelectorAll?.('.sub') || []).pop();
  if (bottom) { bottom.classList.add('has-notes'); bottom.appendChild(b); } else li.appendChild(h(doc, 'p', { class: 'quiet has-notes' }, b));
  if (open) li.appendChild(threadInPlace(doc, subject, key));
  return li;
}

/** Note rows for the feed: "{author} left a note on {thing} of {app}"; likes and hides are never rows. */
export function noteGroups(filterApp = null) {
  const out = [];
  for (const n of store.notes) {
    if (!noteShows(n)) continue;
    const app = appOfTarget(n.target);
    if (filterApp && app !== filterApp && lc(filterApp) !== SIDENOTES) continue;
    out.push({ kind: 'note', note: n, subject: n.target, app: app || SIDENOTES, time: noteTime(n), block: n.block, tx: n.tx, key: `note:${n.id}`, who: 'person' });
  }
  return out;
}
function noteRow(doc, it, apps, names, now) {
  const n = it.note;
  const parent = store.byId.get(n.parent);
  const app = appOfTarget(n.target);
  const thing = RE_ADDR.test(n.target) && app === RE_ADDR.exec(n.target)[1] ? null : thingWords(n.target, false);
  const s = h(doc, 'p', { class: 'sentence' }, walletName(doc, n.author, names));
  if (parent && parent.kind === 0) { s.appendChild(doc.createTextNode(' replied to ')); s.appendChild(walletName(doc, parent.author, names)); s.appendChild(doc.createTextNode(' on ')); }
  else s.appendChild(doc.createTextNode(' left a note on '));
  if (thing) s.appendChild(doc.createTextNode(app ? `${thing} of ` : thing));
  if (app) s.appendChild(appNameMark(doc, apps, app, appName(apps, app)));
  const key = `row:note:${n.id}`;
  const likes = likesOf(n.id); const count = threadCount(n.target);
  const reply = h(doc, 'button', { type: 'button', class: 'q-btn' }, 'reply');
  reply.addEventListener?.('click', () => { OPEN.set(key, n.target); REPLYING.set(key, n.id); changed(); });
  const like = h(doc, 'button', { type: 'button', class: 'q-btn' }, likes.size ? `like · ${likes.size}` : 'like');
  like.addEventListener?.('click', () => act(doc, `act:${n.id}`, like, (say) => sendPost(WIN, { target: n.target, parent: n.id, kind: 1 }, say)));
  const hide = store.account === n.author ? h(doc, 'button', { type: 'button', class: 'q-btn' }, 'hide') : null;
  hide?.addEventListener?.('click', () => act(doc, `act:${n.id}`, hide, (say) => sendPost(WIN, { target: n.target, parent: n.id, kind: 2, author: n.author }, say)));
  const open = OPEN.has(key);
  const th = h(doc, 'button', { type: 'button', class: 'q-btn notes-btn', 'aria-expanded': String(open) }, `thread · ${count} ${count === 1 ? 'note' : 'notes'}`);
  th.addEventListener?.('click', () => { if (OPEN.has(key)) OPEN.delete(key); else OPEN.set(key, n.target); changed(); });
  return h(doc, 'li', { class: 'item note-item who-person', 'data-key': it.key, 'data-tx': n.tx },
    h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, s,
      h(doc, 'p', { class: 'sub' }, h(doc, 'span', { 'data-time': num(it.time) }, timeText(it.time, now))))),
    h(doc, 'p', { class: 'note-text note-card' }, n.text),
    h(doc, 'p', { class: 'quiet note-acts' }, reply, like, hide, th),
    status(doc, `act:${n.id}`),
    open ? threadInPlace(doc, n.target, key) : null);
}

const PANEL = new Map(); // subject -> 'all' | 'own'
/** An app's or site's notes tab: the post box first, "everything · 12" / "just the app · 4", then the thread. */
export function notesPanel(doc, subject, ownWord = 'just the app') {
  const mode = PANEL.get(subject) || 'all';
  const all = threadCount(subject); const own = threadCount(subject, true);
  const chip = (k, words) => { const b = h(doc, 'button', { type: 'button', class: `chip${mode === k ? ' on' : ''}`, 'aria-pressed': String(mode === k) }, words); b.addEventListener?.('click', () => { PANEL.set(subject, k); changed(); }); return b; };
  const key = `panel:${subject}`;
  const cur = VIEW.get(key);
  const back = cur ? h(doc, 'button', { type: 'button', class: 'q-btn note-back' }, '← back to all notes') : null;
  back?.addEventListener?.('click', () => { VIEW.delete(key); changed(); });
  return h(doc, 'div', { class: 'notes-panel' },
    postBox(doc, cur || subject, { label: `add a note on ${thingWords(cur || subject, true)}`, key: `box:${key}:${cur || ''}` }),
    cur ? h(doc, 'p', { class: 'note-meta' }, `notes on ${thingWords(cur, true)} `, back) : h(doc, 'div', { class: 'chips', role: 'group', 'aria-label': 'which notes' }, chip('all', `everything · ${all}`), chip('own', `${ownWord} · ${own}`)),
    threadList(doc, cur || subject, cur ? false : mode === 'own', key, (t) => { VIEW.set(key, t); changed(); }));
}

/** Fills the hooks and starts reading. Each change redraws the page (rows that did not change are kept). */
export function install(win = globalThis) {
  WIN = win;
  Object.assign(NOTES, {
    ready: true, row: noteRow, bar: rowBar, groups: noteGroups, panel: notesPanel, count: threadCount,
    sig: () => `${store.version}`, appSubject, siteSubject, sidenotes: SIDENOTES,
    events: () => store.notes.length, isSidenotes: (a) => lc(a) === SIDENOTES,
  });
  let t = null;
  listeners.add(() => { clearTimeout(t); t = setTimeout(() => { try { win.appcaster?.redraw?.(); } catch { /* next change */ } }, 30); });
  readAccount(win);
  readNotes();
  setInterval(readNotes, POLL_MS);
}
export const _store = store; // tests
export { SECOND_RPC };
