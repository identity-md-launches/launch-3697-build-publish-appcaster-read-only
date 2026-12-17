// appcaster home: "apps to play with" strip + one feed across all imd apps.
// Read-only. No wallet, no balances, no prices, no transactions.
// All chain text is written with text nodes, never as HTML.

import { readLiveApps, withLiveApps, liveAppCount, liveFoundText, readLiveActivity, liveActivity, withActivity, abiStore } from './live-apps.mjs';
import { mintImageSrc, fillMint, failMint, textCard, placeholder, createMintLoader, clampText } from './mint-picture.mjs';
import { displayName, mainContract, looksLikeEnsName, avatar, launchTitle, isPlumbing, pictureCandidates } from './names.mjs';
export const avatarMark = (doc, addr) => avatar(doc, addr, 'mark avatar');
export { looksLikeEnsName };
import { withNotePeople, groupFeed, mergePeople, groupPlanned, registerPlan, isWallet, fillList, moreButton, groupKey, partsText, walletLink, legacyStart, adoptRows, groupsSig, placePictures, siteName, setIssueReader, issueFromName, issueMediaChanged, swarmRowText, mintLabel, NOTES } from './feed.mjs';
import { setupSearch } from './search.mjs';
// sidenotes are part of the first bundle: the build's notes arrive inside data/home.json and are drawn with its rows
import * as NOTES_MOD from './notes.mjs';
import { addLiveSites, untitledLiveJobs, setJobTitle, applyJobTitles, applyLinks, linkLiveSite, relinkLive } from './sites-store.mjs';
import ICONS from './icons.json' with { type: 'json' };
import { setContracts } from './contracts.mjs';
import RESULTS from './results.json' with { type: 'json' };
import MAKERS from './makers.json' with { type: 'json' };
import NAMES from './names.json' with { type: 'json' };
import { LIVE_SWARM, LIVE_RESULTS, addResults, addSenders, addSwarm, withSenders, foldMap, foldEvents, srcOf, CODE, SENDERS } from './actors.mjs';
export { srcOf, MAKERS };
/** ENS names found at build time (scripts/senders.mjs), shown at once and refreshed live. */
export const BUILD_NAMES = NAMES && typeof NAMES.names === 'object' ? NAMES.names : {};

// ---------- marks: app icons (each app site's own favicon, copied in at build time) ----------
// Vite emits each icon file as a hashed asset with a relative URL; outside Vite (node tests) there are none.
let ICON_FILES = {};
try { ICON_FILES = import.meta.glob('./icons/*', { eager: true, query: '?url', import: 'default' }); } catch { /* not under Vite */ }
const siteKey = (u) => String(u || '').trim().replace(/\/+$/, '');
/** The bundled favicon of an app's site, or null. */
export function iconSrc(apps, addr) {
  const a = apps?.[String(addr ?? '').toLowerCase()];
  let file = a && ICONS[siteKey(a.siteUrl)];
  // a helper contract of a launch shows the launch's own site icon
  if (!file && a && num(a.launchNumber) != null) {
    for (const b of Object.values(apps)) if (b && num(b.launchNumber) === num(a.launchNumber) && ICONS[siteKey(b.siteUrl)]) { file = ICONS[siteKey(b.siteUrl)]; break; }
  }
  const src = typeof file === 'string' ? ICON_FILES[`./icons/${file}`] : null;
  return typeof src === 'string' ? src : null;
}
/** A square app mark: the site's favicon, else a tile with the app's first letter. Decorative. */
export function appIcon(doc, apps, addr, cls = 'mark') {
  const src = iconSrc(apps, addr);
  if (src) return h(doc, 'img', { src, alt: '', class: `${cls} icon`, width: 20, height: 20, 'aria-hidden': 'true', decoding: 'async' });
  const name = appName(apps, String(addr ?? '').toLowerCase());
  // the letter is drawn by CSS (attr), so it never joins the name's text
  return h(doc, 'span', { class: `${cls} icon letter`, 'aria-hidden': 'true', 'data-l': (Array.from(name.replace(/^[^A-Za-z0-9]+/, ''))[0] || '?').toUpperCase() });
}
/** imd's own favicon (read from https://imd.fun at build time by scripts/favicons.mjs, never redrawn). */
export function imdIconSrc() {
  const file = ICONS['https://imd.fun'];
  const src = typeof file === 'string' ? ICON_FILES[`./icons/${file}`] : null;
  return typeof src === 'string' ? src : null;
}
/** The swarm's mark: imd's own favicon, 20px. null when the file is not bundled. */
export function swarmMark(doc, cls = 'mark') {
  const src = imdIconSrc();
  return src ? h(doc, 'img', { src, alt: '', class: `${cls} icon imd-mark`, width: 20, height: 20, 'aria-hidden': 'true', decoding: 'async' }) : null;
}
/** The Intake request id the swarm completed in this transaction, or null (scripts/swarm.mjs). */
export function swarmRequest(tx) {
  const t = String(tx ?? '').toLowerCase();
  const id = SWARM?.completed?.[t] ?? LIVE_SWARM.completed.get(t);
  return typeof id === 'string' ? id : null;
}
/** The transaction that ordered request `id` (the job, on the explorer), or null. */
export function jobUrl(id) { return id ? txUrl(SWARM?.requests?.[id] ?? LIVE_SWARM.requests.get(String(id).toLowerCase())) : null; }
export let SWARM_TO = 0;
// the swarm snapshot (site/swarm.json: Intake completions, tx <-> request id) is data, read beside
// home.json from data/known.json, not part of the page script
let SWARM = {};
export function setSwarm(d) { SWARM = d && typeof d === 'object' ? d : {}; SWARM_TO = Number(SWARM.toBlock) || 0; }
export const swarmSnap = () => SWARM;
/** data/known.json: {swarm, contracts, week}. */
export function setKnown(d) { if (d && typeof d === 'object') { setSwarm(d.swarm); setContracts(d.contracts); setWeek(d.week); } }

// ---------- "this week": one function over the snapshot's last week and the live events ----------
// data/known.json `week`: {a: [addresses], r: [[time, who, app, contract, mint]]}, who -1 when no wallet acted
let WEEK_SNAP = null;
export function setWeek(w) { WEEK_SNAP = w && Array.isArray(w.a) && Array.isArray(w.r) ? w : null; }
/** The wallet (or contract) an event belongs to: its person, else its app. */
export const personOfEvent = (ev) => String(isAddress(ev?.person) ? ev.person : ev?.app ?? '').toLowerCase();
const weekCache = new WeakMap();
/** Every counted event of the last week as {t, who, app, contract, mint}, or null before known.json is read. */
export function weekRows(state) {
  if (!WEEK_SNAP || !state || !Array.isArray(state.events)) return null;
  const now = num(state.now) ?? Math.floor(Date.now() / 1000);
  const hit = weekCache.get(state.events);
  if (hit && hit.snap === WEEK_SNAP && Math.abs(hit.now - now) < 60) return hit.rows;
  const { a, r } = WEEK_SNAP; const rows = [];
  for (const [t, w, p, c, m] of r) if (t >= now - WEEK) rows.push({ t, who: w < 0 ? null : a[w], app: leadOf(state.apps, a[p]), contract: a[c], mint: Boolean(m) });
  const got = receivedSet(state.events);
  for (const e of countable(state.apps, state.events)) {
    const t = num(e.time);
    if (t == null || t < now - WEEK || !((num(e.block) ?? -1) > (num(state.snapTo) ?? Infinity))) continue;
    const who = personOfEvent(e);
    rows.push({ t, who: isWallet(state.apps, who) && !CODE.has(who) && !got.has(e) ? who : null, app: e.app, contract: srcOf(e), mint: isMint(e) });
  }
  weekCache.set(state.events, { snap: WEEK_SNAP, now, rows });
  return rows;
}
const TOKEN_MOVE = /^(?:Transfer|TransferSingle|TransferBatch)$/;
const gotCache = new WeakMap();
/**
 * Events a wallet received rather than did: a token moved to it ("got issue #55", a copy delivered to it) in a
 * transaction someone else made (another wallet's event in it, or its known sender). They stay on its profile and
 * never count toward "top users" or "most active".
 */
export function receivedSet(events) {
  const list = Array.isArray(events) ? events : [];
  const hit = gotCache.get(list); if (hit) return hit;
  const byTx = new Map();
  for (const e of list) { const t = String(e?.tx ?? '').toLowerCase(); if (t) (byTx.get(t) || byTx.set(t, []).get(t)).push(e); }
  const out = new Set();
  for (const [tx, evs] of byTx) {
    const doers = new Set(evs.filter((e) => !TOKEN_MOVE.test(String(e?.event || ''))).map(personOfEvent).filter((a) => isAddress(a)));
    const sender = String(SENDERS.get(tx) ?? '').toLowerCase();
    if (isAddress(sender)) doers.add(sender);
    if (!doers.size) continue;
    for (const e of evs) if (TOKEN_MOVE.test(String(e?.event || '')) && !doers.has(personOfEvent(e))) out.add(e);
  }
  gotCache.set(list, out);
  return out;
}
/** contract -> its events this week. */
export function weekCounts(state) {
  const rows = weekRows(state); if (!rows) return null;
  const out = {};
  for (const r of rows) out[r.contract] = (out[r.contract] || 0) + 1;
  return out;
}
/** Wallets by events in the last `secs` (a week at most), most first; with `app`, only its events count. */
export function weekPeople(state, secs = WEEK, app = null) {
  const rows = weekRows(state); if (!rows) return null;
  const now = num(state.now) ?? Math.floor(Date.now() / 1000);
  const map = new Map();
  for (const r of rows) {
    if (!r.who || r.t < now - secs) continue;
    let p = map.get(r.who);
    if (!p) map.set(r.who, (p = { addr: r.who, count: 0, mints: 0, apps: new Map(), last: 0 }));
    p.apps.set(r.app, (p.apps.get(r.app) || 0) + 1);
    if (app && r.app !== app) continue;
    p.count++; if (r.mint) p.mints++; p.last = Math.max(p.last, r.t);
  }
  return [...map.values()].filter((p) => p.count).sort((x, y) => (y.count - x.count) || (y.last - x.last) || (x.addr < y.addr ? -1 : 1));
}
/**
 * The picture a swarm job made, delivered in transaction `tx` (scripts/results.mjs reads the
 * job's result and keeps its first image file): {src, name} or null. Never invented.
 */
export function resultPic(tx) {
  const t = String(tx ?? '').toLowerCase();
  const r = RESULTS?.[t] ?? LIVE_RESULTS.get(t);
  const src = r && typeof r.src === 'string' ? safeUrl(r.src, { relative: true }) : null;
  if (!src) return null;
  const dim = (v) => (Number.isSafeInteger(v) && v > 0 && v < 10000 ? v : null);
  return { src, name: typeof r.name === 'string' ? r.name : 'result', img: typeof r.img === 'string' ? r.img : null, w: dim(r.w), h: dim(r.h), job: typeof r.job === 'string' ? r.job : null };
}
/**
 * Whether a feed group shows a picture: 'yes' (a swarm result picture or a mint whose picture is
 * known), 'pending' (an NFT mint, with a token id, whose picture is still being read live) or 'no'
 * (nothing minted with a token id, or every mint resolved to text only). A fungible mint, with no
 * token id, never counts. A merged item counts its newest row's mints, as it shows them.
 */
export function pictureState(g, media) {
  if (!g || g.kind !== 'tx') return 'no';
  if (resultPic(g.tx)) return 'yes';
  let pending = false;
  for (const e of g.mints || []) {
    const id = mintId(e);
    if (id == null) continue;
    const m = media?.[`mint:${srcOf(e)}:${id}`];
    if (m && typeof m === 'object' && typeof m.src === 'string' && m.src) return 'yes';
    if (!(m && typeof m === 'object' && m.resolved)) pending = true;
  }
  return pending ? 'pending' : 'no';
}
export const hasPicture = (g, media) => pictureState(g, media) !== 'no';

const squashName = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** A description that does not start with the app's name: "changeme: a website…" -> "a website…". */
export function cleanDesc(desc, ...names) {
  if (typeof desc !== 'string' || !desc.trim()) return null;
  let d = desc.trim();
  const m = /^([^:.!?]{1,48}?)\s*(?::|—|–| - )\s+/.exec(d);
  if (m) {
    const p = squashName(m[1]);
    if (p && names.some((n) => { const q = squashName(n); return q && (p === q || p.includes(q) || q.includes(p)); })) d = d.slice(m[0].length);
  }
  return d ? d[0].toLowerCase() === d[0] || /^[A-Z]{2}/.test(d) ? d : d[0].toLowerCase() + d.slice(1) : null;
}


export { mintImageSrc, clampText };
export const ZERO = '0x0000000000000000000000000000000000000000';
// Approvals, plain transfers and metadata refresh notices (ERC-4906) never reach the feed.
export const HIDDEN = new Set(['Approval', 'ApprovalForAll', 'Transfer', 'BatchMetadataUpdate', 'MetadataUpdate']);
const WEEK = 7 * 24 * 60 * 60;
export const HOME_TITLE = 'appcaster · what people make and mint in imd apps';
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const TX = /^0x[0-9a-fA-F]{64}$/;

export function shortAddr(a) {
  const s = String(a ?? '').toLowerCase();
  return ADDR.test(s) ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
}

// names: optional map address -> ENS name that was already checked both ways
// (reverse and forward agree). Anything else is shown shortened.
export function walletLabel(addr, names) {
  const a = String(addr ?? '').toLowerCase();
  const n = names && typeof names === 'object' ? names[a] : null;
  return looksLikeEnsName(n) ? n : shortAddr(a);
}


// Only http(s) links (or relative paths for bundled images). Returns null otherwise.
export function safeUrl(u, { relative = false } = {}) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!s || /[\s<>"'`\\]/.test(s)) return null;
  if (/^https?:\/\/[^/]/i.test(s)) return s;
  if (relative && !/^[a-z][a-z0-9+.-]*:/i.test(s) && !s.startsWith('//')) return s;
  return null;
}

export function txUrl(tx) {
  return typeof tx === 'string' && TX.test(tx) ? `https://etherscan.io/tx/${tx.toLowerCase()}` : null;
}

export function isAddress(a) { return typeof a === 'string' && ADDR.test(a); }

// A mint is an ERC-721 Transfer or an ERC-1155 TransferSingle from the zero address.
export function isMint(ev) {
  return (ev?.event === 'Transfer' || ev?.event === 'TransferSingle') && String(ev?.args?.from ?? '').toLowerCase() === ZERO;
}

// An ERC-1155 mint belongs to its recipient (args.to), not to the operator that sent it.
// Snapshot rows and live rows both stored the operator; correct them in place (idempotent).
export function withMintPerson(ev) {
  if (ev && ev.event === 'TransferSingle' && isMint(ev) && isAddress(ev.args?.to)) {
    ev.person = ev.args.to.toLowerCase();
    if (ev.tokenId == null && ev.args.id != null) ev.tokenId = String(ev.args.id);
  }
  return ev;
}

export function appName(apps, addr) {
  const a = apps?.[addr];
  return (a && typeof a.name === 'string' && a.name.trim()) ? displayName(a.name) : shortAddr(addr);
}

function argValue(v, names) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x) => argValue(x, names)).join(', ');
  if (typeof v === 'object') return '';
  const s = String(v);
  return ADDR.test(s) ? walletLabel(s, names) : s;
}

// The actor of an event: the app's own name when the app itself is the actor
// (a self-attributed event), else the wallet (ENS name checked both ways, or shortened).
export function actorLabel(ev, apps, names) {
  const who = String(ev?.person || ev?.app || '').toLowerCase();
  return who && who === String(ev?.app || '').toLowerCase() ? appName(apps, who) : walletLabel(who, names);
}

// Fill "{field}" placeholders. Result is plain text; caller writes it as a text node.
export function fillTemplate(tpl, ev, apps, names) {
  const person = actorLabel(ev, apps, names);
  const app = appName(apps, ev.app);
  let missing = false;
  const out = String(tpl).replace(/\{([A-Za-z0-9_]+)\}/g, (_, k) => {
    if (k === 'person') return person;
    if (k === 'app') return app;
    if (k === 'id' || k === 'tokenId') { if (ev.tokenId != null) return String(ev.tokenId); }
    const args = ev.args || {};
    if (Object.prototype.hasOwnProperty.call(args, k)) return argValue(args[k], names);
    missing = true;
    return '';
  });
  return missing ? null : out;
}

export function num(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  return null;
}

// Visible events: drop approvals and non-mint transfers.
export function visibleEvents(events) {
  return (Array.isArray(events) ? events : []).filter((ev) =>
    ev && typeof ev === 'object' && isAddress(ev.app) && (!HIDDEN.has(ev.event) || isMint(ev)) && !isSkipped(ev) && withMintPerson(ev));
}
/** "{app} skipped issue N for {wallet}": nothing was made or delivered, so no row says it. */
const isSkipped = (ev) => ev.event === 'Skipped' && ev.args?.issueId != null && ev.args?.subscriber != null;

// Contracts grouped by launch: one group per launchNumber (an app without one is its own group).
// The group's lead contract is the one with a site, then a screenshot, then the earliest deployed.
export function launchGroups(apps) {
  const groups = new Map();
  for (const [k, a] of Object.entries(apps || {})) {
    if (!isAddress(k) || !a || typeof a !== 'object') continue;
    const addr = k.toLowerCase();
    const n = num(a.launchNumber);
    const key = n != null ? `launch:${n}` : `addr:${addr}`;
    if (!groups.has(key)) groups.set(key, { key, launchNumber: n, contracts: [] });
    groups.get(key).contracts.push(addr);
  }
  // The lead is the launch's main contract: one with a site or screenshot, else the one named
  // like its repository, never the launch kit's token, distributor or a hook (names.mjs).
  for (const g of groups.values()) {
    const lead = mainContract(apps, g.contracts);
    g.contracts = [lead, ...g.contracts.filter((c) => c !== lead).sort()];
    g.lead = lead;
  }
  return [...groups.values()];
}

/**
 * One app per launch: every contract of a launch, and launches with the same name (redeploys), are one
 * app led by the newest launch's main contract. [{lead, contracts, launchNumber, launches}]
 */
export function appGroups(apps) {
  const fm = foldMap(apps, () => launchGroups(apps), (g) => launchTitle(apps, g.lead, g.launchNumber));
  return [...fm.contracts.entries()].map(([lead, contracts]) => ({ lead, contracts, launches: fm.launches.get(lead) || [],
    launchNumber: (fm.launches.get(lead) || [])[0] ?? num(apps?.[lead]?.launchNumber) }));
}
const listedCache = new WeakMap();
/** The apps the site lists, counts and gives chips: every group but a lone token or pool hook with no site. */
export function listedGroups(apps) {
  if (!apps || typeof apps !== 'object') return [];
  let l = listedCache.get(apps);
  if (!l) listedCache.set(apps, (l = appGroups(apps).filter((g) => !isPlumbing(apps, g.contracts))));
  return l;
}
/** Whether app `addr` (a lead) is listed. */
export function isListed(apps, addr) {
  if (!apps?.[addr]) return true;
  return !isPlumbing(apps, [addr]) || listedGroups(apps).some((g) => g.lead === addr);
}
/** The app (lead contract) a contract belongs to. */
export function leadOf(apps, addr) {
  const a = String(addr ?? '').toLowerCase();
  return foldMap(apps, () => launchGroups(apps), (g) => launchTitle(apps, g.lead, g.launchNumber)).lead.get(a) || a;
}
/** Events of a folded app carry its lead in `app` and their own contract in `contract`. */
export function foldAppEvents(apps, events) {
  return foldEvents(events, foldMap(apps, () => launchGroups(apps), (g) => launchTitle(apps, g.lead, g.launchNumber)));
}
/** The maker found on the explorer (scripts/explorer.mjs) and its site, laid over the catalogue. */
export function overlayMakers(apps, makers = MAKERS) {
  const L = makers && typeof makers.launches === 'object' ? makers.launches : {};
  const out = { ...(apps || {}) };
  const hasSite = new Set();
  for (const a of Object.values(out)) if (a && safeUrl(a.siteUrl) && a.launchNumber != null) hasSite.add(num(a.launchNumber));
  for (const [k, a] of Object.entries(out)) {
    const m = a && L[String(a.launchNumber)];
    if (!m) continue;
    const b = { ...a };
    if (/^0x[0-9a-f]{40}$/.test(String(m.maker))) { b.madeBy = m.maker; b.makerJob = typeof m.job === 'string' ? m.job : null; }
    if (!hasSite.has(num(a.launchNumber)) && safeUrl(m.site)) b.siteUrl = m.site;
    out[k] = b;
  }
  return out;
}

/** A folded app (several launches of one name) carries the first site among its contracts on its lead. */
export function foldSites(apps) {
  const out = { ...(apps || {}) };
  for (const g of appGroups(apps)) {
    const lead = out[g.lead];
    if (!lead || safeUrl(lead.siteUrl)) continue;
    const s = g.contracts.map((c) => safeUrl(apps[c]?.siteUrl)).find(Boolean);
    if (s) out[g.lead] = { ...lead, siteUrl: s };
  }
  return out;
}

const pickApp = (apps, contracts, fn) => { for (const c of contracts) { const v = fn(apps[c] || {}); if (v != null && v !== '') return v; } return null; };

// One "new app" item per launch (not per contract) plus visible events, newest first.
export function buildFeed(apps, events) {
  const items = [];
  const byAddr = {};
  for (const [k, a] of Object.entries(apps || {})) if (isAddress(k) && a && typeof a === 'object') byAddr[k.toLowerCase()] = a;
  for (const g of launchGroups(byAddr)) {
    const a = byAddr[g.lead];
    const blocks = g.contracts.map((c) => num(byAddr[c].launchBlock)).filter((b) => b != null);
    const times = g.contracts.map((c) => num(byAddr[c].launchTime)).filter((t) => t != null);
    items.push({ kind: 'launch', app: g.lead, contracts: g.contracts,
      block: blocks.length ? Math.max(...blocks) : null, logIndex: -1,
      time: times.length ? Math.max(...times) : null,
      tx: (typeof a.launchTx === 'string' && TX.test(a.launchTx)) ? a.launchTx : pickApp(byAddr, g.contracts, (x) => (typeof x.launchTx === 'string' && TX.test(x.launchTx) ? x.launchTx : null)),
      launchNumber: g.launchNumber });
  }
  for (const ev of visibleEvents(events)) {
    items.push({ kind: 'event', ...ev, app: ev.app.toLowerCase(), block: num(ev.block),
      logIndex: num(ev.logIndex) ?? 0, time: num(ev.time) });
  }
  // Newest first by block (then log index); by time when a block is missing;
  // items with neither go last, in their original order.
  items.forEach((it, i) => { it.order = i; });
  items.sort((x, y) => {
    if (x.block != null && y.block != null) return (y.block - x.block) || (y.logIndex - x.logIndex) || (x.order - y.order);
    if (x.time != null && y.time != null) return (y.time - x.time) || (x.order - y.order);
    const kx = x.block != null || x.time != null; const ky = y.block != null || y.time != null;
    if (kx !== ky) return kx ? -1 : 1;
    return x.order - y.order;
  });
  return items;
}

// Apps to play with: one card per launch and site (contracts of one launch that share a site
// are one playable app). Ranked by visible events (approvals and plain transfers hidden) in the
// last 7 days across all of the card's contracts, then newest launch first.
export function rankApps(apps, events, now = Math.floor(Date.now() / 1000), activity = null) {
  const counts = activity ? { ...activity } : {};
  for (const ev of activity ? [] : countable(apps, events)) {
    const t = num(ev.time);
    const a = ev.app.toLowerCase();
    if (t != null && t >= now - WEEK && t <= now + 3600) counts[a] = (counts[a] || 0) + 1;
  }
  const byAddr = apps || {};
  const cards = [];
  for (const g of appGroups(byAddr)) {
    const contracts = g.contracts;
    const app = { ...byAddr[g.lead] };
    if (!(typeof app.description === 'string' && app.description.trim())) {
      app.description = pickApp(byAddr, contracts, (x) => (typeof x.description === 'string' && x.description.trim() ? x.description : null));
    }
    if (!app.previewUrl) app.previewUrl = pickApp(byAddr, contracts, (x) => x.previewUrl || null);
    if (!safeUrl(app.siteUrl)) app.siteUrl = pickApp(byAddr, contracts, (x) => safeUrl(x.siteUrl));
    const recent = contracts.reduce((n, c) => n + (counts[c] || 0), 0);
    cards.push({ addr: g.lead, app, recent, contracts, name: launchTitle(byAddr, g.lead, g.launchNumber) });
  }
  return cards.sort((x, y) => (y.recent - x.recent) ||
    ((num(y.app.launchNumber) ?? 0) - (num(x.app.launchNumber) ?? 0)) || (x.addr < y.addr ? -1 : x.addr > y.addr ? 1 : 0));
}

export function timeText(t, now = Math.floor(Date.now() / 1000)) {
  const s = num(t);
  if (s == null) return ''; // no time read: the row leaves the time out (and is placed by its block)
  const d = now - s;
  if (d < 0) return new Date(s * 1000).toISOString().slice(0, 10);
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 30 * 86400) return `${Math.floor(d / 86400)}d ago`;
  return new Date(s * 1000).toISOString().slice(0, 10);
}

// A cache key, not a security signature. Sort object keys so JSON formatting/order
// changes do not invalidate a preview; every catalogue/overlay value participates.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function catalogueKey(apps) {
  const s = canonical(apps);
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${(hash >>> 0).toString(16)}`;
}

// Old snapshots have no toTime. Use their latest recorded timestamp, never the
// wall clock, so an offline snapshot's weekly ordering remains reproducible.
export function snapshotTime(snap, apps = {}) {
  if (num(snap?.toTime) != null) return num(snap.toTime);
  let t = 0;
  for (const ev of snap?.events || []) if (num(snap.toBlock) == null || (num(ev?.block) != null && num(ev.block) <= num(snap.toBlock))) t = Math.max(t, num(ev?.time) ?? 0);
  for (const a of Object.values(apps)) if (num(snap?.toBlock) == null || num(a.launchBlock) == null || num(a.launchBlock) <= num(snap.toBlock)) t = Math.max(t, num(a.launchTime) ?? 0);
  return t;
}

export function appsAtCutoff(apps, toBlock, asOf) {
  return Object.fromEntries(Object.entries(apps || {}).filter(([addr, a]) => isAddress(addr) && a &&
    (num(toBlock) == null || num(a.launchBlock) == null || num(a.launchBlock) <= toBlock) &&
    (num(a.launchBlock) != null || !asOf || num(a.launchTime) == null || num(a.launchTime) <= asOf))
    .map(([addr, a]) => [addr.toLowerCase(), a]));
}

export function normalizeSnapshot(value) {
  if (Array.isArray(value)) return { fromBlock: null, toBlock: null, blockHash: null, events: value };
  if (!value || !Array.isArray(value.events)) return null;
  return { ...value, fromBlock: num(value.fromBlock), toBlock: num(value.toBlock), blockHash: value.blockHash || null };
}

// data/wallet/{xx}.json: one file per first two hex characters of the address after 0x
export const walletGroup = (addr) => `wallet/${String(addr).toLowerCase().slice(2, 4)}.json`;
const isWalletGroup = (rel) => /^wallet\/[0-9a-f]{2}\.json$/.test(rel);

export function sameCutoff(a, b) {
  return num(a?.fromBlock) === num(b?.fromBlock) && num(a?.toBlock) === num(b?.toBlock) &&
    String(a?.blockHash || '').toLowerCase() === String(b?.blockHash || '').toLowerCase();
}

// Exact rolling weekly counts without including old feed rows in the preview.
export function previewActivity(first, newer, now, apps = null) {
  const counts = {};
  for (const [a, times] of Object.entries(first.activity)) {
    for (const [t, n] of times) if (t >= now - WEEK && t <= now + 3600) counts[a] = (counts[a] || 0) + n;
  }
  for (const ev of visibleEvents(newer)) {
    if (apps && isTradeEvent(ev, apps)) continue; // a plain token trade never moves an app up the strip
    const t = num(ev.time); const a = ev.app.toLowerCase();
    if (t != null && t >= now - WEEK && t <= now + 3600) counts[a] = (counts[a] || 0) + 1;
  }
  return counts;
}

// ---------- DOM ----------

export function h(doc, tag, attrs, ...kids) {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else el.setAttribute(k, String(v));
  }
  for (const k of kids) {
    if (k == null || k === false) continue;
    el.appendChild(typeof k === 'string' ? doc.createTextNode(k) : k);
  }
  return el;
}

export function link(doc, href, text, cls, external) {
  return h(doc, 'a', { href, class: cls, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, text);
}

export function img(doc, src, alt, cls) {
  return fadeIn(h(doc, 'img', { src, alt, class: cls ? `${cls} fade` : 'fade', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }));
}
/** A picture fades in over 150 ms once it has loaded (style.css .fade / .fade.in); its box is sized before. */
export function fadeIn(im) {
  if (typeof im?.addEventListener !== 'function') return im;
  im.classList?.add('fade');
  const on = () => im.classList?.add('in');
  im.addEventListener('load', on, { once: true });
  im.addEventListener('error', on, { once: true });
  return im;
}
/** A data: picture as a blob: address a new tab may open (a tab never opens a data: address). */
export function dataBlobUrl(u, win = globalThis) {
  const m = /^data:([^;,]+)((?:;[^;,]*)*?)(;base64)?,(.*)$/is.exec(String(u || ''));
  if (!m || !/^image\//i.test(m[1]) || typeof win.Blob !== 'function' || !win.URL?.createObjectURL) return null;
  try {
    let bytes;
    if (m[3]) { const bin = win.atob(m[4]); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); }
    else bytes = new TextEncoder().encode(decodeURIComponent(m[4]));
    return win.URL.createObjectURL(new win.Blob([bytes], { type: m[1] }));
  } catch { return null; }
}

export function previewOf(addr, app, media) {
  const m = media?.[`preview:${addr}`];
  return safeUrl(m?.src, { relative: true }) || safeUrl(app?.previewUrl, { relative: true });
}
/** The stored [width, height] of the screenshot previewOf gives, or [] (a remote preview has no stored size). */
export function previewSize(addr, app, media) {
  const m = media?.[`preview:${addr}`];
  return safeUrl(m?.src, { relative: true }) && m.w > 0 && m.h > 0 ? [m.w, m.h] : [];
}

/** One card: screenshot, mark and name, one line, then "open ↗" left and the week's count (or "new") right. */
export function appCard(doc, { addr, app, recent, contracts, name: title, isNew }, media) {
  const name = title || appName({ [addr]: app }, addr);
  let src = previewOf(addr, app, media);
  for (const c of contracts || []) { if (src) break; src = previewOf(c, null, media); }
  const site = safeUrl(app.siteUrl);
  const line = cleanDesc(app.description, name, app.name, app.launchSlug);
  const open = site ? link(doc, site, 'open ↗', 'open', true) : null;
  open?.setAttribute('aria-label', `open ${name}`);
  return h(doc, 'li', { class: 'card' },
    src ? h(doc, 'a', { href: `#/app/${addr}`, class: 'shot', tabindex: '-1', 'aria-hidden': 'true' }, img(doc, src, '')) : null,
    h(doc, 'div', { class: 'card-body' },
      h(doc, 'a', { href: `#/app/${addr}`, class: 'name nm' }, appIcon(doc, { [addr]: app }, addr), h(doc, 'span', null, name)),
      h(doc, 'p', { class: 'line', title: line || null }, line || ''),
      h(doc, 'div', { class: 'card-foot' }, open || h(doc, 'span'),
        h(doc, 'span', { class: 'label' }, recent ? `${recent} this week` : isNew ? 'new' : ''))));
}

export function mintId(ev) {
  const id = ev?.tokenId ?? ev?.args?.tokenId ?? ev?.args?.id;
  return id != null && /^\d+$/.test(String(id)) ? String(id) : null;
}

// The loader start() sets up in the browser (live.mjs mintMedia, deduplicated, bounded).
let defaultLoader = null;
export function setMintLoader(l) { defaultLoader = l || null; }
/** The page's mint picture loader (tokenURI read live for a picture not in the snapshot), or null. */
export const mintLoaderNow = () => defaultLoader;

// A mint's picture: the whole image (bundled, https or bounded data:image) or a square
// plain-text card, also when the image fails. Only an NFT mint (with a token id) gets one.
// Uncached ones show their label card at once and are looked up when they enter view.
// ctx: {loader?, eager?, onMedia?(key, m)}
export function mintPicture(doc, ev, apps, media, ctx = {}) {
  const id = mintId(ev);
  if (id == null) return null;
  const app = srcOf(ev);
  const key = `mint:${app}:${id}`;
  const label = mintLabel(apps, ev, id, media);
  const m = media?.[key];
  const loader = ctx.loader === undefined ? defaultLoader : ctx.loader;
  // ctx.picturesOnly (a wish, whose text is already on its card): a real picture or nothing
  if (ctx.picturesOnly && m && typeof m === 'object' && !m.src && (m.resolved || !(loader && typeof loader.watch === 'function'))) return null;
  if (m && typeof m === 'object' && (m.src || !(loader && typeof loader.watch === 'function'))) {
    const fig = doc.createElement('figure');
    fillMint(fig, m, { app, label, eager: Boolean(ctx.eager) });
    // a cached picture may be stale (a word token shows its door card until the swarm paints the
    // door): its tokenURI is read again when it comes into view, and a changed image address
    // replaces it (recheckMint)
    if (m.src && loader && typeof loader.watch === 'function') loader.watch(fig, app, id, (got) => recheckMint(fig, app, key, m, got, label, ctx));
    return fig;
  }
  // Not cached, or cached as text only (an older mint whose picture was not in the snapshot):
  // the tokenURI is read live when it comes into view. The text card stays only without a picture.
  // while the picture is read, a plain placeholder (never the token's title and description)
  const fig = placeholder(doc, label, app);
  if (ctx.picturesOnly) fig.setAttribute('hidden', '');
  if (loader && typeof loader.watch === 'function') {
    loader.watch(fig, app, id, (got) => {
      if (got && got.failed === true) { if (!ctx.picturesOnly) failMint(fig, { label, app }); return; }
      if (ctx.picturesOnly) {
        if (got && typeof got === 'object' && got.src) { fig.removeAttribute('hidden'); fillMint(fig, got, { app, label }); }
        if (got && typeof got === 'object' && typeof ctx.onMedia === 'function') ctx.onMedia(key, got);
        return;
      }
      if (got && typeof got === 'object') {
        if (typeof ctx.onMedia === 'function') ctx.onMedia(key, got);
        fillMint(fig, got, { app, label });
      } else {
        fillMint(fig, m && typeof m === 'object' ? m : null, { app, label });
      }
    });
  }
  return fig;
}

/** An image address as one key: ipfs://cid/path and any gateway's /ipfs/cid/path are the same picture. */
export function canonImg(u) {
  if (typeof u !== 'string' || !u) return null;
  const m = /^ipfs:\/\/(?:ipfs\/)?(.+)$/i.exec(u) || /^https:\/\/[^/]+\/ipfs\/(.+)$/i.exec(u);
  return m ? `ipfs/${m[1].replace(/\?.*$/, '')}` : u;
}
// image address -> tokens on screen that the live tokenURI read gave it, per app
const LIVE_IMG = new Map();
/**
 * A cached mint picture against its tokenURI read now. The snapshot's cached files are named by their
 * content, not their address, so a cached picture is replaced when the address read now differs from
 * the one recorded with it (m.img), or, when none is recorded, when the address is one the swarm
 * delivered (a painted door) or one that another token of the same app on screen also returns now:
 * every token of a painted door returns the same image. The replaced media (with its address, img)
 * goes to ctx.onMedia so the feed folds the tokens that now share it into one item.
 */
export function recheckMint(fig, app, key, m, got, label, ctx = {}) {
  // the live read answered: the corner button stops waiting (with no address, it opens the copy shown)
  fig?.querySelector?.('img[data-full-pending]')?.removeAttribute('data-full-pending');
  if (!got || typeof got !== 'object' || !got.src) return false;
  const c = canonImg(got.src);
  const k = `${app}|${c}`;
  let set = LIVE_IMG.get(k); if (!set) LIVE_IMG.set(k, (set = new Map()));
  set.set(key, { fig, label, ctx });
  const delivered = [...LIVE_RESULTS.values()].some((r) => r && canonImg(r.src) === c);
  const stale = m?.img ? canonImg(m.img) !== c : (set.size >= 2 || delivered);
  if (!stale) {
    // the cached copy stays on screen; its corner button opens the token's own image file (IMD Daily's cached issues
    // carry no address of their own)
    const im = fig?.querySelector?.('img'); const whole = mintImageSrc(pictureCandidates(got.src)[0] || '') || mintImageSrc(got.src);
    if (im && whole && !im.getAttribute('data-full') && whole !== im.getAttribute('src')) im.setAttribute('data-full', whole);
    return false;
  }
  // the new picture keeps the size known for it (the cached record's stored size; else the contract's
  // stored size through fillMint's app), so the row holds its height while the new image loads
  const sized = Number(got.w) > 0 && Number(got.h) > 0 ? {} : Number(m?.w) > 0 && Number(m?.h) > 0 ? { w: Number(m.w), h: Number(m.h) } : {};
  const now = { ...got, ...sized, img: got.src };
  for (const [kk, e] of set) {
    if (e.done) continue;
    e.done = true;
    fillMint(e.fig, now, { label: e.label, app });
    if (typeof e.ctx.onMedia === 'function') e.ctx.onMedia(kk, now);
  }
  return true;
}

// "x ago" labels age in place while a page stays open: every [data-time] label under
// root is rewritten from `now` (the visitor's clock). Returns how many labels changed.
export function updateTimes(root, now = Math.floor(Date.now() / 1000)) {
  let changed = 0;
  const labels = typeof root?.querySelectorAll === 'function' ? root.querySelectorAll('[data-time]') : [];
  for (const el of labels) {
    const text = timeText(el.getAttribute('data-time'), now);
    if (el.textContent !== text) { el.textContent = text; changed++; }
  }
  return changed;
}

export function etherscanAddr(a) {
  return isAddress(a) ? `https://etherscan.io/address/${a.toLowerCase()}` : null;
}

// The status line every page shows; 'try again' once live data (or the snapshot) failed.
export function statusBar(doc, st, onRetry) {
  if (!st || !st.text) return null;
  // one stable slot: the status, and "try again" after a failure, live in the footer line; nothing is
  // inserted above the feed, so a failed read never moves the rows (the message is never shown twice)
  footStatus(doc, st, onRetry);
  if (st.state !== 'error' || doc?.getElementById?.('status-line')) return null;
  const bar = h(doc, 'div', { class: `status page-status ${st.state || ''}`, role: 'status' }, h(doc, 'span', null, String(st.text)));
  if (st.state === 'error' && typeof onRetry === 'function') {
    const b = h(doc, 'button', { type: 'button', class: 'btn retry' }, 'try again');
    b.addEventListener('click', () => onRetry());
    // Keep the full button label visible beside a wrapping cutoff/status line
    // at narrow widths (the span contributes the button's intrinsic width).
    bar.appendChild(h(doc, 'span', null, b));
  }
  return bar;
}

// The small status line at the bottom of every page ("live · snapshot to block …").
export function footStatus(doc, st, onRetry = null) {
  const el = doc?.getElementById?.('status-line');
  if (!el) return;
  const text = String(st?.text || '');
  const retry = st?.state === 'error' && typeof onRetry === 'function';
  el.retryFn = retry ? onRetry : null;
  const sig = `${retry ? 1 : 0}|${text}`;
  if (el.getAttribute?.('data-sig') === sig) return;
  el.setAttribute?.('data-sig', sig);
  el.textContent = text;
  if (retry) {
    const b = h(doc, 'button', { type: 'button', class: 'btn retry foot-retry' }, 'try again');
    b.addEventListener?.('click', () => el.retryFn?.());
    el.appendChild(doc.createTextNode(' '));
    el.appendChild(b);
  }
}

// written.json (contract -> {description, siteUrl, templates}) laid over apps.json.
// Only plain strings are taken; unknown contracts are ignored.
export function overlayWritten(apps, written) {
  const out = { ...(apps || {}) };
  if (!written || typeof written !== 'object' || Array.isArray(written)) return out;
  for (const [k, w] of Object.entries(written)) {
    const addr = String(k).toLowerCase();
    if (!isAddress(addr) || !out[addr] || !w || typeof w !== 'object') continue;
    const a = { ...out[addr] };
    if (typeof w.description === 'string' && w.description.trim()) a.description = w.description.trim();
    if (typeof w.siteUrl === 'string' && safeUrl(w.siteUrl)) a.siteUrl = w.siteUrl.trim();
    if (w.templates && typeof w.templates === 'object' && !Array.isArray(w.templates)) {
      const t = { ...(a.templates && typeof a.templates === 'object' ? a.templates : {}) };
      for (const [ev, tpl] of Object.entries(w.templates)) if (typeof tpl === 'string' && tpl.trim()) t[ev] = tpl;
      a.templates = t;
    }
    out[addr] = a;
  }
  return out;
}

export const STEP = 50; // items drawn at once; "show 50 more" adds the next ones

// The strip of apps to play with: whole cards only, previous/next buttons, swipe on phones.
export function appStrip(doc, ranked, media, total = 0) {
  const strip = h(doc, 'section', { class: 'strip', 'aria-labelledby': 'strip-title' });
  const tools = h(doc, 'div', { class: 'strip-tools' }, total ? link(doc, '#/apps', `all ${total} apps →`, 'all-apps') : null);
  strip.appendChild(h(doc, 'div', { class: 'strip-head' },
    h(doc, 'h2', { class: 'strip-title', id: 'strip-title' }, 'apps to play with · most active this week'), tools));
  if (!ranked.length) { strip.appendChild(h(doc, 'p', { class: 'empty' }, 'no apps with a site yet')); return strip; }
  const ul = h(doc, 'ul', { class: 'cards' });
  for (const r of ranked) ul.appendChild(appCard(doc, r, media));
  const prev = h(doc, 'button', { type: 'button', class: 'nudge', 'aria-label': 'previous apps', disabled: true }, '←');
  const next = h(doc, 'button', { type: 'button', class: 'nudge', 'aria-label': 'next apps' }, '→');
  const step = (dir) => {
    const card = ul.querySelector?.('.card');
    const w = card ? card.getBoundingClientRect().width + parseFloat(getComputedStyle(ul).columnGap || '0') : ul.clientWidth;
    const per = Math.max(1, Math.round((ul.clientWidth + 1) / Math.max(1, w)));
    ul.scrollBy?.({ left: dir * per * w, behavior: matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const sync = () => {
    const max = ul.scrollWidth - ul.clientWidth;
    prev.disabled = ul.scrollLeft <= 2;
    next.disabled = ul.scrollLeft >= max - 2;
  };
  prev.addEventListener?.('click', () => step(-1));
  next.addEventListener?.('click', () => step(1));
  ul.addEventListener?.('scroll', () => sync(), { passive: true });
  strip.syncNudges = sync;
  tools.appendChild(h(doc, 'div', { class: 'nudges' }, prev, next));
  strip.appendChild(ul);
  return strip;
}

// renderHome(root, {apps, events, media, names?, now?, status?, onRetry?, mintLoader?, onMedia?, shown?, onMore?})
// status: {state: 'snapshot'|'live'|'loading'|'error', text}
/** Whether a feed item, note or site row arrived after the cut the visitor is shown (it waits behind "N new · show"). */
/** What "N new · show" accepted an item by: a launch by its app, a site or swarm row by its id, else its transaction. */
export function feedId(x) {
  if (x?.id != null && typeof x.id === 'string') return x.id;
  if (x?.kind === 'launch' && x.app) return `launch:${String(x.app).toLowerCase()}`;
  if (typeof x?.tx === 'string' && x.tx) return `tx:${x.tx.toLowerCase()}`;
  return x?.block != null || x?.time != null || x?.t != null ? `at:${x?.block ?? ''}:${x?.time ?? x?.t ?? ''}` : null;
}
/**
 * Whether an item waits behind "N new · show": newer than the build's cut and not one the visitor accepted. Pressing
 * "show" accepts exactly the items read so far (cut.ids), never a block or a time, so a batch read later (the gap back
 * to the snapshot comes in lower blocks than the head) waits for the next press.
 */
/** How long the first catch-up may wait for a source (chain, notes, sites) that has not answered, from the page's opening. */
export const CATCHUP_MS = 15000;
/** How far the page has scrolled itself (keeping a pointed row or a focused field in place), so a check of the
 * visitor's own scrolling (a Tab that scrolls the page, below) can leave it out. */
export const OWN_SCROLL = { y: 0 };
function scrollOwn(view, d) { if (typeof view?.scrollBy !== 'function') return; OWN_SCROLL.y += d; view.scrollBy(0, d); }
/**
 * The first catch-up of a visit. open(): whether a draw takes every row read so far straight into the feed; the first
 * draw always does. answer(source): a source ('chain', 'sites') has answered once; `notes()` says whether the notes'
 * index has. taken(): called after a draw took its rows; with every source answered the catch-up is over. end(): the
 * visitor scrolled, opened something or typed (before the first draw there is nothing to scroll or open, so it keeps on).
 * A source that has not answered CATCHUP_MS after the page opened is not waited for.
 */
/** A press that opens a thread: a notes or replies bubble, or "all N notes on …", while it is closed. */
export function opensThread(t) {
  const b = t?.closest?.('button[aria-expanded="false"][data-focus]');
  return !!b && /:(?:notes|replies|reply|thing)$/.test(String(b.getAttribute?.('data-focus') || ''));
}
/** Watches scrollY: `scrolled` ends the catch-up when the page's offset changed by more than the page's own scrolling. */
export function settleWatch(win, end) {
  const y = () => Number(win?.scrollY ?? win?.pageYOffset) || 0;
  let last = y(); let own = OWN_SCROLL.y;
  return {
    scrolled() {
      const now = y(); const mine = OWN_SCROLL.y - own;
      if (Math.abs(now - last - mine) >= 1) end();
      last = now; own = OWN_SCROLL.y;
    },
  };
}
export function catchUp({ notes = () => true, clock = Date.now } = {}) {
  const openedAt = clock(); const answered = { chain: false, sites: false };
  let drawn = false; let done = false;
  return {
    open() {
      if (!drawn) { drawn = true; done = false; return true; }
      if (!done && clock() - openedAt >= CATCHUP_MS) done = true;
      return !done;
    },
    answer(k) { if (answered[k] !== false) return false; answered[k] = true; return !done; },
    taken() { if (answered.chain && answered.sites && notes()) done = true; },
    end() { if (drawn) done = true; },
  };
}
/**
 * The cut with every row read so far accepted (by id): the feed's items, and the site and swarm rows (recorded in
 * shown as they are now). Used by "N new · show" and by the first catch-up.
 */
export function acceptCut(c, items, swarmRows, shown = null) {
  const ids = new Set(c.ids || []);
  for (const i of items || []) if (isNewer(i, c)) ids.add(feedId(i));
  // the site rows read so far are accepted as they are now (a later live job folded into one waits for the next press)
  for (const r of Array.isArray(swarmRows) ? swarmRows : []) if (r && r.id != null) { shown?.set?.(r.id, r); ids.add(`swarm:${r.id}`); }
  ids.delete(null);
  return { ...c, ids };
}
export function isNewer(x, cut) {
  if (!cut) return false;
  const b = num(x?.block); const t = num(x?.time ?? x?.t);
  let later;
  if (b != null && num(cut.block) != null) later = b > num(cut.block);
  else { const ct = Math.max(num(cut.time) ?? 0, num(cut.swarmTime) ?? 0); later = t != null && ct > 0 && t > ct; }
  if (!later) return false;
  const k = cut.ids ? feedId(x) : null;
  return !(k && cut.ids.has(k));
}
/**
 * The site and swarm rows the feed shows, against the versions the visitor accepted (shown: id -> row). The build's rows
 * are shown as they are; a row only the live sites read made (live), and a day's row that a live job was folded into
 * since it was accepted (its live jobs, lj, differ), wait behind "N new · show": the accepted version stays in its place
 * until the press. Never by time: the site snapshot and the chain snapshot have different cutoffs. Without a shown map
 * (tests, older callers) the rows are compared with the cut by time, as before.
 */
export function swarmView(rows, shown, cut) {
  if (!Array.isArray(rows)) return { rows, fresh: [] };
  if (!(shown instanceof Map)) {
    if (!cut) return { rows, fresh: [] };
    return { rows: rows.filter((r) => !isNewer({ t: r.t, id: `swarm:${r.id}` }, cut)), fresh: rows.filter((r) => isNewer({ t: r.t, id: `swarm:${r.id}` }, cut)) };
  }
  const lj = (r) => (Array.isArray(r?.lj) ? r.lj.join(',') : '');
  const out = []; const fresh = [];
  for (const r of rows) {
    if (!r || r.id == null) continue;
    const was = shown.get(r.id);
    if (!cut) { shown.set(r.id, r); out.push(r); continue; }
    if (!was) {
      if (r.live || lj(r)) { fresh.push(r); continue; }
      shown.set(r.id, r); out.push(r); continue;
    }
    // a live job folded into a row already shown updates that row in place, quietly (it adds no row)
    shown.set(r.id, r); out.push(r);
  }
  return { rows: out, fresh };
}
/** Every item a feed group was made of (its own sources and those of the rows folded into it). */
export function groupMembers(g, out = []) {
  if (!g || typeof g !== 'object') return out;
  for (const s of Array.isArray(g.sources) ? g.sources : []) out.push(s);
  for (const r of Array.isArray(g.rows) ? g.rows : []) if (r && r !== g) groupMembers(r, out);
  return out;
}
/**
 * Items past the cut that fold into a row already on the page (a group with at least one accepted member) are taken
 * into the feed now: that row updates in place and nothing waits for them. Returns the items to draw and the ones that
 * still wait (they would make rows of their own).
 */
export function splitFresh(allItems, cut, apps) {
  const list = Array.isArray(allItems) ? allItems : [];
  if (!cut) return { items: list, waiting: [] };
  const fresh = list.filter((i) => isNewer(i, cut));
  if (!fresh.length) return { items: list, waiting: [] };
  const take = new Set();
  for (const g of groupPlanned(groupFeed(list, apps), apps)) {
    const m = groupMembers(g);
    if (m.some((i) => !isNewer(i, cut))) for (const i of m) if (isNewer(i, cut)) take.add(i);
  }
  return { items: list.filter((i) => !isNewer(i, cut) || take.has(i)), waiting: fresh.filter((i) => !take.has(i)) };
}
/** Identity of a drawn row across redraws: its members' ids (a row that gained members is still that row). */
function rowIds(g) {
  const ids = new Set();
  if (g?.kind === 'note' || g?.kind === 'swarmrow' || g?.kind === 'upkeep' || g?.kind === 'launch') ids.add(groupKey(g));
  for (const m of groupMembers(g)) { const k = feedId(m); if (k) ids.add(k); }
  if (!ids.size) ids.add(groupKey(g));
  ids.delete(null);
  return ids;
}
/** How many rows of `full` (the feed with everything read) are not on the page (`shown`): what "show" would add. */
export function newRowCount(shown, full) {
  const have = new Set();
  for (const g of shown || []) for (const k of rowIds(g)) have.add(k);
  let n = 0;
  for (const g of full || []) { let on = false; for (const k of rowIds(g)) if (have.has(k)) { on = true; break; } if (!on) n++; }
  return n;
}
export function renderHome(root, opts = {}) {
  const doc = root.ownerDocument;
  const apps = opts.apps && typeof opts.apps === 'object' ? opts.apps : {};
  const events = Array.isArray(opts.events) ? opts.events : [];
  const media = opts.media && typeof opts.media === 'object' ? opts.media : {};
  const names = opts.names || null;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  // Home names the tab again after an app, profile or people page renamed it.
  try { if (doc && 'title' in doc) doc.title = HOME_TITLE; } catch { /* no title */ }

  // the top strip: apps with a site and a screenshot that were active this week, most active first, at most 8;
  // fewer than 4 are filled with the newest such apps, marked "new"
  const sited = rankApps(apps, events, now, opts.activity).filter((r) => safeUrl(r.app.siteUrl) && previewOf(r.addr, r.app, media));
  const active = sited.filter((r) => r.recent).slice(0, STRIP_MAX);
  const newest = sited.filter((r) => !r.recent).sort((x, y) => (num(y.app.launchNumber) ?? 0) - (num(x.app.launchNumber) ?? 0));
  const ranked = [...active, ...newest.slice(0, Math.max(0, STRIP_MIN - active.length)).map((r) => ({ ...r, isNew: true }))];
  const total = listedGroups(apps).length;
  let strip = appStrip(doc, ranked, media, total);
  // what arrived after the cut (newer activity, notes, site rows) never goes between rows already shown:
  // it waits behind one line above the first row, "3 new · show"
  const cut = opts.cut && num(opts.cut.block) != null ? opts.cut : null;
  const allItems = opts.feedItems || buildFeed(apps, events);
  // an event that folds into a row already on the page joins it now, quietly; only rows that would be new wait
  const split = splitFresh(allItems, cut, apps);
  const items = split.items;
  const sv = swarmView(opts.swarmRows, opts.swarmShown, cut);
  const swarmRows = sv.rows;
  // a like or a hide changes a count on a row already shown: taken in place, never behind the bar
  try { NOTES.acceptActs?.(); } catch { /* counts stay as they were */ }
  const noteRows = NOTES.groups(null, true); // every note read: the ones past the cut are counted for "N new · show" 
  // a note is in the rows once accepted (the build's, the ones "N new · show" took in, the visitor's own), whatever its block
  const noteNew = (g) => (typeof NOTES.accepted === 'function' ? !NOTES.accepted(g.note) : isNewer(g, cut));
  const notesNow = cut ? noteRows.filter((g) => !noteNew(g)) : noteRows;
  const all = withNotes(withSwarmRows(groupPlanned(groupFeed(items, apps), apps), swarmRows, apps), notesNow);
  // a chip that would show nothing is left out; a chosen one that empties falls back to everything
  // "notes" always stays, in an empty feed too, with a message when there are none
  const offered = availableFilters(HOME_FILTERS, all, (g, k) => filterFeed([g], k, apps, media).length > 0, ['all', 'notes']);
  const filter = offered.some((f) => f.key === opts.filter) ? opts.filter : 'all';
  const feed = filterFeed(all, filter, apps, media);
  // "N new · show" counts only the rows pressing it would add: the feed with everything read, less the rows on the page
  // now (a group with a member already shown is that row, updated). A like or a hide adds no row and never counts.
  const freshN = cut ? newRowCount(feed, filterFeed(withNotes(withSwarmRows(groupPlanned(groupFeed(allItems, apps), apps),
    [...swarmRows, ...sv.fresh], apps), noteRows), filter, apps, media)) : 0;
  const shown = Math.max(STEP, num(opts.shown) ?? STEP);
  // A legacy "#/?page=N" link starts at the group that held that old page's first row.
  const start = legacyStart(items, feed, opts.startPage);
  // the page as shown (a legacy "#/?page=N" slice too) keeps upkeep below its first three rows
  // which row shows each picture large is kept for the visit (opts.picMemo), so a redraw never moves it
  // the owner of each picture is chosen from the unfiltered feed (all) and carried into every filtered view
  const placed = placePictures(feed.slice(start, start + shown), all, media, opts.picMemo || null, { filtered: filter !== 'all' });
  const list = withHolds(filter === 'all' ? upkeepBelowHead(placed) : placed, start || cut ? null : opts.wait, opts.waitText, num(opts.snapTime));
  let sec = h(doc, 'section', { class: 'feed', 'aria-labelledby': 'feed-title' });
  const bar = statusBar(doc, opts.status, opts.onRetry);
  if (bar) sec.appendChild(bar);
  sec.appendChild(h(doc, 'h1', { class: 'sr-only', id: 'feed-title' }, 'feed'));
  if (offered.length > 1) sec.appendChild(filterChips(doc, offered, filter, opts.onFilter, 'feed filter'));
  // What the strip and the rows show, so a background read that changes neither keeps
  // the visitor's place: only the status line is swapped (see keepPlace below).
  strip.homeSig = JSON.stringify(ranked.map((r) => [r.addr, r.recent, appName({ [r.addr]: r.app }, r.addr),
    r.app.description ?? null, r.app.siteUrl ?? null, (r.contracts || []).map((c) => previewOf(c, c === r.addr ? r.app : null, media))]));
  if (start > 0) sec.appendChild(h(doc, 'p', { class: 'quiet pad older' }, `older items from page ${num(opts.startPage)} of the old list · `, link(doc, '#/', 'back to newest', 'q')));
  sec.homeSig = JSON.stringify([NOTES.sig(), freshN, filter, start, shown, feed.length, list.map((g) => [groupKey(g), g.time ?? null, g.kind === 'tx' ? partsText(g.parts, names) : g.app,
    // a site or swarm row's words (an update's count and job titles read later), its name and pictures
    g.kind === 'swarmrow' ? [swarmRowText(g, now), g.name ?? null, g.icon ?? null, g.thumb ?? null, g.w ?? null, g.h ?? null] : null,
    (g.mints || []).map((e) => media[`mint:${srcOf(e)}:${mintId(e)}`] ? 1 : 0),
    // a swarm result picture read later (a result.json that failed before and was read on return)
    // changes the row, so the kept, pictureless row is not reused
    [g.tx, ...(g.rows || []).map((r) => r?.tx)].map((t) => (t ? resultPic(t)?.src ?? null : null))]), offered.map((f) => f.key)]);
  // "3 new · show" whenever this filter has queued rows, above an empty filter's message too (its first notes)
  if (freshN > 0 && !start && typeof opts.onShowNew === 'function') {
    const b = h(doc, 'button', { type: 'button', class: 'new-btn', 'data-focus': 'feed:new' }, `${freshN} new · show`);
    b.addEventListener?.('click', () => opts.onShowNew());
    sec.appendChild(h(doc, 'div', { class: 'new-line', role: 'status' }, b));
  }
  if (feed.length) {
    const ol = fillList(doc, h(doc, 'ol', { class: 'items' }), list, apps, media, names, now,
      { mintLoader: opts.mintLoader, onMedia: opts.onMedia, eagerMints: opts.eagerMints });
    // a lazy picture can make two neighbours equal: start() asks regroup() after each one resolves
    ol.groupSig = groupsSig(feed);
    ol.regroup = (m) => groupsSig(filterFeed(withNotes(withSwarmRows(groupPlanned(groupFeed(items, apps), apps), swarmRows, apps), notesNow), filter, apps, m));
    sec.appendChild(ol);
    const left = feed.length - start - placed.length;
    // "show 50 more" counts the rows still hidden as drawn (grouped); "show older" always reads the next page
    const more = typeof opts.onMore === 'function' ? (left > 0 ? moreButton(doc, left, STEP, opts.onMore)
      : opts.hasOlder ? olderButton(doc, typeof opts.onOlder === 'function' ? opts.onOlder : opts.onMore) : null) : null;
    if (more) sec.appendChild(more);
  } else {
    sec.appendChild(h(doc, 'p', { class: 'empty' }, filter === 'all' ? 'nothing in the feed yet' : filter === 'notes' ? NOTES.empty() : 'nothing like that in the feed yet'));
  }
  // the focused control in the note box (its text, "about…", an option in its list) is read before the feed is
  // swapped: a swap takes the old feed, and the box in it, out of the page for a moment and focus falls to the body
  const inBox = composeFocus(doc);
  ({ strip, sec } = keepPlace(root, strip, sec, bar));
  placeCompose(doc, sec, inBox);
  strip.syncNudges?.();
  placeSide(root, homeSide(doc, opts.state || opts, apps, media, names, now));
  return { apps: ranked.length, items: feed.length, launches: feed.filter((i) => i.kind === 'launch').length, shown: placed.length };
}

/** The feed with note rows placed by time (newest first); before notes.mjs is loaded, the feed as it is. */
export function withNotes(groups, notes = NOTES.groups()) {
  if (!notes || !notes.length) return groups;
  // chain rows are placed by their block (known before their time is read), so a row whose time arrives later
  // keeps its place; against a row with only a time (a site or swarm row) an untimed note's time is estimated
  // from its block and a row of the feed with both (12 s a block)
  const ref = (groups || []).find((g) => num(g?.block) != null && num(g?.time) != null);
  const est = (x) => num(x?.time) ?? (num(x?.block) != null && ref ? num(ref.time) + (num(x.block) - num(ref.block)) * 12 : null);
  const above = (a, b) => { // a is drawn above (or level with) b
    const ba = num(a?.block); const bb = num(b?.block);
    if (ba != null && bb != null && ba !== bb) return ba > bb;
    const ta = est(a); const tb = est(b);
    return ta == null || tb == null ? true : ta >= tb;
  };
  const out = []; let i = 0;
  const ns = [...notes].sort((a, b) => (above(a, b) ? (above(b, a) ? 0 : -1) : 1));
  for (const g of groups) { while (i < ns.length && above(ns[i], g)) out.push(ns[i++]); out.push(g); }
  while (i < ns.length) out.push(ns[i++]);
  return out;
}
/** A row with nothing to say yet: a grey row as tall as a feed row (not read aloud), or (gap) one line of words. */
export function openWait(doc, it) {
  if (it.text) return h(doc, 'li', { class: 'item hold hold-gap', 'data-key': it.key }, h(doc, 'p', { class: 'sub' }, it.text));
  return h(doc, 'li', { class: 'item hold', 'data-key': it.key, 'aria-hidden': 'true' }, h(doc, 'span', { class: 'bar' }), h(doc, 'span', { class: 'bar short' }));
}
const HOLDS = 5;
/** Seconds: a snapshot younger than this draws its rows at once, with no placeholder rows above them. */
export const FRESH_SNAPSHOT = 3 * 3600;
/** 'head': placeholder rows above the list until the newest day is read; 'gap': one line where older rows are still missing. */
export function withHolds(list, wait, text, snapTime) {
  if (wait === 'head') return [...Array.from({ length: HOLDS }, (_, i) => ({ kind: 'hold', key: `hold:${i}` })), ...list];
  if (wait !== 'gap' || snapTime == null) return list;
  const at = list.findIndex((g) => (num(g?.time) ?? Infinity) <= snapTime);
  return at < 0 ? list : [...list.slice(0, at), { kind: 'hold', key: 'hold:gap', text: text || 'reading older rows…' }, ...list.slice(at)];
}

/**
 * Site and swarm work rows (data/swarm-feed.json and the live sites read) placed among the feed's
 * groups by time. A row older than the oldest drawn group waits for "show older".
 */
export const STRIP_MAX = 8;
export const STRIP_MIN = 4;
/** appcaster's own site: a row about it is never shown in the feed. */
export const isOwnSiteName = (r) => /^appcaster(?:-|\.)/.test(String(r?.host || '')) || String(r?.name || '').trim().toLowerCase() === 'appcaster';
/**
 * A "the swarm made a picture" work row is dropped when the same job's result was delivered to an app
 * and already has its "the swarm painted…" row: the orderer is an app's contract and a swarm delivery
 * of that app lies within a day of it.
 */
export function deliveredWork(r, groups, apps) {
  if (!r || r.host) return false;
  // a row from an app's own delivery shows the same job or the same result picture: the work row goes
  const base = (u) => String(u || '').split(/[?#]/)[0].split('/').pop().replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  const jobs = new Set([r.job, ...(Array.isArray(r.jobs) ? r.jobs : [])].filter((j) => typeof j === 'string' && j));
  // the same picture: one canonical image address (ipfs://cid/p and any gateway's /ipfs/cid/p are one), or the
  // same build-time copy (files named by their content hash; a plain name like print.png alone proves nothing)
  const img = canonImg(r.img || null);
  const hashed = (u) => { const b = base(u); return /^[0-9a-f]{12,}$/.test(b) ? b : null; };
  const pic = r.thumb ? hashed(r.thumb) : null;
  return (groups || []).some((g) => g && g.kind === 'tx' && [g.tx, ...(g.rows || []).map((x) => x?.tx)].some((t) => {
    const rp = t ? resultPic(t) : null;
    if (!rp) return false;
    if (rp.job && jobs.has(rp.job)) return true;
    if (img && (canonImg(rp.img) === img || canonImg(rp.src) === img)) return true;
    return Boolean(pic && hashed(rp.src) === pic);
  }));
}
export function withSwarmRows(groups, rows, apps = null) {
  if (!Array.isArray(rows) || !rows.length) return groups;
  const timed = (groups || []).map((g) => num(g?.time)).filter((t) => t != null);
  const oldest = timed.length ? Math.min(...timed) : -Infinity;
  const rs = rows.filter((r) => num(r.t) != null && num(r.t) >= oldest && !deliveredWork(r, groups, apps)).sort((a, b) => b.t - a.t).map((r) => ({ ...r, kind: 'swarmrow', time: r.t }));
  const out = []; let i = 0;
  for (const g of groups || []) {
    const t = num(g?.time);
    while (i < rs.length && t != null && rs[i].t > t) out.push(rs[i++]);
    out.push(g);
  }
  while (i < rs.length) out.push(rs[i++]);
  return out;
}
/** "show older": the next page of grouped site and swarm work rows (data/swarm/{n}.json), beside the chain's. */
export async function loadOlderSwarm(state, fetchImpl = globalThis.fetch) {
  const pages = Number(state.swarmMeta?.pages) || 0;
  const n = (state.swarmPage || 0) + 1;
  if (n > pages || state.swarmBusy) return false;
  state.swarmBusy = true;
  try {
    const r = await fetchImpl(`./data/swarm/${n}.json`);
    if (!r.ok) return false;
    const d = await r.json();
    const have = new Set((state.swarmRows || []).map((x) => x.id));
    state.swarmRows = [...(state.swarmRows || []), ...(Array.isArray(d.rows) ? d.rows : []).filter((x) => x && !have.has(x.id))];
    state.swarmPage = n;
    return true;
  } catch { return false; } finally { state.swarmBusy = false; }
}
/** The site and swarm work rows, read after the first items are drawn; then one live sites call. */
export async function loadSwarmRows(state, draw, fetchImpl = globalThis.fetch) {
  if (!state.swarmMeta) {
    // the full list (home.json's first-screen rows only stand in for it); no list, no live sites read
    try {
      const r = await fetchImpl('./data/swarm-feed.json');
      if (r.ok) { const d = await r.json(); state.swarmRows = Array.isArray(d.rows) ? d.rows : []; state.swarmMeta = d; draw(); } else return;
    } catch { return; }
  } else draw();
  try {
    // the live sites read: its supersededBy chains go into the sites catalogue (apps page, site pages)
    // and into the feed as a first publication and per-day update rows, merged with the built ones
    const res = await fetchImpl('https://api.imd.fun/sites');
    if (!res.ok) return;
    const live = (await res.json())?.sites || [];
    const before = state.swarmRows;
    state.swarmRows = addLiveSites(live, state.swarmMeta || {}, state.swarmRows || []);
    // the new versions' job records say which app a site belongs to or which site it replaces: a moment's
    // wait, so a row is not first drawn as a new site and then as its app's
    const changed = state.swarmRows.length !== before.length || state.swarmRows.some((r, i) => r !== before[i]);
    const reading = readLiveTitles(state, draw, fetchImpl);
    if (changed) { await Promise.race([reading, new Promise((r) => setTimeout(r, 2500))]); draw(); }
    await reading;
  } catch { /* the built rows stay */ }
}
/**
 * What a live update changed: each live version's job title from its public record (GET
 * https://api.imd.fun/jobs/{id}, its objective, plain text), at most 12, two at a time; a 429 or a
 * failure stops the reads and the rows keep the titles they have.
 */
export async function readLiveTitles(state, draw, fetchImpl = globalThis.fetch, max = 12) {
  const ids = untitledLiveJobs().filter((id) => /^[0-9a-f-]{36}$/.test(id)).slice(0, max);
  // the jobs already read are linked again against the apps known now (a site read before its app)
  if (!ids.length) { relinkSites(state, draw); return 0; }
  let stop = false; let read = 0; let at = 0; let scans = 6;
  const leadOfKnown = (a) => (state.apps?.[a] ? leadOf(state.apps, a) : null);
  const one = async () => {
    while (!stop && at < ids.length) {
      const id = ids[at++];
      try {
        const r = await fetchImpl(`https://api.imd.fun/jobs/${id}`);
        if (!r.ok) { if (r.status === 429) stop = true; continue; }
        const j = await r.json();
        const t = typeof j?.objective === 'string' ? j.objective : typeof j?.title === 'string' ? j.title : '';
        if (t.trim()) { setJobTitle(id, t); read++; }
        if (await linkLiveSite(id, j, { leadOf: leadOfKnown, meta: state.swarmMeta || {}, fetch: scans > 0 ? fetchImpl : null })) scans--;
      } catch { stop = true; }
    }
  };
  await Promise.all([one(), one()]);
  relinkLive({ leadOf: leadOfKnown, meta: state.swarmMeta || {} });
  const before = state.swarmRows;
  state.swarmRows = applyLinks(applyJobTitles(state.swarmRows || []));
  if (state.swarmRows.length !== (before || []).length || state.swarmRows.some((r, i) => r !== before[i])) draw();
  return read;
}
/**
 * The live sites' kept job records and files against the apps known now: called after the live read adds
 * apps, so a site whose app was launched after the build is linked whichever answered first. Redraws when
 * a row changed (the feed, the sites list and the "new sites" box read the same catalogue).
 */
export function relinkSites(state, draw) {
  const leadOfKnown = (a) => (state.apps?.[a] ? leadOf(state.apps, a) : null);
  if (!relinkLive({ leadOf: leadOfKnown, meta: state.swarmMeta || {} })) return false;
  const before = state.swarmRows || [];
  state.swarmRows = applyLinks(before);
  if (typeof draw === 'function') draw();
  return true;
}

/** "show older": the next page of history (data/page/{n}.json), fetched only on this click. */
export function olderButton(doc, more, text = 'show older') {
  const b = h(doc, 'button', { type: 'button', class: 'show-more' }, text);
  b.addEventListener?.('click', () => more());
  return h(doc, 'div', { class: 'more-row' }, b);
}

// ---------- home: filters and the side column ----------
// Plain token trades: a sentence that says sold / bought / swapped through a pool (or, with no written
// sentence, a Swap / Buy / Sell event). A mint is never a trade. An app whose own sentence gives the swap a
// meaning (IMDuel: a move) writes that sentence for another event of the same transaction, which keeps the row.
export const TRADE_TEXT = /\b(?:sold through|bought through|swapped on|swapped through|swap went through|traded on|traded through)\b/i;
const TRADE_EV = /^(?:Swap|Swapped|HookSwap|Buy|Sell|Bought|Sold|Trade|Traded|SwapFee|FeeSplit|BuyCredited|SellDebited)$/;
export function isTradeEvent(ev, apps) {
  if (!ev || isMint(ev)) return false;
  const tpl = apps?.[srcOf(ev)]?.templates?.[ev.event];
  if (typeof tpl === 'string' && tpl) return TRADE_TEXT.test(tpl);
  return TRADE_EV.test(String(ev.event || ''));
}
const groupEvents = (g) => (g?.merged ? (g.rows || []).flatMap((r) => r?.events || []) : g?.events || []);
export function isTradeGroup(g, apps) {
  if (!g || (g.kind !== 'tx' && !g.merged)) return false;
  if ((g.mints || []).length || (g.rows || []).some((r) => (r?.mints || []).length)) return false;
  const evs = groupEvents(g);
  if (!evs.length || !evs.some((e) => isTradeEvent(e, apps))) return false;
  return !evs.some((e) => !isTradeEvent(e, apps) && typeof apps?.[srcOf(e)]?.templates?.[e.event] === 'string');
}
// An app's own upkeep: no person acted (or only settings changed), nothing minted, no picture, and not an
// event that makes something (an issue published, a game finished, a delivery).
const CONTENT_EV = /Publish|Releas|Reveal|Deliver|Launch|Creat|Draw|Drew|Paint|Mint|Over$|Won|Winner/;
export function isUpkeepGroup(g) {
  if (!g || g.kind !== 'tx' || g.merged || g.folded) return false;
  if (g.who === 'swarm' || (g.mints || []).length || resultPic(g.tx)) return false;
  if (!(g.settings || g.who === 'app')) return false;
  return !(g.events || []).some((e) => CONTENT_EV.test(String(e?.event || '')));
}
export const UPKEEP_HEAD = 3;
/** "everything": trades left out, upkeep folded per app per UTC day into one row, never among the first rows. */
export function everythingFeed(groups, apps) {
  const out = []; const fold = new Map();
  for (const g of groups || []) {
    if (isTradeGroup(g, apps)) continue;
    if (isUpkeepGroup(g)) {
      const day = Math.floor((num(g.time) ?? 0) / 86400); const k = `${String(g.app ?? '').toLowerCase()}:${day}`;
      let u = fold.get(k);
      if (!u) { u = { kind: 'upkeep', app: String(g.app ?? '').toLowerCase(), time: g.time, block: g.block, tx: g.tx, n: 0, key: `upkeep:${k}`, sources: [] }; fold.set(k, u); out.push(u); }
      u.n++; u.sources.push(...(g.sources || []));
      continue;
    }
    out.push(g);
  }
  return upkeepBelowHead(out);
}
/** Upkeep rows never among the first UPKEEP_HEAD rows of a list (a page, a legacy page slice): they wait below the third content row, in order. */
export function upkeepBelowHead(list) {
  const out = list || [];
  const head = []; const held = []; let i = 0;
  while (i < out.length && head.length < UPKEEP_HEAD) { (out[i].kind === 'upkeep' ? held : head).push(out[i]); i++; }
  return held.length ? [...head, ...held, ...out.slice(i)] : out;
}
/** Events that count toward activity and rankings: visible, and not a plain token trade. */
export const countable = (apps, events) => visibleEvents(events).filter((e) => !isTradeEvent(e, apps));
export const HOME_FILTERS = [
  { key: 'all', label: 'everything' },
  { key: 'onchain', label: 'onchain' },
  { key: 'sites', label: 'sites & swarm' },
  { key: 'pictures', label: 'with pictures' },
  { key: 'notes', label: 'notes' },
];
/** Feed groups that pass a filter: pictures = something minted or a screenshot. */
export function filterFeed(groups, filter, apps, media) {
  if (filter === 'all' || !filter) return everythingFeed(groups, apps);
  if (filter === 'notes') return groups.filter((g) => g.kind === 'note');
  // every filter hides plain trades and folds an app's upkeep as "everything" does
  // a live-found app's activity row (k "act" / "txs") is on chain, not a site row
  const act = (g) => g.kind === 'swarmrow' && (g.k === 'act' || g.k === 'txs');
  if (filter === 'onchain') return everythingFeed(groups.filter((g) => (g.kind !== 'swarmrow' || act(g)) && g.kind !== 'note'), apps);
  if (filter === 'sites') return everythingFeed(groups.filter((g) => (g.kind === 'swarmrow' && !act(g)) || g.who === 'swarm' || g.lines?.some((l) => l.who === 'swarm')), apps);
  if (filter === 'pictures') return everythingFeed(groups.filter((g) => (g.kind === 'swarmrow' && g.thumb) || hasPicture(g, media) || (g.kind === 'launch' && previewOf(g.app, apps?.[g.app], media))), apps);
  return everythingFeed(groups, apps);
}
/** The filters that would show something: those in `always` whatever the groups, the others only when they match a group. */
export function availableFilters(list, groups, test, always = ['all']) {
  return list.filter((f) => always.includes(f.key) || groups.some((g) => test(g, f.key)));
}
/** A row of filter chips (buttons, aria-pressed). onPick(key) redraws. */
export function filterChips(doc, list, on, onPick, label) {
  const box = h(doc, 'div', { class: 'chips', role: 'group', 'aria-label': label });
  for (const f of list) {
    const b = h(doc, 'button', { type: 'button', class: `chip${f.key === on ? ' on' : ''}`, 'aria-pressed': String(f.key === on), 'data-filter': f.key }, f.label);
    b.addEventListener?.('click', () => { if (typeof onPick === 'function') onPick(f.key); });
    box.appendChild(b);
  }
  return box;
}
let sideWho = 'users';
/** "most active this week" (users / builders, top 5) and "new apps" (newest 4). */
export function homeSide(doc, state, apps, media, names, now) {
  const views = globalThis.appcaster?.views || null;
  const aside = h(doc, 'aside', { class: 'side', 'aria-label': 'more on appcaster' });
  const sideData = state?.pre?.home?.side;
  if ((views || sideData) && state && Array.isArray(state.events)) {
    const box = h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-active' }, h(doc, 'h2', { class: 'box-title', id: 'side-active' }, 'most active this week'));
    const sw = filterChips(doc, [{ key: 'users', label: 'top users' }, { key: 'builders', label: 'builders' }], sideWho,
      (k) => { sideWho = k; globalThis.appcaster?.redraw?.(); }, 'who');
    // the apps, site and profile pages load as their own chunk (views.mjs): home uses the built lists
    const v = views || { rankBuilders: () => sideData.builders, rankPeople: () => sideData.users, builderCount: builderText };
    box.appendChild(sw);
    const side = state.pre?.home?.side;
    // notes, replies, likes and hides count as on the people page 
    const wp = sideWho === 'users' ? weekPeople(state) : null;
    const ranked = wp ? withNotePeople(wp, now - WEEK) : sideWho === 'builders'
      ? (state.pre?.people || Array.isArray(state.orders) || !side ? v.rankBuilders(state, 'week') : side.builders)
      : (state.pre?.people || !side ? v.rankPeople(state, 'week') : side.users);
    if (ranked && ranked.length) {
      box.appendChild(h(doc, 'ol', { class: 'top-list' }, ...ranked.slice(0, 5).map((r, i) => h(doc, 'li', { class: 'top-row' },
        h(doc, 'span', { class: 'rank label' }, String(i + 1)),
        h(doc, 'span', { class: 'nm' }, avatarMark(doc, r.addr), walletLink(doc, r.addr, names, 'name')),
        h(doc, 'span', { class: 'count label' }, sideWho === 'builders' ? v.builderCount(r) : `${r.count} ${r.count === 1 ? 'event' : 'events'}`)))));
    } else {
      // no ranking read yet (a direct visit to the apps or sites list reads home.json after drawing): not an empty week
      const read = Boolean(side || state.pre?.people || state.pre?.home);
      box.appendChild(h(doc, 'p', { class: 'empty' }, ranked && read ? 'no one yet this week' : 'reading…'));
    }
    box.appendChild(link(doc, sideWho === 'builders' ? '#/people?who=builders' : '#/people', 'all people →', 'box-link'));
    aside.appendChild(box);
  }
  const newest = listedGroups(apps).map((g) => ({ g, n: num(apps[g.lead]?.launchNumber) ?? -1, t: num(apps[g.lead]?.launchTime) ?? -1 }))
    .sort((x, y) => (y.n - x.n) || (y.t - x.t)).slice(0, 4);
  if (newest.length) {
    aside.appendChild(h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-new' },
      h(doc, 'h2', { class: 'box-title', id: 'side-new' }, 'new apps'),
      h(doc, 'ul', { class: 'top-list' }, ...newest.map(({ g, t }) => h(doc, 'li', { class: 'top-row' },
        h(doc, 'a', { href: `#/app/${g.lead}`, class: 'name nm' }, appIcon(doc, apps, g.lead), h(doc, 'span', null, launchTitle(apps, g.lead, g.launchNumber))),
        h(doc, 'span', { class: 'count label', 'data-time': t >= 0 ? t : null }, timeText(t >= 0 ? t : null, now))))),
      link(doc, '#/apps', 'all apps →', 'box-link')));
  }
  // "new sites": the newest 4 newly published sites (updates never enter), hidden ones left out
  const fresh = newSites(state?.swarmRows, 4);
  if (fresh.length) {
    aside.appendChild(h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-sites' },
      h(doc, 'h2', { class: 'box-title', id: 'side-sites' }, 'new sites'),
      h(doc, 'ul', { class: 'top-list' }, ...fresh.map((r) => h(doc, 'li', { class: 'top-row' },
        siteName(doc, r),
        h(doc, 'span', { class: 'count label', 'data-time': num(r.t) }, timeText(num(r.t), now))))),
      link(doc, '#/apps?filter=sites', 'all sites →', 'box-link')));
  }
  aside.sideSig = viewText(aside);
  return aside;
}
/** "2 apps · 3 sites · 11 jobs" (the same words as the people page, without loading it). */
export function builderText(r) {
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return [r.made?.length ? pl(r.made.length, 'app') : null, r.sites ? pl(r.sites, 'site') : null, r.jobs ? pl(r.jobs, 'job') : null].filter(Boolean).join(' · ') || '0 jobs';
}
/** The newest newly published sites from the feed's site rows: not updates, not hidden, not appcaster. */
export function newSites(rows, max = 4) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r && r.k === 'new' && r.host && !r.hide)
    .sort((a, b) => (num(b.t) ?? 0) - (num(a.t) ?? 0)).slice(0, max);
}
function viewText(node) { return `${node.textContent}|${Array.from(node.querySelectorAll?.('a') || []).map((a) => a.getAttribute('href')).join(',')}`; }
function placeSide(root, aside) {
  const old = Array.from(root.childNodes || []).find((k) => k && k.sideSig !== undefined);
  if (old && old.sideSig === aside.sideSig) return;
  if (old) root.replaceChild(aside, old); else root.appendChild(aside);
}

// parent.replaceChild(next, old) (or remove old when next is null), with a fallback for
// minimal DOMs that only have replaceChildren.
function swap(parent, next, old) {
  if (next && typeof parent.replaceChild === 'function') { parent.replaceChild(next, old); return; }
  if (!next && typeof old.remove === 'function') { old.remove(); return; }
  parent.replaceChildren(...Array.from(parent.childNodes || []).flatMap((k) => (k === old ? (next ? [next] : []) : [k])));
}

// Replace a kept section's status line with `bar` (or remove it when bar is null),
// leaving every other child attached (detaching drops focus and open toggles).
export function replaceStatus(sec, bar) {
  // Only the page's own status line (feed / snapshot). The Intake status line with its retry
  // button (.orders-status) is not this line: a successful feed refresh never removes it.
  const oldBar = Array.from(sec.childNodes || []).find((k) => /\bpage-status\b/.test(k?.className || ''));
  if (oldBar && bar) swap(sec, bar, oldBar);
  else if (oldBar) swap(sec, null, oldBar);
  else if (bar) {
    if (typeof sec.insertBefore === 'function') sec.insertBefore(bar, sec.firstChild || null);
    else sec.replaceChildren(bar, ...Array.from(sec.childNodes || []));
  }
}

// What has keyboard focus inside root, described so the same control can be found in a
// redrawn copy: its data-focus key (a notes control, whose words change with its count), feed row (rowKey),
// destination (href) or class and label.
export function captureFocus(root, strip = null) {
  const doc = root?.ownerDocument;
  const active = doc?.activeElement;
  const within = active && typeof root.contains === 'function' && active !== root && root.contains(active);
  if (!within) return null;
  return { focus: active.getAttribute?.('data-focus') ?? null, href: active.getAttribute?.('href') ?? null, cls: active.className, text: active.textContent,
    tag: active.tagName, inStrip: Boolean(strip?.contains?.(active)),
    key: active.closest?.('[data-key]')?.getAttribute?.('data-key') ?? null,
    // a text box is found by its id; its caret, scroll and place on the screen go back with it
    ...(active.tagName === 'TEXTAREA' ? { id: active.id, from: active.selectionStart, to: active.selectionEnd, dir: active.selectionDirection,
      scroll: active.scrollTop, top: active.getBoundingClientRect?.().top } : {}) };
}

// Focus the control `was` described, if focus left root. Within a feed row it is looked
// up in the row with the same key first, so a new row above never takes the focus.
export function restoreFocus(root, was, scope) {
  const doc = root?.ownerDocument;
  if (!was || !scope || (typeof root.contains === 'function' && root.contains(doc?.activeElement) && doc.activeElement !== root)) return null;
  if (was.tag === 'TEXTAREA') {
    const ta = Array.from(scope.querySelectorAll?.('textarea') || []).find((t) => t.id === was.id) || null;
    if (!ta) return null;
    ta.focus?.({ preventScroll: true });
    try { ta.setSelectionRange(was.from, was.to, was.dir || 'none'); } catch { /* the caret stays at the end */ }
    ta.scrollTop = was.scroll || 0;
    const moved = (ta.getBoundingClientRect?.().top ?? 0) - (was.top ?? 0);
    if (Math.abs(moved) > 1) scrollOwn(doc.defaultView, moved);
    return ta;
  }
  const sel = was.tag === 'A' ? 'a[href]' : 'button';
  const same = (e) => (was.href != null ? e.getAttribute('href') === was.href : e.textContent === was.text) && e.className === was.cls;
  const sameHref = (e) => was.href != null && e.getAttribute('href') === was.href;
  const pick = (box) => {
    const all = Array.from(box.querySelectorAll?.(sel) || []);
    return (was.focus ? all.find((e) => e.getAttribute('data-focus') === was.focus) : null) || all.find(same) || all.find(sameHref) || null;
  };
  let match = null;
  if (was.key) {
    const row = Array.from(scope.querySelectorAll?.('[data-key]') || []).find((r) => r.getAttribute('data-key') === was.key);
    if (row) match = pick(row);
  }
  if (!match) match = pick(scope);
  if (match) match.focus?.({ preventScroll: true });
  return match;
}

/**
 * The note box at the top of the feed: one element for the visit (notes.mjs composeBox), above the filter chips. A
 * redraw that replaced the feed section moves it into the new one in the same place, with its focus and caret.
 */
function composeFocus(doc) {
  const a = doc?.activeElement; const box = a?.closest?.('[data-compose]');
  if (!box) return null;
  return { el: a, sel: typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null };
}
function placeCompose(doc, sec, was = composeFocus(doc)) {
  const box = typeof NOTES.compose === 'function' ? NOTES.compose(doc) : null;
  if (!box || !sec?.querySelector) return;
  const chips = sec.querySelector(':scope > .chips');
  const at = chips || sec.querySelector(':scope > h1')?.nextSibling || null;
  if (!(box.parentNode === sec && (chips ? box.nextSibling === chips : true))) sec.insertBefore(box, at);
  // focus goes back to the same control, with its caret, if the move (or the feed swap before it) dropped it
  const had = was && box.contains(was.el) ? was.el : null;
  if (had && had.isConnected && doc.activeElement !== had) { try { had.focus({ preventScroll: true }); if (was.sel) had.setSelectionRange(was.sel[0], was.sel[1]); } catch { /* not focusable */ } }
}

// Put a new home render into root without losing the visitor's place.
// - Unchanged strip (same cards, order, counts): the old strip element stays, with its
//   scroll position and any focused link.
// - Unchanged rows: the old rows stay (open "more" toggles, loaded pictures, focus);
//   only the status line is replaced.
// - Changed: the new elements go in, the strip keeps its scrollLeft, and focus returns
//   to the same control in the same feed row (by event key), else by destination (href)
//   or, for buttons, its class and label.
function keepPlace(root, strip, sec, bar) {
  const kids = Array.from(root.childNodes || []).filter((k) => k && k.sideSig === undefined);
  const oldStrip = kids.find((k) => k && k.homeSig !== undefined && k !== strip && /\bstrip\b/.test(k.className || ''));
  const oldSec = kids.find((k) => k && k.homeSig !== undefined && /\bfeed\b/.test(k.className || ''));
  const was = captureFocus(root, oldStrip);
  const oldCards = oldStrip?.querySelector?.('.cards');
  const scrollLeft = oldCards ? oldCards.scrollLeft : 0;
  // the feed's filter row (one sideways-scrolling row on a phone): its scroll and the focused chip, by its key
  const oldChips = oldSec?.querySelector?.(':scope > .chips');
  const chipsLeft = oldChips ? oldChips.scrollLeft : 0;
  const active = root.ownerDocument?.activeElement;
  const chipKey = active && oldChips && oldChips.contains?.(active) ? active.getAttribute?.('data-filter') : null;
  if (oldStrip && oldStrip.homeSig === strip.homeSig) strip = oldStrip;
  // A changed feed is put in place under a held page height, and the first row on screen keeps its place: moving the
  // drawn rows into the new list would otherwise shorten the page for a moment and the browser would scroll up
  const view = root.ownerDocument?.defaultView;
  const changing = Boolean(oldSec && oldSec.homeSig !== sec.homeSig && (view?.scrollY || 0) > 0);
  const anchor = changing ? Array.from(oldSec.querySelectorAll?.('li[data-key]') || []).find((li) => li.getBoundingClientRect?.().bottom > 0) || null : null;
  const anchorKey = anchor?.getAttribute?.('data-key') ?? null;
  const anchorTop = anchor?.getBoundingClientRect?.().top ?? null;
  const held = anchor && root.style ? Math.ceil(root.getBoundingClientRect?.().height || 0) : 0;
  if (held) root.style.minHeight = `${held}px`;
  if (oldSec && oldSec.homeSig === sec.homeSig) {
    // Swap only the status line; the rows are never detached (detaching drops focus).
    replaceStatus(oldSec, bar);
    sec = oldSec;
  } else if (oldSec) {
    // Rows that did not change stay (loaded pictures, open toggles); only changed rows are new.
    adoptRows(oldSec, sec);
  }
  // Replace only what changed, so a kept strip is never detached (that resets its scroll).
  if (kids.length === 2 && kids[0] === strip && kids[1] === sec) { /* nothing to place */ }
  else if (kids.length === 2 && kids[0] === strip) swap(root, sec, kids[1]);
  else if (kids.length === 2 && kids[1] === sec) swap(root, strip, kids[0]);
  else {
    const side = Array.from(root.childNodes || []).find((k) => k && k.sideSig !== undefined);
    root.replaceChildren(strip, sec, ...(side ? [side] : []));
  }
  if (held) root.style.minHeight = '';
  if (anchor && anchorTop != null) {
    const now = anchor.isConnected ? anchor : Array.from(sec.querySelectorAll?.('li[data-key]') || []).find((li) => li.getAttribute('data-key') === anchorKey);
    const d = now ? now.getBoundingClientRect().top - anchorTop : 0;
    if (Math.abs(d) >= 1) scrollOwn(view, d);
  }
  const cards = strip.querySelector?.('.cards');
  if (cards && cards !== oldCards && scrollLeft) cards.scrollLeft = scrollLeft;
  const chips = sec.querySelector?.(':scope > .chips');
  if (chips && chips !== oldChips) {
    if (chipsLeft) chips.scrollLeft = chipsLeft;
    const on = chips.querySelector?.('[aria-pressed="true"]');
    const r = on?.getBoundingClientRect?.(); const box = chips.getBoundingClientRect?.();
    if (r && box && (r.left < box.left || r.right > box.right)) chips.scrollLeft += r.left < box.left ? r.left - box.left - 12 : r.right - box.right + 12;
    if (chipKey) { const b = chips.querySelector?.(`[data-filter="${chipKey}"]`); if (b) { try { b.focus({ preventScroll: true }); } catch { /* not focusable */ } } }
  }
  const match = chipKey ? null : restoreFocus(root, was, was?.inStrip ? strip : sec);
  if (match && was.inStrip && cards) {
    // The same card may have moved: bring it back into the strip's view.
    const card = match.closest?.('.card');
    const r = card?.getBoundingClientRect?.(); const box = cards.getBoundingClientRect?.();
    if (r && box && (r.left < box.left || r.right > box.right)) cards.scrollLeft += r.left - box.left;
  }
  return { strip, sec };
}

// ---------- startup (browser only) ----------

/** A click (or Enter) on a feed picture opens the whole picture in a dialog; Escape, the button or a click closes it. */
export function setupPictures(win) {
  const doc = win.document; if (!doc?.body || typeof win.HTMLDialogElement !== 'function') return;
  let box = null; let from = null;
  const open = (im) => {
    const small = im.currentSrc || im.src; const src = safeUrl(im.getAttribute('data-full') || '') || small;
    if (!box) {
      const close = h(doc, 'button', { type: 'button', class: 'btn' }, 'close');
      box = h(doc, 'dialog', { class: 'picture', 'aria-label': 'picture' }, close, h(doc, 'img', { alt: '', referrerpolicy: 'no-referrer' }));
      box.addEventListener('click', () => box.close());
      box.addEventListener('close', () => { box.querySelector('img').removeAttribute('src'); from?.focus?.({ preventScroll: true }); });
      doc.body.appendChild(box);
    }
    const big = box.querySelector('img');
    big.onerror = () => { if (big.getAttribute('src') && big.src !== small) big.src = small; };
    big.src = src; big.alt = im.alt || 'picture'; from = im;
    box.showModal();
  };
  const of = (t) => { const im = t?.closest?.('.items .pic img'); return im && !im.closest('a') ? im : null; };
  doc.addEventListener('click', (e) => { const im = of(e.target); if (im) open(im); });
  doc.addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; const im = of(e.target); if (im) { e.preventDefault(); open(im); } });
}

/** One record in IndexedDB ("appcaster" / "live"): get or put. Never throws; null when unavailable. */
export function idb(win, op, value) {
  return new Promise((res) => {
    try {
      const open = win.indexedDB?.open?.('appcaster', 1);
      if (!open) return res(null);
      open.onupgradeneeded = () => { try { open.result.createObjectStore('live'); } catch { /* exists */ } };
      open.onerror = () => res(null);
      open.onsuccess = () => {
        try {
          const db = open.result;
          const tx = db.transaction('live', op === 'put' ? 'readwrite' : 'readonly');
          const st = tx.objectStore('live');
          const r = op === 'put' ? st.put(value, 'cursor') : st.get('cursor');
          r.onsuccess = () => { res(op === 'put' ? true : r.result ?? null); db.close(); };
          r.onerror = () => { res(null); db.close(); };
        } catch { res(null); }
      };
    } catch { res(null); }
  });
}

async function getJson(paths) {
  for (const p of paths) {
    try {
      const r = await fetch(p, { cache: 'no-cache' });
      if (r.ok) return await r.json();
    } catch { /* try next */ }
  }
  return null;
}

export function mergeEvents(a, b) {
  const seen = new Map();
  for (const ev of [...a, ...b]) if (ev) seen.set(`${ev.block}:${String(ev.tx).toLowerCase()}:${ev.logIndex}:${String(ev.app).toLowerCase()}`, ev);
  return [...seen.values()];
}

// Integration points: sibling modules register route/live in any load order.
// Only a complete history is passed to the existing view renderers. The home
// preview and full snapshot share appCard, buildFeed and rankApps.
/**
 * A small "↗" in each picture's top right corner opens the original file at full quality in a new tab (the
 * token's own image when the shown one is a cached copy). Added to every picture drawn, and to those filled later.
 */
/** The 16 px "open the original" icon (inline, stroke only, square caps and mitred joins). */
export function expandIcon(doc) {
  if (typeof doc.createElementNS !== 'function') return '↗';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'square', 'stroke-linejoin': 'miter', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  for (const d of ['M14 4h6v6', 'M20 4l-7 7', 'M10 20H4v-6', 'M4 20l7-7']) { const p = doc.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.appendChild(p); }
  return svg;
}
export function picOpeners(root, win = globalThis) {
  const doc = root.ownerDocument;
  const orig = (im) => safeUrl(im?.getAttribute('data-full') || '') || im?.currentSrc || im?.src || null;
  // the original of an on-chain picture is a data: address: it opens as a blob: address of the same bytes
  const blobs = new Map();
  const origOpen = (im) => {
    const f = im?.getAttribute('data-full') || '';
    if (/^data:image\//i.test(f)) { if (!blobs.has(f)) blobs.set(f, dataBlobUrl(f, win)); if (blobs.get(f)) return blobs.get(f); }
    return orig(im);
  };
  const add = () => {
    for (const fig of Array.from(root.querySelectorAll('.item figure.pic, .item figure.shot-pic'))) {
      const im = fig.querySelector('img');
      const have = fig.querySelector(':scope > .pic-open');
      if (!im) { have?.remove(); continue; }
      if (have) continue;
      const a = h(doc, 'a', { class: 'pic-open', href: orig(im) || '#', target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'open the original picture in a new tab' }, expandIcon(doc));
      fig.appendChild(a);
    }
  };
  // the address is read at the moment of the click: a cached copy may have been replaced meanwhile
  // while the original's address is still being read (no address recorded at build), the button opens nothing yet
  root.addEventListener('click', (e) => { const a = e.target?.closest?.('.pic-open'); if (!a) return; e.stopPropagation(); const im = a.parentElement?.querySelector('img'); if (im?.hasAttribute('data-full-pending')) { e.preventDefault(); return; } const u = origOpen(im); if (u) a.href = u; else e.preventDefault(); }, true);
  let t = null;
  const MO = win.MutationObserver;
  if (typeof MO === 'function') new MO(() => { if (!t) t = win.setTimeout(() => { t = null; add(); }, 50); }).observe(root, { childList: true, subtree: true });
  add();
}
/** How many rows an app link draws first; the others are added in the next frame (start). */
export const FIRST_ROWS = 8;
export async function start(root, win = globalThis) {
  const ns = (win.appcaster && typeof win.appcaster === 'object') ? win.appcaster : (win.appcaster = {});
  const cur = () => ((win.appcaster && typeof win.appcaster === 'object') ? win.appcaster : ns);
  const state = { apps: {}, events: [], media: {}, names: { ...BUILD_NAMES }, historyReady: false,
    loaded: false, limit: 50, eventsRead: 'reading', status: { state: 'loading', text: 'reading…' }, swarmShown: new Map() };
  let ready = false; let liveTried = false; let inflight = null;
  let catalogue = {}; let catalogueLoaded = false; let baseEvents = []; let newerEvents = []; let newerApps = {};
  let snapshot = null; let asOf = 0;
  let epoch = 0; let refreshNeeded = false; let liveStatus = null; let ordersCut = null;
  // the swarm snapshot and the known contracts, read in parallel with home.json
  const knownFlight = (typeof win.fetch === 'function' ? Promise.resolve().then(() => win.fetch('./data/known.json')) : Promise.reject(new Error('no fetch')))
    .then((r) => (r && r.ok ? r.json() : null)).then((d) => setKnown(d)).catch(() => {});
  // the site and swarm work rows are read with home.json too, so the first draw already holds them
  // (a later insert would push every row below it down the page)
  const swarmFlight = (typeof win.fetch === 'function' ? Promise.resolve().then(() => win.fetch('./data/swarm-feed.json')) : Promise.reject(new Error('no fetch')))
    .then((r) => (r && r.ok ? r.json() : null)).then((d) => { if (d && Array.isArray(d.rows)) {
      state.swarmRows = d.rows; state.swarmMeta = d;
      // the build's own site and swarm rows are never "new"
      state.swarmTop = d.rows.reduce((m, r) => Math.max(m, num(r?.t) ?? 0), 0);
      if (state.cut) state.cut = { ...state.cut, swarmTime: Math.max(num(state.cut.swarmTime) ?? 0, state.swarmTop) };
    } }).catch(() => {});
  const clock = () => Math.floor((typeof win.Date?.now === 'function' ? win.Date.now() : Date.now()) / 1000);

  const homePage = () => {
    const m = /^#\/?\?page=([1-9]\d{0,6})$/.exec(String(win.location?.hash || ''));
    return m ? Number(m[1]) : 1;
  };
  const isHome = () => /^(?:#\/?)?(?:\?(?:page=[1-9]\d{0,6}|filter=[a-z]{1,12}))?$/.test(String(win.location?.hash || ''));
  // the feed's filter lives in the address ("#/?filter=onchain"), so reload, back and a shared link keep it
  const hashFilter = () => { const m = /^#\/?\?filter=([a-z]{1,12})$/.exec(String(win.location?.hash || '')); return m && HOME_FILTERS.some((f) => f.key === m[1]) ? m[1] : 'all'; };
  let filterNav = false; // a filter chip changed the address: the page keeps its place and focus
  const spanWords = (s) => { const [n, w] = s < 3600 ? [s / 60, 'minute'] : s < 2 * 86400 ? [s / 3600, 'hour'] : [s / 86400, 'day']; const k = Math.max(1, Math.round(n)); return `${k} ${w}${k === 1 ? '' : 's'}`; };
  const newestAt = () => state.newestAt || asOf || clock();
  /** How fresh the page is, in words. */
  const freshWords = () => { const s = clock() - (state.freshAt || clock()); return `up to date ${s < 60 ? 'just now' : `${spanWords(s)} ago`}`; };
  const readingWords = () => `reading the last ${spanWords(clock() - newestAt())}…`;
  const oldWords = () => `showing everything up to ${spanWords(clock() - newestAt())} ago`;
  const updateStatus = () => {
    if (!state.loaded) state.status = state.historyError
      ? { state: 'error', text: 'the feed could not be read' }
      : { state: 'loading', text: 'reading…' };
    else if (state.historyError) state.status = { state: 'error', text: `the full history could not be read · ${oldWords()}` };
    else if (!catalogueLoaded) state.status = { state: 'error', text: `the list of apps could not be read · ${oldWords()}` };
    else if (liveStatus?.state === 'live') state.status = { state: 'live', text: freshWords() };
    else state.status = liveStatus || { state: 'snapshot', text: readingWords() };
    state.waitText = readingWords(); state.snapTime = asOf || null;
    if (state.loaded && !state.historyReady && !state.historyError) state.status = { ...state.status, text: `${state.status.text} · reading older history…` };
  };
  const rebuild = () => {
    const base = appsAtCutoff(catalogue, state.snapTo, asOf);
    state.apps = foldSites(overlayMakers(overlayWritten({ ...newerApps, ...base }, state.written)));
    // a helper contract never acts: its transaction's sender does; every contract of a launch is one app
    state.events = foldAppEvents(state.apps, withSenders(mergeEvents(baseEvents, newerEvents), state.apps));
    // "x ago" and the 7-day window are measured from now (the visitor's clock),
    // not from the newest event on the page.
    state.now = clock();
    updateStatus();
  };
  const waiting = (text, retry = false) => {
    const doc = root.ownerDocument;
    // the skeleton stays until the first items are drawn (index.html draws it before any script runs)
    if (!state.loaded && !state.historyError && root.querySelector?.('.skel-items')) return;
    // a route file that could not be read: "try again" reads it again (state.retryRoute)
    const again = retry ? h(doc, 'div', { class: 'more-row' }, (() => { const b = h(doc, 'button', { type: 'button', class: 'show-more', 'data-retry-route': '' }, 'try again'); b.addEventListener?.('click', () => { state.retryRoute(); draw(); }); return b; })()) : null;
    root.replaceChildren(h(doc, 'section', { class: 'feed', 'aria-label': 'history' },
      statusBar(doc, state.status, refresh), h(doc, 'p', { class: 'empty' }, text), again,
      state.historyError ? link(doc, '#/', 'home', 'btn') : retry ? null : h(doc, 'ol', { class: 'items skel-items', 'aria-hidden': 'true' }, h(doc, 'li', { class: 'item skel' }), h(doc, 'li', { class: 'item skel' }))));
  };
  let homeShown = STEP;
  // No hold: the notes known at build time come inside the feed's first file (data/home.json "notes") and are drawn
  // with its first rows; a visit that starts on another page reads them from data/notes.json. The chain is read after.
  try { NOTES_MOD.install(win, { built: isHome() ? 'home' : 'file' }); } catch {
    // the feed stands without notes, and the notes filter says they could not be read
    if (!NOTES.ready) { NOTES.empty = () => 'notes could not be read just now'; NOTES.sig = () => 'failed'; }
  }
  const notesBoot = NOTES.boot || Promise.resolve();
  // "N new · show": everything up to the newest block or time read so far joins the list: activity, launches
  // (a new app with no event logs of its own too) and notes
  const acceptKnown = () => {
    // everything read so far joins by its id (activity, launches, site and swarm rows, notes); the cut's block and time
    // stay the build's, so a batch read after this press (a lower block of the gap too) waits for the next press
    const c = state.cut || { block: num(state.snapTo) ?? 0, time: asOf || clock(), swarmTime: state.swarmTop ?? null };
    state.cut = acceptCut(c, buildFeed(state.apps, state.events), state.swarmRows, state.swarmShown);
    try { NOTES.acceptNotes?.(); } catch { /* notes stay as they were */ }
  };
  // The first catch-up is not "new": until every source has answered once (the chain's events, the notes' index, the
  // live sites) rows go straight into the feed in time order, with no "N new · show", however slowly they were read.
  // It ends when all three have answered (the draw that has the last answer still takes its rows), CATCHUP_MS after the
  // page opened when one has not, or when the visitor scrolls (wheel, touch move, a scroll key, the scroll bar), opens
  // something (a click on a link or button), types or changes page; later rows wait behind the bar. The first feed draw
  // takes every known row whatever happened before it, and a press or click on nothing keeps the catch-up open.
  let hoverKey = null;
  const catching = catchUp({ notes: () => !NOTES.ready || typeof NOTES.resolved !== 'function' || NOTES.resolved() });
  const sourceAnswered = (k) => { if (catching.answer(k) && ready) draw(); };
  const endSettle = () => catching.end();
  const settleOpts = { passive: true, capture: true };
  // The catch-up ends only on real scrolling (scrollY changed, by wheel, touch, keys, Tab or the scroll bar, less the
  // page's own scrolling OWN_SCROLL), opening a thread, or typing. A wheel at the top of the page, a press on the filter
  // already chosen or on anything else that moves nothing keeps it open.
  const settle = settleWatch(win, endSettle);
  win.addEventListener?.('scroll', settle.scrolled, settleOpts);
  // opening a thread: a row's notes bubble, "replies", "all 3 notes on …" (a button that opens a panel, aria-expanded)
  win.addEventListener?.('click', (e) => { if (opensThread(e?.target)) endSettle(); }, settleOpts);
  // typing in any field (the note box, search) ends it
  win.addEventListener?.('input', endSettle, settleOpts);
  // the row the visitor points at keeps its place on screen when rows are merged in that window
  // (only while the pointer is on it: leaving the row or the feed forgets it, and the merge checks :hover again)
  root.addEventListener?.('pointerover', (e) => { const li = e?.target?.closest?.('li[data-key]'); hoverKey = li ? li.getAttribute('data-key') : null; }, { passive: true });
  root.addEventListener?.('pointerout', (e) => { const to = e?.relatedTarget; if (!to || !root.contains?.(to) || !to.closest?.('li[data-key]')) hoverKey = null; }, { passive: true });
  root.addEventListener?.('pointerleave', () => { hoverKey = null; }, { passive: true });
  const rowByKey = (k) => (k ? Array.from(root.querySelectorAll?.('li[data-key]') || []).find((x) => x.getAttribute('data-key') === k) || null : null);
  const picMemo = new Map(); // picture -> the row shown with it large, for the visit (placePictures)
  const showNew = () => {
    acceptKnown();
    draw();
    try { root.querySelector?.('ol.items > li[data-key] a, ol.items > li[data-key] button')?.focus?.({ preventScroll: true }); } catch { /* focus stays */ }
  };
  let viewsFlight = null;
  // the wallet checks belong to the people, app and profile pages: their module loads with those pages, not home
  const walletOpts = win.fetch ? { fetch: win.fetch.bind(win) } : {};
  const loadViews = () => (viewsFlight ||= import('./views.mjs').then((m) => {
    import('./wallets.mjs').then((w) => w.setWalletOptions(walletOpts)).catch(() => {});
    return m;
  }, (e) => { viewsFlight = null; throw e; }));
  // ENS lookups (and the 43 KB ens chunk) wait until the visitor does something or opens another page:
  // the first screen shows the build's verified names (site/names.json) and short addresses
  let engaged = !/^#?\/?(?:\?.*)?$/.test(String(win.location?.hash || ''));
  const engage = () => { if (engaged) return; engaged = true; try { namesOnPage(); } catch { /* names stay as built */ } };
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll', 'hashchange']) win.addEventListener?.(ev, engage, { once: true, passive: true });
  // A press on the note box or an "about" chooser (pointerdown until its click) holds a redraw: a redraw that swaps the
  // feed section moves the box, and a pressed button that is moved never gets its click (a late sites list landed
  // during a tap and the pick was lost). The redraw runs right after the click, or soon after a release with none.
  let pressAt = null; let drawLater = false; let pressTimer = null;
  const pressed = () => pressAt != null && Date.now() - pressAt < 5000;
  const unpress = (ms) => {
    if (pressAt == null) return;
    if (pressTimer != null) win.clearTimeout?.(pressTimer);
    const go = () => { pressTimer = null; pressAt = null; if (drawLater) { drawLater = false; draw(); } };
    pressTimer = typeof win.setTimeout === 'function' ? win.setTimeout(go, ms) : null;
    if (pressTimer == null) go();
  };
  root.addEventListener?.('pointerdown', (e) => { if (e?.target?.closest?.('[data-compose], .about')) { if (pressTimer != null) { win.clearTimeout?.(pressTimer); pressTimer = null; } pressAt = Date.now(); } }, { capture: true, passive: true });
  win.addEventListener?.('pointerup', () => unpress(500), { capture: true, passive: true });
  win.addEventListener?.('pointercancel', () => unpress(0), { capture: true, passive: true });
  win.addEventListener?.('click', () => unpress(0), { capture: true, passive: true });
  const draw = () => { if (pressed()) { drawLater = true; return; } drawPage(); markNav(); namesOnPage(); };
  // the page code asks for a redraw when it registers: before the first draw that is the first draw's own work
  const redraw = () => { if (ready || !state.loaded) draw(); };
  // the footer line: what was found live since the build (apps from the launches list, first publications of sites)
  const liveFoot = () => {
    const d = win.document; const foot = d?.querySelector?.('footer.foot'); if (!foot) return;
    const sites = (Array.isArray(state.swarmRows) ? state.swarmRows : []).filter((r) => r && r.live && r.k === 'new').length;
    const t = liveFoundText(liveAppCount(), sites);
    let p = d.getElementById?.('live-found');
    if (!t) { p?.remove?.(); return; }
    if (!p) { p = d.createElement('p'); p.id = 'live-found'; foot.insertBefore(p, foot.children?.[1] || null); }
    if (p.textContent !== t) p.textContent = t;
  };
  const markNav = () => {
    const hsh = String(win.location?.hash || '');
    const cur = /^#\/apps/.test(hsh) ? 'apps' : /^#\/(people|profile)/.test(hsh) ? 'people' : isHome() ? 'feed' : null;
    for (const a of Array.from(win.document?.querySelectorAll?.('.nav [data-nav]') || [])) {
      if (a.getAttribute('data-nav') === cur) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  };
  const drawPage = () => {
    state.now = clock();
    // apps found live since the build join the apps (feed row, "new apps", the apps list, their page)
    if (liveAppCount()) state.apps = withLiveApps(state.apps);
    // their activity rows (ids "la:…") stay among the site rows whenever those are read again
    { const act = liveActivity(); if (act.length && !act.every((r) => (state.swarmRows || []).includes(r))) state.swarmRows = withActivity(state.swarmRows, act); }
    liveFoot();
    // the feed's rows show notes up to the cut the visitor accepted ("N new · show" moves it); other pages show every note
    try { NOTES.setCut?.(isHome() && num(state.cut?.block) != null ? Math.max(num(state.cut.block), num(NOTES.builtTo?.()) ?? 0) : null); } catch { /* notes show uncut */ }
    if (!state.loaded) { waiting(state.historyError ? 'the feed could not be read' : 'reading…'); return; }
    {
      const need = routeFile();
      if (need && !need.ready) { loadRoute(need.rel); if (pre.failed.has(need.rel)) waiting('could not load this page', true); else waiting('loading this page…'); return; }
      // the apps and sites lists show home's boxes: the week's ranking comes from home.json, read after the list is drawn
      if (need && need.rel === 'apps.json' && !pre.home && !pre.people && !pre.failed.has('home.json')) loadRoute('home.json');
    }
    const hash = String(win.location?.hash || '');
    const route = cur().route;
    if (!isHome() && typeof route !== 'function') {
      // the apps, site, profile and people pages are a separate chunk, loaded on first visit
      loadViews().then(() => draw(), () => waiting('could not load this page', true));
      waiting('loading this page…');
      return;
    }
    if (!isHome() && typeof route === 'function') {
      try { if (route(hash, root, state) === true) return; } catch (e) { if (globalThis.APPCASTER_DEBUG) throw e; /* fall back to home */ }
    }
    let partial = {};
    if (pre.home) {
      // only rows newer than the oldest home page read so far: no gap where a page is not read yet
      const floor = homeFloor();
      const items = buildFeed(state.apps, state.events).filter((i) => floor == null || (i.block != null && i.block >= floor));
      homeCount = items.length;
      partial = { activity: weekCounts(state) || previewActivity({ activity: pre.home.activity || {} }, newerEvents, state.now, state.apps), feedItems: items,
        hasOlder: nextHomePage() != null };
    }
    // merged in one step before the draw; the pointed row is put back where it was on screen after it
    let anchor = null;
    if (state.cut && catching.open()) {
      acceptKnown();
      catching.taken(); // once every source has answered, what they read is in: later rows are new
      let li = rowByKey(hoverKey);
      try { if (li && typeof li.matches === 'function' && !li.matches(':hover')) { li = null; hoverKey = null; } } catch { /* :hover not supported: keep it */ }
      const top = li?.getBoundingClientRect?.().top;
      if (li && Number.isFinite(top)) anchor = { key: hoverKey, top };
    }
    renderHome(root, { ...state, ...partial, state, picMemo, onShowNew: showNew, filter: hashFilter(), onFilter: (k) => { homeShown = STEP; filterNav = true; win.location.hash = k === 'all' ? '#/' : `#/?filter=${k}`; },
      shown: homeShown, startPage: homePage(), onRetry: refresh,
      onMore: () => { homeShown += STEP; if (homeCount - homeShown < 2 * STEP) loadNextPage(); draw(); },
      onOlder: () => { const f = win.fetch?.bind(win) || globalThis.fetch; Promise.all([loadNextPage(), loadOlderSwarm(state, f)]).then(() => { homeShown += STEP; draw(); }); } });
    if (anchor) {
      const li = rowByKey(anchor.key); const d = li ? li.getBoundingClientRect().top - anchor.top : 0;
      if (Math.abs(d) >= 0.5) scrollOwn(win, d);
    }
  };

  // ENS names for every wallet shown on the page being viewed (checked both ways, ens.mjs).
  // A lookup is in flight, settled (a verified name, or a confirmed "no name": ens.mjs caches
  // both) or failed. A failed lookup is not remembered as settled: it is asked again on the next
  // route visit (the failed set is cleared on hashchange), never in a loop within one visit.
  // The visit is captured when a lookup starts: a failure that arrives after the visitor moved on
  // (and maybe came back) marks nothing, so the current visit asks again.
  const inflightNames = new Set(); const failedNames = new Set(); let namesBusy = false; let ensMod = null;
  let visit = 0;
  const settled = (a) => Boolean(ensMod && ensMod.isSettled(a));
  async function namesOnPage() {
    if (namesBusy || !win.document || (!engaged && !ensMod)) return;
    const doc = win.document;
    const onPage = () => [...new Set(Array.from(doc.querySelectorAll?.('[data-wallet]') || []).map((e) => e.getAttribute('data-wallet')))];
    const want = onPage().filter((a) => isAddress(a) && !settled(a) && !inflightNames.has(a) && !failedNames.has(a));
    if (!want.length) return;
    namesBusy = true;
    try {
      ensMod = ensMod || await import('./ens.mjs');
      for (let i = 0; i < want.length; i += 24) {
        const batch = want.slice(i, i + 24).filter((a) => !settled(a));
        batch.forEach((a) => inflightNames.add(a));
        const startedIn = visit;
        let got = {};
        try { got = await ensMod.resolveNames(batch); } catch { /* every lookup in the batch failed */ }
        batch.forEach((a) => { inflightNames.delete(a); if (!settled(a) && visit === startedIn) failedNames.add(a); });
        // a build-time name that no longer checks out both ways is dropped
        for (const a of batch) if (settled(a) && !(got || {})[a] && state.names?.[a]) {
          delete state.names[a];
          for (const el of doc.querySelectorAll(`[data-wallet="${a}"]`)) el.textContent = walletLabel(a, state.names);
        }
        const fresh = Object.entries(got || {}).filter(([, n]) => typeof n === 'string');
        if (!fresh.length) continue;
        state.names = { ...(state.names || {}), ...Object.fromEntries(fresh) };
        for (const [a] of fresh) {
          const t = walletLabel(a, state.names);
          for (const el of doc.querySelectorAll(`[data-wallet="${a}"]`)) {
            if (el.textContent !== t) el.textContent = t;
          }
          // the page heading is this wallet: its browser tab title follows the verified name
          if (doc.querySelector?.(`h1[data-wallet="${a}"]`)) { try { doc.title = `${t} · appcaster`; } catch { /* no title */ } }
        }
      }
    } catch { /* names are optional: addresses stay shortened */ } finally { namesBusy = false; }
    if (onPage().some((a) => isAddress(a) && !settled(a) && !inflightNames.has(a) && !failedNames.has(a))) namesOnPage();
  }

  function resetLive() {
    epoch++; newerEvents = []; newerApps = {}; delete state.liveTo;
    liveStatus = null; liveTried = false;
  }
  // ---------- split data (scripts/split.mjs): every page reads only its own small file ----------
  let jobWallets = new Set();
  const pre = { home: null, app: {}, wallet: {}, jobs: {}, people: null, apps: null, pages: new Set(), pageMin: {}, flights: new Map(), failed: new Set() };
  state.pre = pre;
  let homeCount = 0;
  const addFile = (d) => {
    if (!d || !Array.isArray(d.events)) return;
    baseEvents = mergeEvents(baseEvents, d.events.filter((e) => e && (state.snapTo == null || (num(e.block) != null && num(e.block) <= state.snapTo))));
    if (d.media && typeof d.media === 'object') state.media = { ...d.media, ...state.media };
  };
  const getData = (rel) => {
    if (!pre.flights.has(rel)) {
      pre.failed.delete(rel);
      pre.flights.set(rel, getJson([`./data/${rel}`]).then((d) => {
        // a wallet group file is keyed by address: its entries carry the cutoff and are checked when read
        if (!d || (snapshot && !isWalletGroup(rel) && !sameCutoff(d, snapshot))) { pre.failed.add(rel); pre.flights.delete(rel); return null; }
        return d;
      }));
    }
    return pre.flights.get(rel);
  };
  const totalPages = () => num((pre.home || snapshot)?.pages) ?? 1;
  const nextHomePage = () => { let n = 1; while (pre.pages.has(n)) n++; return n < totalPages() ? n : null; };
  const homeFloor = () => {
    if (nextHomePage() == null) return null;
    let n = 0; while (pre.pages.has(n + 1)) n++;
    return pre.pageMin[n] ?? null;
  };
  const minBlock = (evs) => evs.reduce((m, e) => Math.min(m, num(e?.block) ?? m), Infinity);
  async function loadPage(n) {
    if (pre.pages.has(n)) return true;
    const d = await getData(`page/${n}.json`);
    if (!d) return false;
    pre.pages.add(n); pre.pageMin[n] = minBlock(d.events); addFile(d);
    rebuild(); if (ready) draw();
    return true;
  }
  function loadNextPage() { const n = nextHomePage(); return n == null ? Promise.resolve(false) : loadPage(n); }
  // the next older page an app or wallet still needs (listed in its own file), or null
  const olderOf = (view) => {
    // a wallet's view (also one app's history for that wallet) reads the wallet's own list of pages
    const d = view?.wallet ? pre.wallet[String(view.wallet).toLowerCase()] : view?.app ? pre.app[leadOf(state.apps, String(view.app).toLowerCase())] : null;
    return (d?.older || []).find((n) => !pre.pages.has(n)) ?? null;
  };
  state.olderOf = olderOf;
  state.loadOlder = (view) => { const n = olderOf(view); return n == null ? Promise.resolve(false) : loadPage(n); };
  const routeFile = () => {
    const hsh = String(win.location?.hash || '').toLowerCase();
    let m;
    if ((m = /^#\/app\/(0x[0-9a-f]{40})/.exec(hsh))) {
      const lead = leadOf(state.apps, m[1]);
      // an app launched after the build has no built file: its page is drawn from the live launch and events
      return { rel: `app/${lead}.json`, ready: Boolean(pre.app[lead]) || !state.apps[lead] || (catalogueLoaded && !catalogue[lead]) };
    }
    if ((m = /^#\/profile\/(0x[0-9a-f]{40})/.exec(hsh))) {
      // wallets are grouped by the first two hex characters after 0x: data/wallet/{xx}.json is an
      // object keyed by the full lowercase address, so a profile reads one group file
      const rel = walletGroup(m[1]);
      if (!pre.wallet[m[1]]) return { rel, ready: false };
      // a wallet the explorer lists jobs for: its jobs file too (the built tab and its count)
      if (jobWallets.has(m[1]) && !pre.jobs[m[1]]) return { rel: `jobs/${m[1]}.json`, ready: false };
      return { rel, ready: true };
    }
    if (/^#\/people/.test(hsh)) return { rel: 'people.json', ready: Boolean(pre.people) };
    if (/^#\/apps/.test(hsh)) return { rel: 'apps.json', ready: Boolean(pre.apps) };
    return { rel: 'home.json', ready: Boolean(pre.home) };
  };
  const routeBusy = new Set();
  async function loadRoute(rel) {
    if (routeBusy.has(rel) || pre.failed.has(rel)) return;
    routeBusy.add(rel);
    let d = await getData(rel).finally(() => routeBusy.delete(rel));
    let m;
    if (/^wallet\/[0-9a-f]{2}\.json$/.test(rel)) {
      // the group file holds every wallet of its group; the routed one is taken from it. A wallet with
      // nothing in the snapshot has no entry: its page shows what the live read finds
      // A group that could not be read, or a malformed entry for this wallet, is a load error (the route
      // stays not ready, the page offers "try again", which reads the group again), never an empty profile
      const who = /^#\/profile\/(0x[0-9a-f]{40})/.exec(String(win.location?.hash || '').toLowerCase())?.[1];
      const mine = Boolean(who && walletGroup(who) === rel);
      const fail = () => { pre.failed.add(rel); pre.flights.delete(rel); if (ready) draw(); };
      if (!d || typeof d !== 'object' || Array.isArray(d)) { fail(); return; }
      const own = mine ? d[who] : null;
      if (own != null && !(typeof own === 'object' && Array.isArray(own.events) && (!snapshot || sameCutoff(own, snapshot)))) { fail(); return; }
      pre.failed.delete(rel);
      if (mine) pre.wallet[who] = own || { stats: null, events: [], older: [] };
      if (!own) { if (ready) draw(); return; }
      d = own;
    } else if ((m = /^jobs\/(0x[0-9a-f]{40})\.json$/.exec(rel))) {
      pre.jobs[m[1]] = d || { jobs: [] }; pre.failed.delete(rel); if (ready) draw(); return;
    } else if (!d) { if (rel === 'home.json') { try { NOTES.built?.(null); } catch { /* no notes */ } } if (ready) draw(); return; }
    else if ((m = /^app\/(0x[0-9a-f]{40})\.json$/.exec(rel))) pre.app[m[1]] = d;
    else if (rel === 'people.json') pre.people = d;
    else if (rel === 'home.json') {
      // the build's notes come in this same file, so they are in place before its first rows are drawn
      try { NOTES.built?.(d.notes || null); } catch { /* notes are read from the chain */ }
      pre.home = d; pre.pages.add(0); pre.pageMin[0] = minBlock(d.events);
    }
    else if (rel === 'apps.json') pre.apps = d;
    if (d && !state.loaded) {
      // the first file read gives the snapshot's cutoff (every file of one build carries the same)
      snapshot = d; asOf = num(d.asOf) ?? snapshotTime(d, catalogue); state.snapTo = num(d.toBlock);
      // the visitor is shown the build's rows; newer ones wait behind "N new · show"
      if (!state.cut && state.snapTo != null) state.cut = { block: state.snapTo, time: asOf, swarmTime: state.swarmTop ?? null };
      state.loaded = true; state.historyReady = true; state.historyError = false;
    }
    if (d && d.plan && Array.isArray(d.events)) registerPlan(d.events, d.plan);
    addFile(d); rebuild();
    if (ready) draw();
  }
  // a link to an older transaction: data/tx/{xx}.json says which history page holds it
  const txAsked = new Map();
  state.findTx = (tx) => {
    const t = String(tx || '').toLowerCase();
    if (!/^0x[0-9a-f]{64}$/.test(t)) return Promise.resolve(false);
    if (!txAsked.has(t)) txAsked.set(t, getData(`tx/${t.slice(2, 4)}.json`).then(async (d) => {
      const n = num(d?.tx?.[t.slice(4, 16)]);
      if (n == null || n === 0 || pre.pages.has(n)) return false;
      return loadPage(n);
    }).catch(() => false));
    return txAsked.get(t);
  };
  // the rest of a people ranking (data/people/{period}/{n}.json), one page per "show 50 more" that needs it
  state.loadPeople = async (period) => {
    const have = (pre.peopleMore ||= {})[period] ||= [];
    const total = num(pre.people?.totals?.[period]) ?? 0;
    const size = num(pre.people?.pageSize) ?? 300;
    const n = Math.floor(((pre.people?.users?.[period]?.length ?? 0) + have.length) / size);
    if (!n || n * size >= total) return false;
    const before = have.length;
    const d = await getData(`people/${period}/${n}.json`);
    if (!Array.isArray(d?.users)) return false;
    // two quick clicks ask for the same page: only the first answer is added
    if (have.length === before) have.push(...d.users);
    return true;
  };
  state.retryRoute = () => { const need = routeFile(); if (need) { pre.failed.delete(need.rel); loadRoute(need.rel); } };
  // ---------- the live read's cursor and finds, kept in the browser (IndexedDB) ----------
  const liveKept = { swarm: { completed: {}, requests: {} }, results: {}, pending: {}, senders: { contracts: [], senders: {} }, media: {} };
  const snapKey = () => `${state.snapTo}:${String(snapshot?.blockHash || '').toLowerCase()}`;
  function keepLive() {
    idb(win, 'put', { key: snapKey(), liveTo: state.liveTo, swarmTo: state.swarmTo ?? null, events: newerEvents.slice(-5000), apps: newerApps, ...liveKept,
      // transaction lookups (sender and recipient), so a return visit does not ask the node again
      txInfo: state.txInfo instanceof Map ? [...state.txInfo].slice(-4000) : [], at: clock() });
  }
  // asked for at once, beside the page's files: opening the database is never in the way of the first rows
  const keptFlight = idb(win, 'get');
  async function restoreLive() {
    const kept = await keptFlight;
    if (!kept || kept.key !== snapKey() || num(kept.liveTo) == null || !Array.isArray(kept.events)) return false;
    newerEvents = mergeEvents(newerEvents, kept.events.filter((e) => e && num(e.block) != null && num(e.block) > state.snapTo));
    if (kept.apps && typeof kept.apps === 'object') newerApps = { ...kept.apps, ...newerApps };
    for (const k of ['swarm', 'results', 'pending', 'senders', 'media']) if (kept[k] && typeof kept[k] === 'object') liveKept[k] = kept[k];
    if (Array.isArray(kept.txInfo)) {
      if (!(state.txInfo instanceof Map)) state.txInfo = new Map();
      for (const e of kept.txInfo) if (Array.isArray(e) && /^0x[0-9a-f]{64}$/.test(e[0]) && e[1] && typeof e[1] === 'object' && !state.txInfo.has(e[0])) state.txInfo.set(e[0], e[1]);
    }
    state.pendingResults = { ...liveKept.pending };
    addSwarm(liveKept.swarm); addResults(liveKept.results); addSenders(liveKept.senders);
    state.media = { ...liveKept.media, ...state.media };
    if (num(kept.at) != null) state.newestAt = num(kept.at);
    state.liveTo = num(kept.liveTo); if (num(kept.swarmTo) != null) state.swarmTo = num(kept.swarmTo);
    rebuild();
    return true;
  }
  function refresh() {
    if (!inflight) inflight = doRefresh().finally(() => {
      inflight = null;
      if (refreshNeeded) { refreshNeeded = false; if (state.loaded) refresh(); }
    });
    return inflight;
  }
  // the first read of app events, for an empty-looking profile: 'reading', 'failed' (some or all of it), 'done' for good
  const eventsAre = (s) => { if (state.eventsRead !== 'done') state.eventsRead = s; };
  // "retry" on a profile whose app events could not be read: the live reader too, when its file did not load
  state.retryEvents = async () => {
    eventsAre('reading'); draw();
    if (typeof cur().live !== 'function') { try { await import('./live.mjs'); } catch { eventsAre('failed'); draw(); return; } }
    refresh();
  };
  async function doRefresh() {
    if (!catalogueLoaded) {
      const cat = await getJson(['./data/catalogue.json']);
      if (cat?.apps && typeof cat.apps === 'object') { catalogue = cat.apps; catalogueLoaded = true; state.media = { ...(cat.media || {}), ...state.media }; state.abiList = Object.keys(catalogue).filter((k) => catalogue[k]?.abi); }
      rebuild();
    }
    if (!state.loaded) { draw(); return; }
    const live = cur().live;
    if (typeof live !== 'function') { state.wait = null; eventsAre('failed'); draw(); return; }
    liveTried = true;
    const readEpoch = epoch;
    liveStatus = { state: 'loading', text: readingWords() };
    eventsAre('reading');
    updateStatus(); draw();
    try {
      // live.mjs writes its cursor/caches into its input. Commit its cursor only
      // on success, and only if the underlying snapshot has not changed meanwhile.
      if (!(state.txInfo instanceof Map)) state.txInfo = new Map(); // shared with the read, kept in IndexedDB
      const input = { ...state };
      // events, senders and deliveries as they are read: the newest day first, then the gap to the snapshot
      const current = () => { state.freshAt = clock(); state.newestAt = clock(); liveStatus = { state: 'live', text: '' }; };
      const take = (r) => {
        const evs = (Array.isArray(r?.events) ? r.events : []).filter((ev) => ev && (state.snapTo == null || (num(ev.block) != null && num(ev.block) > state.snapTo)));
        newerEvents = mergeEvents(newerEvents, evs);
        if (r?.swarm) addSwarm(r.swarm);
        if (r?.senders) addSenders(r.senders);
        rebuild();
      };
      const fresh = await live(input, { ...(engaged ? {} : { maxNames: 0 }),
        // every block is read: the page is up to date, whatever pictures, names and launches still take
        onHead: (r) => { if (readEpoch !== epoch) return; if (r.complete) current(); take(r); state.wait = r.complete ? null : 'gap'; draw(); },
        onRange: (r) => { if (readEpoch !== epoch) return; take(r); draw(); },
        onGap: (r) => { if (readEpoch !== epoch) return; if (!r.partial) current(); take(r); state.wait = null; draw(); },
        onEvents: (r) => { if (readEpoch !== epoch || r.partial) return; if (r.apps && typeof r.apps === 'object') newerApps = { ...newerApps, ...r.apps }; take(r); eventsAre('done'); draw(); } });
      if (readEpoch !== epoch) { refreshNeeded = true; return; }
      if (fresh?.apps && typeof fresh.apps === 'object') newerApps = { ...newerApps, ...fresh.apps };
      const events = Array.isArray(fresh?.events) ? fresh.events.filter((ev) => ev &&
        (state.snapTo == null || (num(ev.block) != null && num(ev.block) > state.snapTo))) : [];
      newerEvents = mergeEvents(newerEvents, events);
      if (fresh?.media && typeof fresh.media === 'object') { state.media = { ...state.media, ...fresh.media }; Object.assign(liveKept.media, fresh.media); }
      if (fresh?.names && typeof fresh.names === 'object') state.names = { ...(state.names || {}), ...fresh.names };
      if (fresh?.swarm) { addSwarm(fresh.swarm); Object.assign(liveKept.swarm.completed, fresh.swarm.completed || {}); Object.assign(liveKept.swarm.requests, fresh.swarm.requests || {}); }
      if (fresh?.results) { addResults(fresh.results); Object.assign(liveKept.results, fresh.results); }
      // result.json files that could not be read yet: kept with the events and asked again next time
      liveKept.pending = fresh?.pending && typeof fresh.pending === 'object' ? { ...fresh.pending } : {};
      state.pendingResults = { ...liveKept.pending };
      if (input.abiCache) state.abiCache = input.abiCache;
      if (fresh?.senders) { addSenders(fresh.senders); liveKept.senders.contracts = [...new Set([...liveKept.senders.contracts, ...(fresh.senders.contracts || [])])]; Object.assign(liveKept.senders.senders, fresh.senders.senders || {}); }
      if (input.swarmTo != null) state.swarmTo = input.swarmTo;
      if (input.txInfo) state.txInfo = input.txInfo;
      if (input.abis) state.abis = input.abis;
      if (input.blockTimes) state.blockTimes = input.blockTimes;
      const to = num(fresh?.toBlock) ?? num(input.liveTo);
      if (to != null) state.liveTo = to;
      liveStatus = fresh?.partial
        ? { state: 'error', text: 'some of the last days could not be read' }
        : { state: 'live', text: '' };
      state.wait = null;
      eventsAre(fresh?.partial ? 'failed' : 'done');
      if (!fresh?.partial) { state.freshAt = clock(); state.newestAt = clock(); }
      rebuild();
      // apps launched after the build: the live sites read before them are linked now
      relinkSites(state, null);
      keepLive();
    } catch {
      if (readEpoch !== epoch) { refreshNeeded = true; return; }
      state.wait = null;
      eventsAre('failed');
      liveStatus = { state: 'error', text: `the newest rows could not be read · ${oldWords()}` };
      rebuild();
    }
    draw();
  }
  state.retry = refresh;
  state.loadHistory = loadNextPage;
  // A picture that resolves after the feed was grouped can make consecutive items equal (same
  // app, sentence and full set of pictures): when the drawn grouping would change, redraw.
  // The redraw keeps every unaffected row's element (adoptRows), so focus and open toggles stay.
  let regroupTimer = null;
  const regroupSoon = () => {
    if (regroupTimer || typeof win.setTimeout !== 'function') return;
    regroupTimer = win.setTimeout(() => {
      regroupTimer = null;
      if (!ready) return;
      const lists = Array.from(root.querySelectorAll?.('ol.items') || []).filter((ol) => typeof ol.regroup === 'function');
      let changed = false;
      for (const ol of lists) { try { if (ol.regroup(state.media) !== ol.groupSig) { changed = true; break; } } catch { /* keep the drawn list */ } }
      if (changed) draw();
    }, 150);
  };
  // Keep the existing lazy picture renderer/loader; no metadata fetch blocks paint.
  if (!defaultLoader && win.document) {
    const loadLive = typeof win.appcaster?.loadLive === 'function' ? win.appcaster.loadLive : () => import('./live.mjs');
    setMintLoader(createMintLoader({
      concurrency: 3, Observer: win.IntersectionObserver,
      load: async (app, id) => {
        const mod = await loadLive();
        if (!mod || typeof mod.mintMedia !== 'function') return null;
        const f = typeof mod.timedFetch === 'function' ? mod.timedFetch(win.fetch?.bind(win) || globalThis.fetch, 20000) : undefined;
        let failed = false;
        const got = await mod.mintMedia(app, id, { fetch: f, onFail: () => { failed = true; } });
        const key = `mint:${String(app).toLowerCase()}:${id}`;
        // a read that failed is not cached as "no picture": the row keeps its frame now and the next visit reads again
        if (!got && failed) return { failed: true };
        if (got && typeof got === 'object') state.media[key] = got.src ? got : { ...got, resolved: true };
        else if (state.media[key] && typeof state.media[key] === 'object') state.media[key] = { ...state.media[key], resolved: true };
        else state.media[key] = { src: null, text: null, resolved: true };
        regroupSoon();
        return got;
      },
    }));
  }
  // an issue a row names whose token name is not in feed-tables.json (published since the build): its own
  // tokenURI is read once and the rows are drawn again with the number its name prints (feed.mjs printedIssue)
  let issueTimer = null;
  setIssueReader((app, id) => {
    if (!defaultLoader || typeof defaultLoader.get !== 'function') return;
    defaultLoader.get(app, id).then((got) => {
      if (issueFromName(got?.text) == null) return;
      issueMediaChanged(state.media);
      if (issueTimer || typeof win.setTimeout !== 'function') return;
      issueTimer = win.setTimeout(() => { issueTimer = null; if (ready) draw(); }, 150);
    }, () => {});
  });
  const hook = (name, onSet) => {
    const d = Object.getOwnPropertyDescriptor(ns, name);
    if (d && (!d.configurable || d.get || d.set)) return;
    let v = ns[name];
    Object.defineProperty(ns, name, { configurable: true, enumerable: true, get: () => v,
      set: (f) => { v = f; if (ready && typeof f === 'function') onSet(); } });
  };
  hook('route', draw);
  hook('live', () => { if (state.loaded && !liveTried) refresh(); });
  ns.state = state; ns.refresh = refresh; ns.renderHome = renderHome; ns.redraw = redraw; ns.namesSoon = () => namesOnPage();

  // The home page reads data/catalogue.json and data/home.json only (scripts/split.mjs); other
  // pages read their own file when they open. Nothing reads events.json any more.
  // the home page's own file is asked for at once, beside the catalogue; other pages read theirs
  // as soon as the catalogue says which app a contract belongs to
  // home.json carries the catalogue (written.json already laid over), so the home page reads that one file
  let cat = null;
  // every other page needs the catalogue, its own file and the page code: all are asked for now, side by side, so the
  // page is drawn once, when they are there (a chunk that fails here is asked again by the first draw)
  const direct = !isHome();
  const catFlight = direct ? getJson(['./data/catalogue.json']) : null;
  // an app link names its file (data/app/{address}.json); a helper contract's address has none, and its app's file is
  // read below, once the catalogue says which app that is
  const appLink = direct ? /^#\/app\/(0x[0-9a-f]{40})/.exec(String(win.location?.hash || '').toLowerCase())?.[1] : null;
  const appFlight = appLink ? getData(`app/${appLink}.json`) : null;
  const codeFlight = direct && typeof cur().route !== 'function' ? loadViews().catch(() => null) : null;
  if (!direct) {
    // the first draw waits for home.json only: its own first-screen site and swarm rows (swarmFirst) stand in
    // until data/swarm-feed.json is read
    const d0 = (await Promise.all([getData('home.json'), knownFlight]))[0];
    cat = d0?.catalogue || null;
    if (!Array.isArray(state.swarmRows) && Array.isArray(d0?.swarmFirst)) state.swarmRows = d0.swarmFirst;
  }
  else cat = (await Promise.all([catFlight, knownFlight]))[0];
  if (!cat) cat = await getJson(['./data/catalogue.json']);
  catalogueLoaded = Boolean(cat?.apps && typeof cat.apps === 'object' && !Array.isArray(cat.apps));
  catalogue = catalogueLoaded ? cat.apps : {};
  state.media = { ...(cat?.media || {}) };
  // the contracts whose event ABIs the live catch-up may read (data/abi/{addr}.json)
  state.abiList = Object.keys(catalogue).filter((k) => catalogue[k]?.abi);
  if (Array.isArray(cat?.jobWallets)) jobWallets = new Set(cat.jobWallets.map((w) => String(w).toLowerCase()));
  ordersCut = num(cat?.ordersTo);
  // only an app's own address has a file: with it read, nothing has to be worked out first to find the app
  const own = catalogueLoaded && await appFlight ? `app/${appLink}.json` : null;
  if (!own) rebuild();
  await Promise.all([loadRoute(own || routeFile().rel), codeFlight]);
  if (!state.loaded) await loadRoute('home.json');
  // loadRoute already rebuilt the feed from the file it read
  if (!state.loaded) { state.historyError = true; rebuild(); }
  state.history = Promise.resolve(state.loaded);
  // a return visit continues from the last block read (IndexedDB), before the first draw; then the top of the
  // feed holds placeholder rows until the newest day is read, unless what is kept is minutes old
  if (state.loaded) await Promise.race([restoreLive().catch(() => false), new Promise((r) => setTimeout(r, 600))]);
  // a snapshot under FRESH_SNAPSHOT old shows its newest rows at once and live rows slot in above them; an older one
  // keeps placeholder rows at the top until the newest blocks are read
  // no placeholder rows: the build's rows are drawn at once and newer ones wait behind "N new · show"
  updateStatus();
  ready = true;
  if (cur() !== ns) { const o = cur(); o.state = state; o.refresh = refresh; o.redraw = redraw; o.renderHome = renderHome; o.namesSoon = ns.namesSoon; }
  // an app link's first draw holds the rows of the first screen; the rest of the list follows in the next frame
  const short = Boolean(appLink) && !/[?&]tx=/.test(String(win.location?.hash || '')) && typeof win.requestAnimationFrame === 'function';
  if (short) state.firstRows = FIRST_ROWS;
  draw();
  if (short) win.requestAnimationFrame(() => win.setTimeout(() => { state.firstRows = null; draw(); }, 0));
  // Age the visible "x ago" labels in place (no redraw, focus untouched), every 15 s and
  // whenever the page becomes visible again.
  const tick = () => { state.now = clock(); updateTimes(root, state.now); updateStatus(); if (win.document) footStatus(win.document, state.status, refresh); };
  if (typeof win.setInterval === 'function') state.ticker = win.setInterval(tick, 15000);
  win.document?.addEventListener?.('visibilitychange', () => { if (win.document.visibilityState !== 'hidden') tick(); });
  win.addEventListener?.('pageshow', tick);
  win.addEventListener?.('focus', tick);
  setupSearch(win, () => state);
  setupPictures(win);
  // Jobs ordered from the swarm (Intake contract): only the profile pages and the people
  // page's "builders" use them; they never enter the home feed.
  // The bundled snapshot is shown as soon as it loads; newer blocks are then read in consecutive
  // windows from the block after its cutoff. state.ordersTo is always a contiguous cutoff:
  // 'reading' (catching up), 'paused' (window budget used), 'partial' (a read failed),
  // 'live' (read up to the chain head), 'error' (the snapshot itself failed).
  const fetchOpt = win.fetch ? { fetch: win.fetch.bind(win) } : {};
  let ordersMod = null; let ordersBusy = false;
  const ordersRedraw = () => { if (ready) draw(); };
  const catchUpOrders = async () => {
    if (ordersBusy || !ordersMod || !Array.isArray(state.ordersNew)) return;
    ordersBusy = true; state.ordersStatus = 'reading'; ordersRedraw();
    try {
      const r = await ordersMod.readSince(state.ordersTo, (fresh, to) => {
        if (fresh.length) state.ordersNew = ordersMod.distinctOrders([...state.ordersNew, ...fresh]);
        state.ordersTo = to;
        if (fresh.length) ordersRedraw();
      }, fetchOpt);
      state.ordersStatus = r.done ? 'live' : 'paused';
    } catch { state.ordersStatus = 'partial'; }
    ordersBusy = false; ordersRedraw();
  };
  const loadOrders = async () => {
    if (ordersBusy) return;
    // The snapshot's orders travel with each wallet's file (and the builders ranking with
    // people.json), so intake.json is never downloaded: only the orders newer than its cutoff are read.
    if (!Array.isArray(state.ordersNew)) {
      state.ordersStatus = 'loading';
      try {
        ordersMod = ordersMod || await import('./orders.mjs');
        if (!state.loaded) await state.history;
        const to = ordersCut;
        if (to == null) throw new Error('no order cutoff');
        state.ordersNew = []; state.ordersTo = to;
      } catch { state.ordersStatus = 'error'; ordersRedraw(); return; }
    }
    await catchUpOrders();
  };
  state.ordersRetry = () => { loadOrders(); };
  // a profile (its summary and its built tab give one number of jobs) and the builders ranking use orders; the read
  // starts once that page is drawn
  const needsOrders = () => /^#\/(profile\/0x[0-9a-fA-F]{40}|people\?(?:.*&)?who=builders)/.test(String(win.location?.hash || ''));
  if (needsOrders()) loadOrders();
  win.addEventListener?.('hashchange', () => { if (needsOrders() && !Array.isArray(state.ordersNew)) loadOrders(); });
  // Back returns to where you were: every history entry carries a key; its scroll place (the row at the top
  // and how far it is from the edge), the rows drawn and the filter are kept under it while the page is open
  const places = new Map(); let entry = null; let entries = 0;
  const nameEntry = () => {
    const k = win.history?.state?.appcaster;
    if (typeof k === 'string') { entry = k; return places.has(k); }
    entry = `${Date.now().toString(36)}-${++entries}`;
    try { win.history?.replaceState?.({ ...(win.history.state || {}), appcaster: entry }, ''); } catch { /* no history */ }
    return false;
  };
  const keyed = () => Array.from(root.querySelectorAll?.('li[data-key]') || []);
  const keepPlaceOf = () => {
    if (!entry) return;
    const row = keyed().find((li) => li.getBoundingClientRect?.().bottom > 0);
    places.set(entry, { y: win.scrollY || 0, key: row?.getAttribute('data-key') || null, off: row?.getBoundingClientRect?.().top ?? 0,
      homeShown, shown: cur().views?.shown?.() || null });
  };
  const goBackTo = (p) => {
    const row = p.key && p.y > 0 ? keyed().find((li) => li.getAttribute('data-key') === p.key) : null;
    win.scrollTo?.(0, row ? Math.max(0, (win.scrollY || 0) + row.getBoundingClientRect().top - p.off) : p.y);
  };
  try { if (win.history && 'scrollRestoration' in win.history) win.history.scrollRestoration = 'manual'; } catch { /* the browser keeps its own */ }
  nameEntry();
  win.addEventListener?.('hashchange', () => {
    try { NOTES.leave?.(); } catch { /* panels stay */ }
    keepPlaceOf(); // the page being left is still drawn and scrolled
    const back = nameEntry() ? places.get(entry) : null;
    if (filterNav) { filterNav = false; homeShown = STEP; draw(); return; }
    homeShown = back ? back.homeShown : STEP;
    cur().views?.setShown?.(back?.shown || null);
    failedNames.clear(); visit++; // a new route visit asks again for names that failed
    draw();
    if (back) {
      goBackTo(back);
      // pictures and page chunks can still move the rows: settle twice, unless the visitor scrolls
      let moved = false; const at = entry;
      for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) win.addEventListener?.(ev, () => { moved = true; }, { once: true, passive: true });
      for (const ms of [120, 450]) win.setTimeout?.(() => { if (!moved && at === entry) goBackTo(back); }, ms);
    } else win.scrollTo?.(0, 0);
    // A route change moves focus to the new page's heading (or <main>), so keyboard and
    // screen-reader users start at the top of what changed. Live redraws never move focus.
    try {
      const target = root.querySelector?.('h1') || root;
      if (target !== root) target.setAttribute('tabindex', '-1');
      target.focus?.({ preventScroll: true });
    } catch { /* no focus in this environment */ }
  });
  // The live catch-up starts after the first items are on screen, never before. A return visit
  // continues from the last block read (IndexedDB), so only newer blocks are read.
  await new Promise((r) => (typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(() => (win.setTimeout || setTimeout)(r, 0)) : setTimeout(r, 0)));
  // sites and other swarm work: after the first items are on screen, before the chain catch-up
  loadSwarmRows(state, draw, win.fetch?.bind(win) || globalThis.fetch).catch(() => {}).then(() => sourceAnswered('sites'));
  // new apps launched since the build: one read of the public launches list, after the first rows
  // then their activity: the event format from Sourcify (kept in IndexedDB), the logs and senders from the node
  readLiveApps(state.apps, win.fetch?.bind(win) || globalThis.fetch).then(async (n) => {
    if (!(n > 0)) return;
    draw();
    const f = win.fetch?.bind(win) || globalThis.fetch;
    const [{ rpcCall, DEFAULT_RPC }, { eventTopic }] = await Promise.all([import('./chain.mjs'), import('./codec/abi.mjs')]);
    const act = await readLiveActivity({ fetch: f, rpc: (m, p) => rpcCall(DEFAULT_RPC, m, p, f), store: abiStore(win), topicOf: eventTopic, now: clock() });
    if (act.length) draw();
  }).catch(() => {});
  picOpeners(root, win);
  // sidenotes: their own chunk, read from the chain after the first items are drawn
  notesBoot.then(() => NOTES.first).catch(() => {});
  // the live reader is its own chunk too, read after the first items are drawn
  if (typeof cur().live !== 'function') { try { await import('./live.mjs'); } catch { liveStatus = { state: 'error', text: `the newest rows could not be read · ${oldWords()}` }; eventsAre('failed'); updateStatus(); draw(); } }
  if (state.loaded && typeof cur().live === 'function') await refresh();
  else if (state.wait) { state.wait = null; draw(); }
  sourceAnswered('chain');
  return state;
}

if (typeof document !== 'undefined' && document.getElementById?.('home')) {
  document.getElementById('skip')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('home')?.focus();
  });
  start(document.getElementById('home'), window);
}
