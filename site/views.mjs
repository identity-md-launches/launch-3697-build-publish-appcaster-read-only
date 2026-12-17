// appcaster views: #/app/<contract>, #/profile/<address>, #/people.
// Registers window.appcaster.route(hash, root, state) -> true when it drew the page.
// Reuses home.mjs's feed item, labels and links so every page shows the same
// pictures and sentences. Read-only; chain text goes in as text nodes only.
//
// Attribution is the feed's: an event belongs to its recorded person (the first
// address field, or the recipient of a mint), else to its app. That person may be
// a contract, an app included. Counts are of visible events; launch announcements
// ("new app") are rows of a history but never counted as events.
//
// Long histories and rankings are paged in the hash, so every page is a deep link
// and only one page of rows is ever drawn:
//   #/app/<a>?page=N   #/people?page=N   #/profile/<p>?page=N   #/profile/<p>?app=<a>&page=N

import { receivedSet } from './home.mjs';
import { h, link, img, previewOf, statusBar, buildFeed, visibleEvents, appName, shortAddr, safeUrl, etherscanAddr, isAddress, isMint, num, replaceStatus, captureFocus, restoreFocus, STEP, appCard, timeText, txUrl, appIcon, cleanDesc, rankApps, filterChips, mintId, hasPicture, resultPic, swarmRequest, availableFilters, appGroups, leadOf, srcOf, MAKERS, isTradeEvent, countable, listedGroups, isListed, weekRows, weekCounts, weekPeople, previewSize } from './home.mjs';
import { walletName, NOTES, withNotePeople, swarmRowItem } from './feed.mjs';
import { launchTitle } from './names.mjs';
import { placePictures, sizedFigure } from './feed.mjs';
import { groupFeed, groupPlanned, fillList, moreButton, isWallet, legacyStart, adoptRows, sigTag, groupsSig } from './feed.mjs';

import { loadSites, sitesList, sitesState, retrySites, onSites } from './sites-store.mjs';
import { CONTRACT_BLOCK } from './contracts.mjs';
import { verdictOf, requestVerdicts, onVerdicts } from './wallets.mjs';

export const PAGE = 50; // rows of a history or ranking drawn at once
export const GROUP_ROWS = 5; // rows per app on a profile's overview
export const GROUP_PAGE = 20; // app groups per profile overview page

export const lc = (a) => String(a ?? '').toLowerCase();
const ADDR_LC = /^0x[0-9a-f]{40}$/;

function parseQuery(q) {
  const out = {};
  for (const part of String(q || '').split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    out[part.slice(0, i)] = part.slice(i + 1);
  }
  return out;
}

export function parseRoute(hash) {
  const raw = String(hash ?? '').replace(/^#/, '');
  const qi = raw.indexOf('?');
  const s = (qi >= 0 ? raw.slice(0, qi) : raw).replace(/\/+$/, '');
  const q = parseQuery(qi >= 0 ? raw.slice(qi + 1) : '');
  const pageNo = /^[1-9]\d{0,6}$/.test(q.page || '') ? Number(q.page) : 1;
  let m = s.match(/^\/app\/(0x[0-9a-fA-F]{40})$/);
  if (m) return { page: 'app', addr: m[1].toLowerCase(), pageNo, tx: /^0x[0-9a-fA-F]{64}$/.test(q.tx || '') ? q.tx.toLowerCase() : null };
  m = s.match(/^\/profile\/(0x[0-9a-fA-F]{40})$/);
  if (m) {
    const r = { page: 'profile', addr: m[1].toLowerCase(), pageNo };
    if (ADDR_LC.test(lc(q.app))) r.app = lc(q.app);
    r.view = q.view === 'apps' ? 'apps' : q.view === 'collected' ? 'collected' : q.view === 'built' || q.view === 'ordered' ? 'built' : 'latest';
    return r;
  }
  m = s.match(/^\/site\/([a-z0-9][a-z0-9.-]{0,120})$/);
  if (m) return { page: 'site', host: m[1] };
  if (s === '/apps') return { page: 'apps', sort: ['active', 'new', 'az'].includes(q.sort) ? q.sort : null, filter: ['site', 'all', 'sites'].includes(q.filter) ? q.filter : 'apps', period: PERIODS.some((p) => p.key === q.period) ? q.period : 'week', all: q.all === '1' };
  if (s === '/people') return { page: 'people', pageNo, period: PERIODS.some((p) => p.key === q.period) ? q.period : 'week', who: q.who === 'builders' ? 'builders' : 'users' };
  if (/^\/(app|profile)\//.test(s)) return { page: 'bad', what: s.startsWith('/app/') ? 'app' : 'wallet' };
  return null;
}

// The person an event is attributed to: the same one the feed links and names.
export function attributedPerson(ev) {
  return lc(isAddress(ev?.person) ? ev.person : ev?.app);
}
const personOf = attributedPerson;

// The maker of an app: the wallet that ordered the job that made it, read from the explorer
// (scripts/explorer.mjs: the job whose page lists the app's contract). No matching job: no maker.
export function makerOf(app) {
  if (!app || typeof app !== 'object') return null;
  return typeof app.madeBy === 'string' && ADDR_LC.test(app.madeBy) ? app.madeBy : null;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const newer = (c, e) => c.snapTo != null && (num(e?.block) ?? -1) > c.snapTo;
/** Build-time rows (apps as [app, n] pairs) back into the shape the renderers use. */
const fromPre = (rows) => (rows || []).map((r) => ({ ...r, apps: new Map(r.apps || []) }));

export function ctx(state) {
  const s = state && typeof state === 'object' ? state : {};
  return {
    state: s,
    apps: s.apps && typeof s.apps === 'object' ? s.apps : {},
    events: Array.isArray(s.events) ? s.events : [],
    media: s.media && typeof s.media === 'object' ? s.media : {},
    names: s.names && typeof s.names === 'object' ? s.names : null,
    now: s.now ?? Math.floor(Date.now() / 1000),
    status: s.status,
    retry: typeof s.retry === 'function' ? s.retry : null,
    orders: Array.isArray(s.orders) ? s.orders : null, // null while the Intake read is under way
    ordersNew: Array.isArray(s.ordersNew) ? s.ordersNew : null, // orders read after the snapshot's cutoff
    orderContracts: s.orderContracts instanceof Set ? s.orderContracts : new Set(),
    orderPayers: s.orderPayers instanceof Set ? s.orderPayers : new Set(), // classified with the Intake snapshot
    ordersStatus: s.ordersStatus || null, // loading | reading | paused | partial | live | error
    ordersTo: num(s.ordersTo),
    ordersRetry: typeof s.ordersRetry === 'function' ? s.ordersRetry : null,
    // split data (scripts/split.mjs): counts and rankings worked out at build time for this page
    pre: s.pre && typeof s.pre === 'object' ? s.pre : null,
    snapTo: num(s.snapTo),
    olderOf: typeof s.olderOf === 'function' ? s.olderOf : null,
    loadOlder: typeof s.loadOlder === 'function' ? s.loadOlder : null,
  };
}

// ---------- which addresses may be ranked as wallets ----------
// Addresses in the snapshot (up to CONTRACT_BLOCK) were classified by scripts/contracts.mjs and
// Intake payers by scripts/intake.mjs; both lists of contracts are excluded. An address first
// seen after them is checked live (wallets.mjs) and left out until it is known to be a wallet.
const checkedCache = new WeakMap();
function snapshotChecked(events) {
  let set = checkedCache.get(events);
  if (set) return set;
  set = new Set();
  const add = (x) => { if (typeof x === 'string' && /^0x[0-9a-fA-F]{40}$/.test(x)) set.add(x.toLowerCase()); };
  for (const e of events) {
    const b = num(e?.block);
    if (b == null || b > CONTRACT_BLOCK) continue;
    add(e.person);
    for (const v of Object.values(e.args || {})) for (const x of (Array.isArray(v) ? v : [v])) add(x);
  }
  checkedCache.set(events, set);
  return set;
}
onVerdicts(() => redrawSoon());
/** A filter for one ranking: true for a known wallet; unknown first-seen addresses are asked about. */
export function rankableWallets(c) {
  const checked = snapshotChecked(Array.isArray(c.events) ? c.events : []);
  const contracts = c.orderContracts instanceof Set ? c.orderContracts : new Set();
  const payers = c.orderPayers instanceof Set ? c.orderPayers : new Set();
  const unknown = new Set();
  const ok = (who) => {
    if (!isWallet(c.apps, who) || contracts.has(who)) return false;
    if (checked.has(who) || payers.has(who)) return true;
    const v = verdictOf(who);
    if (v == null) unknown.add(who);
    return v === 'wallet';
  };
  ok.flush = () => { if (unknown.size) requestVerdicts([...unknown]); };
  /** How many addresses this ranking needed are still unknown (checking, or asked again soon). */
  ok.checking = () => unknown.size;
  return ok;
}

// One page of `total` rows: {pageNo (clamped), pages, start, end}.
export function pageOf(total, pageNo, size = PAGE) {
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, num(pageNo) ?? 1), pages);
  const start = (p - 1) * size;
  return { pageNo: p, pages, start, end: Math.min(total, start + size), total };
}

export function pageHref(base, query, p) {
  const parts = [...query];
  if (p > 1) parts.push(`page=${p}`);
  return parts.length ? `${base}?${parts.join('&')}` : base;
}

// Navigation between pages; null when everything fits on one.
// labels: [first, previous, next, last]
export function pager(doc, pg, base, query = [], labels = ['newest', '← newer', 'older →', 'oldest'], noun = 'rows') {
  if (pg.pages <= 1) return null;
  const go = (p, text, rel) => (p >= 1 && p <= pg.pages && p !== pg.pageNo
    ? h(doc, 'a', { href: pageHref(base, query, p), class: 'btn', rel }, text)
    : h(doc, 'span', { class: 'btn off', 'aria-disabled': 'true' }, text));
  return h(doc, 'nav', { class: 'pager links', 'aria-label': 'pages' },
    go(1, labels[0]),
    go(pg.pageNo - 1, labels[1], 'prev'),
    h(doc, 'span', { class: 'label' }, `${noun} ${pg.start + 1}–${pg.end} of ${pg.total} · page ${pg.pageNo} of ${pg.pages}`),
    go(pg.pageNo + 1, labels[2], 'next'),
    go(pg.pages, labels[3]));
}

// How many rows each list shows; "show 50 more" raises it until the route changes.
export const shownBy = new Map();
export function shownFor(key) { return shownBy.get(key) ?? STEP; }
/** How far each list was opened, kept with a history entry (home.mjs) and put back on "back"; null starts again. */
const shownNow = () => [...shownBy];
function setShown(list) { shownBy.clear(); for (const [k, n] of list || []) shownBy.set(k, n); }
export function redrawSoon() { try { globalThis.appcaster?.redraw?.(); } catch { /* next background read redraws */ } }

// Grouped feed rows (one per transaction), the first `shown`, plus "show 50 more".
// A legacy "?page=N" link (50 ungrouped rows a page) starts at the group holding that old
// page's first row, with a link back to the newest; "show 50 more" continues from there.
/** Feed groups that pass an app-page filter: people, swarm, or with pictures (shown or still being read). */
export function byFilter(groups, filter, media) {
  if (filter === 'people') return groups.filter((g) => g.who === 'person');
  if (filter === 'swarm') return groups.filter((g) => g.who === 'swarm');
  if (filter === 'pictures') return groups.filter((g) => hasPicture(g, media));
  return groups;
}
/** How many of `rows` a first draw holds: `k`, and the rest of a folded run it ends in (its button counts them); all without `k`. */
export function firstCut(rows, k) {
  if (!(k > 0) || k >= rows.length) return rows.length;
  const grey = (r) => r.kind === 'tx' && !r.said;
  while (k < rows.length && grey(rows[k]) && grey(rows[k - 1]) && rows[k].app === rows[k - 1].app) k++;
  return k;
}
export function itemsList(doc, items, c, emptyText, key, pageNo = 1, base = null, merge = false, view = null, filter = null) {
  // merge: several people doing the same thing show once (home and app pages; never a profile)
  let groups = merge ? groupPlanned(groupFeed(items, c.apps), c.apps) : groupFeed(items, c.apps);
  groups = byFilter(groups, filter, c.media);
  const n = shownFor(key);
  // the next older history page this app or wallet still needs (asked before the empty check: a
  // wallet whose group file kept none of its events still has them on its listed history pages)
  const hasOlder = Boolean(view && c.olderOf && c.olderOf(view) != null);
  const olderButton = () => h(doc, 'div', { class: 'more-row' }, (() => { const b = h(doc, 'button', { type: 'button', class: 'show-more' }, 'show older'); b.addEventListener?.('click', () => { shownBy.set(key, n + STEP); c.loadOlder(view); }); return b; })());
  if (!groups.length) return hasOlder ? [h(doc, 'p', { class: 'empty' }, 'older activity not loaded yet'), olderButton()] : [h(doc, 'p', { class: 'empty' }, emptyText)];
  const start = legacyStart(items, groups, pageNo);
  const slice = groups.slice(start, start + n);
  if (merge) placePictures(slice, groups, c.media);
  const ol = fillList(doc, h(doc, 'ol', { class: 'items' }), slice.slice(0, firstCut(slice, c.state?.firstRows)), c.apps, c.media, c.names, c.now, { view });
  if (merge) {
    // A lazy picture can make two neighbours equal: home.mjs asks regroup() after each one
    // resolves and redraws when the grouping changed (place() keeps the unaffected rows).
    ol.groupSig = groupsSig(groups);
    ol.regroup = (media) => groupsSig(byFilter(merge ? groupPlanned(groupFeed(items, c.apps), c.apps) : groupFeed(items, c.apps), filter, media));
  }
  const back = start > 0 && base ? h(doc, 'p', { class: 'quiet pad older' }, `older items from page ${pageNo} of the old list · `, link(doc, base, 'back to newest', 'q')) : null;
  // a page's very first draw (home.mjs start): the first screen's rows; the whole list is drawn in the next frame
  if (firstCut(slice, c.state?.firstRows) < slice.length) return [back, ol];
  const left = groups.length - start - n;
  // the loaded rows ran out: the next older page this app or wallet needs, fetched on this click
  const older = left <= 0 && hasOlder ? olderButton() : null;
  return [back, ol, older || moreButton(doc, left, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); })];
}

export function page(doc, c, cls, label, ...parts) {
  const sec = h(doc, 'section', { class: `feed view ${cls}`, 'aria-label': label });
  for (const p of parts.flat()) if (p) sec.appendChild(p);
  sec.viewSig = viewSig(sec); // before the status line goes in: it is not content
  const bar = statusBar(doc, c.status, c.retry);
  if (bar) {
    if (typeof sec.insertBefore === 'function') sec.insertBefore(bar, sec.firstChild || null);
    else sec.replaceChildren(bar, ...Array.from(sec.childNodes || []));
  }
  sec.viewBar = bar;
  return sec;
}

/** A page with a right column (the apps and sites lists, profiles): the reading column on the left, `side` on the right. */
export function pageSide(doc, c, cls, label, side, ...parts) {
  const main = h(doc, 'div', { class: 'col-main' });
  for (const p of parts.flat()) if (p) main.appendChild(p);
  const sec = h(doc, 'section', { class: `feed view ${cls} with-side`, 'aria-label': label }, main, side || null);
  sec.viewSig = viewSig(sec);
  const bar = statusBar(doc, c.status, c.retry);
  if (bar) main.insertBefore(bar, main.firstChild || null);
  sec.viewBar = bar;
  return sec;
}

// What a page shows, read from the freshly built elements: tags, attributes and text,
// without the status line and without "x ago" text (that ages in place, updateTimes).
// Taken before anything loads lazily, so two builds of the same content compare equal.
export function viewSig(node) {
  const out = [];
  sigParts(node, out);
  return out.join('');
}
// one traversal into one array, joined once by viewSig (a join per level made the signature quadratic)
function sigParts(node, out) {
  for (const k of node.childNodes || []) {
    if (k == null) continue;
    if (k.tagName === undefined) { out.push(`"${k.data ?? k.textContent ?? ''}`); continue; }
    out.push(sigTag(k));
    // a feed row was read once already, when fillList built it
    if (k.rowSig !== undefined) out.push(k.rowSig);
    else if (k.getAttribute?.('data-time') == null) sigParts(k, out);
    out.push('>');
  }
}

// Put a page into root. A background read that changes nothing the page shows keeps the
// drawn page (focus, open "more" toggles, loaded pictures) and swaps only its status
// line, as Home does. Otherwise the new page goes in and focus returns to the same
// control in the same feed row, if one had it.
export function place(root, sec) {
  const kids = Array.from(root.childNodes || []);
  const old = kids.length === 1 ? kids[0] : null;
  if (old && old !== sec && old.viewSig !== undefined && old.viewSig === sec.viewSig && old.className === sec.className &&
      old.getAttribute?.('aria-label') === sec.getAttribute?.('aria-label')) {
    replaceStatus(old, sec.viewBar || null);
    old.viewBar = sec.viewBar || null;
    return old;
  }
  const was = captureFocus(root);
  // the same page redrawn: rows that did not change stay (pictures, open disclosures)
  if (old && old !== sec && old.className === sec.className && old.getAttribute?.('aria-label') === sec.getAttribute?.('aria-label')) adoptRows(old, sec);
  root.replaceChildren(sec);
  restoreFocus(root, was, sec);
  return sec;
}

export function setTitle(doc, t) { try { if ('title' in doc) doc.title = `${t} · appcaster`; } catch { /* no title */ } }

// ---------- app ----------

// An app's history: its launch row plus its visible events, newest first.
export function appData(state, addr) {
  const c = ctx(state);
  const a = lc(addr);
  const app = c.apps[a] || null;
  const own = c.events.filter((e) => lc(e?.app) === a);
  // one app per launch: every contract of the folded app (all its launches) is in its history
  const group = appGroups(c.apps).find((g) => g.lead === a);
  const launch = app ? Object.fromEntries((group ? group.contracts : [a]).map((k) => [k, c.apps[k]]).filter(([, v]) => v)) : {};
  const feed = buildFeed(launch, own);
  const events = feed.filter((i) => i.kind === 'event');
  const people = new Set(events.map(personOf).filter((p) => isWallet(c.apps, p)));
  const p = c.pre?.app?.[a]?.stats;
  const wr = weekRows(c.state); // the one "this week" count
  if (p) {
    // counts from the build (every event of the app), plus what the live read added since
    const fresh = events.filter((e) => newer(c, e));
    return { app, feed, events: p.events + fresh.length, launches: feed.length - events.length, contracts: group ? group.contracts : [a],
      mints: p.mints + fresh.filter(isMint).length, people: p.people, week: wr ? wr.filter((r) => r.app === a).length : p.week + fresh.filter((e) => !isTradeEvent(e, c.apps)).length, // plain trades never count
      maker: makerOf(app) || (group ? group.contracts.map((k) => makerOf(c.apps[k])).find(Boolean) : null) || null };
  }
  return {
    app, feed, events: events.length, launches: feed.length - events.length, contracts: group ? group.contracts : [a],
    mints: events.filter(isMint).length, people: people.size, maker: makerOf(app) || (group ? group.contracts.map((k) => makerOf(c.apps[k])).find(Boolean) : null) || null,
  };
}

const appFilter = new Map(); // app -> chosen feed filter, kept across redraws
export const APP_FILTERS = [
  { key: 'all', label: 'everything' }, { key: 'people', label: 'people' },
  { key: 'swarm', label: 'sites & swarm' }, { key: 'pictures', label: 'with pictures' },
];
export const WEEK_S = 7 * 24 * 3600;
const HIDDEN_EV = ['Approval', 'ApprovalForAll', 'Transfer', 'BatchMetadataUpdate', 'MetadataUpdate'];

const PREP = new Set(['on', 'in', 'of', 'at', 'from', 'to', 'for', 'with', 'through', 'into', 'after', 'by', 'about']);
const DET = new Set(['a', 'an', 'the', 'its', 'their', 'his', 'her', 'this', 'that']);
const VALUE = new Set(['symbol', 'guess', 'quantity', 'word', 'text', 'wish', 'plies']); // values, not things counted
const PARTICLE = new Set(['out', 'up', 'off', 'back', 'down']); // "paid out day {day}" -> "paid out a day"
const article = (w) => (/^(?:[aeiou]|hour)/i.test(w) ? 'an' : 'a');
/** A written template as a form for "what people do here": no actor, no app, no values, no ellipses. */
export function formText(t) {
  const s = String(t ?? '')
    .replace(/^\s*\{app\}\s*:?\s*/, '')                       // "{app} started …", "{app}: a rebuild …"
    .replace(/\bthe\s+\{app\}\s+(?=[a-z])/g, 'the ')          // "through the {app} pool" -> "through the pool"
    .replace(/\s*\b(?:on|in|of|at|from|to|for|with|through|into)?\s*(?:the\s+)?\{app\}/g, '')
    .replace(/^\s*\{\w+\}\s+/, '')                            // the actor: a form names nobody
    .replace(/\s*:.*$/, '')                                    // ": {wish}", ": the swarm is painting it"
    .replace(/\s*[“"]\{\w+\}[”"]/g, '')                        // the word “{word}”
    .replace(/#\{/g, '{');
  const tok = s.split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < tok.length; i++) {
    const m = /^\{(\w+)\}$/.exec(tok[i]);
    if (!m) { out.push(tok[i]); continue; }
    const prev = out[out.length - 1];
    if (prev && PREP.has(prev.toLowerCase())) {              // "to {subscriber}", "after {plies} moves", "of #{id}"
      out.pop();
      if (tok[i + 1] && !PREP.has(tok[i + 1].toLowerCase()) && !/^\{/.test(tok[i + 1])) i++;
      continue;
    }
    if (!prev || VALUE.has(m[1]) || /ed$/i.test(prev)) continue; // "guessed {guess}", "forged #{id}"
    let at = out.length - 1;                                   // start of the noun phrase: "Keel Note", "burn job"
    while (at > 0 && (/^[A-Z]/.test(out[at - 1]) || (at === 2 && !PARTICLE.has(out[1].toLowerCase()))) && !DET.has(out[at - 1].toLowerCase()) && !PREP.has(out[at - 1].toLowerCase())) at--;
    if (!DET.has((out[at - 1] || '').toLowerCase())) out.splice(at, 0, article(out[at]));
  }
  while (out.length && PREP.has(out[out.length - 1].toLowerCase())) out.pop();
  return out.join(' ').replace(/\s+([,.])/g, '$1').trim();
}

/** Each written sentence form of an app (its event templates) with its count this week. */
export function sentenceForms(c, addr, feed) {
  const tplOf = (e) => c.apps[srcOf(e)]?.templates?.[e.event] || null;
  const tpl = {};
  const counts = new Map();
  const written = new Set(feed.filter((e) => e.kind === 'event' && !isMint(e) && tplOf(e)).map((e) => lc(e.tx)));
  for (const e of feed) {
    if (e.kind !== 'event' || (num(e.time) ?? 0) < c.now - WEEK_S) continue;
    if (isTradeEvent(e, c.apps)) continue; // a plain token trade is not counted in "N this week"
    if (isMint(e) && written.has(lc(e.tx))) continue; // "opened a door and took its picture" already says it
    const key = isMint(e) ? '#mint' : `${srcOf(e)}:${e.event}`;
    if (!isMint(e)) { if (!tplOf(e)) continue; tpl[key] = tplOf(e); }
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  // Two events can share one form ("made a wish"): one row, counts summed.
  const merged = new Map();
  for (const [ev, n] of counts) {
    const text = ev === '#mint' ? 'minted a token' : formText(tpl[ev]);
    if (!text) continue;
    const row = merged.get(text);
    if (row) row.n += n; else merged.set(text, { ev, n, text });
  }
  return [...merged.values()].sort((x, y) => y.n - x.n).slice(0, 8);
}

export const appTab = new Map(); // app -> 'activity' | 'notes'
/** Two or more tabs as pressed buttons ("activity", "notes · 12"); onPick(key) redraws. */
export function noteTabs(doc, list, on, onPick) {
  return h(doc, 'div', { class: 'tabs view-tabs', role: 'group', 'aria-label': 'what to show' }, ...list.map(([k, words]) => {
    const b = h(doc, 'button', { type: 'button', class: `tab${k === on ? ' on' : ''}`, 'aria-pressed': String(k === on), 'data-focus': `notes-tab:${k}` }, words);
    // the redraw replaces the button and its count: restoreFocus finds it again by its data-focus key
    b.addEventListener?.('click', () => onPick(k));
    return b;
  }));
}
export function renderApp(root, state, addr0, pageNo = 1, tx = null) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  const addr = leadOf(c.apps, addr0); // one app per launch: a helper contract opens its app's page
  const app = c.apps[addr];
  if (!app) {
    setTitle(doc, shortAddr(addr));
    place(root, page(doc, c, 'app-view', 'app',
      h(doc, 'div', { class: 'head' },
        h(doc, 'h1', { class: 'title' }, shortAddr(addr)),
        h(doc, 'p', { class: 'line' }, 'not an imd app in this snapshot.'),
        h(doc, 'div', { class: 'links' },
          link(doc, etherscanAddr(addr), 'contract', 'btn', true),
          link(doc, `#/profile/${addr}`, 'its events', 'btn'),
          link(doc, '#/', 'home', 'btn')))));
    return { found: false };
  }
  const name = launchTitle(c.apps, addr, appGroups(c.apps).find((g) => g.lead === addr)?.launchNumber ?? app.launchNumber);
  setTitle(doc, name);
  const d = appData(state, addr);
  // a picture's thumbnail opens its item: draw enough rows to include it, then scroll to it
  if (tx) {
    const at = groupPlanned(groupFeed(d.feed, c.apps), c.apps).findIndex((g) => (g.sources || []).some((s) => lc(s.tx) === tx) || lc(g.tx) === tx);
    const key0 = `app:${addr}:${pageNo}:all`;
    // an older transaction: its history page (data/tx/{xx}.json says which) is read, then this redraws
    if (at < 0 && typeof state.findTx === 'function') state.findTx(tx).then((got) => { if (got) redrawSoon(); });
    if (at >= shownFor(key0)) shownBy.set(key0, Math.ceil((at + 1) / STEP) * STEP);
    appFilter.set(addr, 'all');
    globalThis.setTimeout?.(() => {
      const li = root.querySelector?.(`li[data-tx="${tx}"]`);
      if (li) { li.scrollIntoView?.({ block: 'start' }); li.classList?.add('flash'); li.setAttribute('tabindex', '-1'); li.focus?.({ preventScroll: true }); }
    }, 60);
  }
  const shotOf = d.contracts.find((x) => previewOf(x, c.apps[x], c.media));
  const src = shotOf ? previewOf(shotOf, c.apps[shotOf], c.media) : null;
  const site = safeUrl(app.siteUrl) || d.contracts.map((x) => safeUrl(c.apps[x]?.siteUrl)).find(Boolean) || null;
  // the data files leave out a repository address that follows the launch's own number and slug
  const source = safeUrl(app.sourceRepoUrl) || (num(app.launchNumber) != null && /^[a-z0-9-]+$/.test(String(app.launchSlug || ''))
    ? `https://github.com/identity-md-launches/launch-${num(app.launchNumber)}-${app.launchSlug}` : null);
  const line = cleanDesc(app.description, name, app.name, app.launchSlug);
  const week = d.week ?? d.feed.filter((e) => e.kind === 'event' && (num(e.time) ?? 0) >= c.now - WEEK_S && !isTradeEvent(e, c.apps)).length;
  // the Sidenotes app: every Note log is an event, and the wallet that wrote a note, reply, like or hide is one of its wallets
  const sideNotes = Boolean(NOTES.ready && NOTES.isSidenotes(addr) && NOTES.people);
  const facts = [
    plural(d.events + (NOTES.ready && NOTES.isSidenotes(addr) ? NOTES.events() : 0), 'event'),
    week ? `${week} this week` : null,
    d.mints ? plural(d.mints, 'mint') : null,
    plural(d.people + (sideNotes ? NOTES.people().length : 0), 'wallet'),
  ].filter(Boolean).join(' · ');
  const head = h(doc, 'div', { class: 'head app-head' },
    src ? sizedFigure(doc, 'shot-lg', img(doc, src, `screenshot of ${name}`), ...previewSize(shotOf, c.apps[shotOf], c.media))
      : h(doc, 'div', { class: 'shot-lg shot-icon', 'aria-hidden': 'true' }, appIcon(doc, c.apps, addr, 'mark-xl')),
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title nm' }, appIcon(doc, c.apps, addr, 'mark mark-lg'), h(doc, 'span', null, name)),
      line ? h(doc, 'p', { class: 'line' }, line) : null,
      h(doc, 'p', { class: 'label counts' }, facts),
      h(doc, 'div', { class: 'links' },
        site ? link(doc, site, 'open site', 'btn primary', true) : null,
        link(doc, etherscanAddr(addr), 'contract', 'btn', true),
        source ? link(doc, source, 'source', 'btn', true) : null)));
  void txUrl;
  // only the filters that would show something; one that empties (a picture read as text) falls back
  const grouped = d.events ? groupPlanned(groupFeed(d.feed, c.apps), c.apps) : [];
  const offered = availableFilters(APP_FILTERS, grouped, (g, k) => byFilter([g], k, c.media).length > 0);
  const filter = offered.some((f) => f.key === appFilter.get(addr)) ? appFilter.get(addr) : 'all';
  const chips = offered.length > 1 ? filterChips(doc, offered, filter, (k) => { appFilter.set(addr, k); redrawSoon(); }, 'feed filter') : null;
  // tabs: "activity" and "notes · 12" (the app's notes and everything under it: tokens, site, swarm jobs, transactions)
  const subject = NOTES.ready ? NOTES.appSubject(addr) : null;
  const tab = subject && appTab.get(addr) === 'notes' ? 'notes' : 'activity';
  // one transition for every way between the tabs (a tab press, Escape in the notes tab's empty box): the settled
  // hide-list answers apply, the notes panel closes, then the page is drawn again, so both tabs and "notes · N" agree
  const toTab = (k) => { if (k !== tab) NOTES.settleAll?.(); if (tab === 'notes' && k !== 'notes') NOTES.closePanel?.(subject); if (k === 'notes' && tab !== 'notes') NOTES.openPanel?.(subject); appTab.set(addr, k); redrawSoon(); };
  const tabs = subject ? noteTabs(doc, [['activity', 'activity'], ['notes', `notes · ${(NOTES.panelCount || NOTES.count)(subject)}`]], tab, toTab) : h(doc, 'h2', { class: 'section-title' }, 'feed');
  // the Sidenotes app's own activity is its notes
  const own = NOTES.ready && NOTES.isSidenotes(addr) ? NOTES.groups() : null;
  // an app found live since the build: its activity read live (site/live-apps.mjs), newest first, under its feed
  const liveAct = app.liveFound ? (c.state.swarmRows || []).filter((r) => r && lc(r.la) === addr && (r.k === 'act' || r.k === 'txs')).sort((x, y) => y.t - x.t) : [];
  const liveList = liveAct.length ? h(doc, 'ol', { class: 'items live-acts' }, ...liveAct.map((r) => swarmRowItem(doc, r, c.names, c.now, c.apps))) : null;
  const main = tab === 'notes' ? h(doc, 'div', { class: 'col-main' }, tabs, NOTES.panel(doc, subject, 'just the app', () => toTab('activity')))
    : own ? h(doc, 'div', { class: 'col-main' }, tabs, own.length ? fillList(doc, h(doc, 'ol', { class: 'items' }), own, c.apps, c.media, c.names, c.now, { view: { app: addr } }) : h(doc, 'p', { class: 'empty' }, NOTES.empty()))
    : h(doc, 'div', { class: 'col-main' },
    tabs, chips,
    liveList,
    ...itemsList(doc, d.feed, c, d.events ? 'nothing like that here yet' : 'no activity yet', `app:${addr}:${pageNo}:${filter}`, pageNo, `#/app/${addr}`, true, { app: addr }, filter).filter(Boolean),
    // an unused app says so, under its launch announcement
    !d.events && d.feed.length && !liveList ? h(doc, 'p', { class: 'empty' }, 'no activity yet') : null);
  const side = h(doc, 'aside', { class: 'col-side', 'aria-label': `more about ${name}` });
  // the loaded events hold the whole week: counted from them (live ones too); else the build's counts
  const loadedWeek = d.feed.filter((e) => e.kind === 'event' && (num(e.time) ?? 0) >= c.now - WEEK_S && !isTradeEvent(e, c.apps)).length;
  const forms = Array.isArray(c.pre?.app?.[addr]?.forms) && loadedWeek < week ? c.pre.app[addr].forms : sentenceForms(c, addr, d.feed);
  if (forms.length) side.appendChild(h(doc, 'section', { class: 'box', 'aria-labelledby': 'what-h' },
    h(doc, 'h2', { class: 'box-title', id: 'what-h' }, 'what people do here'),
    h(doc, 'ul', { class: 'top-list' }, ...forms.map((f) => h(doc, 'li', { class: 'top-row' },
      h(doc, 'span', { class: 'form' }, f.text), h(doc, 'span', { class: 'count label' }, `${f.n} this week`))))));
  // top users get the full width (one line per person at 1280), under the feed and the side column
  // (below the first screen: the page's very first draw leaves them to the next frame, with the rest of the rows)
  const top = c.state.firstRows ? null : d.people || (sideNotes && NOTES.people().length) ? topUsersBox(doc, c, addr, d.feed) : null;
  const pics = []; const seen = new Set();
  for (const e of d.feed) {
    if (pics.length >= 9) break;
    // a swarm job's result picture (a painted door) counts as made here too
    const r = e.kind === 'event' && swarmRequest(e.tx) ? resultPic(e.tx) : null;
    if (r && !seen.has(r.src)) {
      seen.add(r.src);
      pics.push(h(doc, 'li', null, h(doc, 'a', { href: `#/app/${addr}?tx=${lc(e.tx)}`, class: 'thumb', 'aria-label': `${r.name} the swarm made for ${name}, in the feed` }, img(doc, r.src, ''))));
      continue;
    }
    if (e.kind !== 'event' || !isMint(e)) continue;
    const m = c.media[`mint:${srcOf(e)}:${mintId(e)}`];
    const u = m && typeof m.src === 'string' ? safeUrl(m.src, { relative: true }) : null;
    if (!u || seen.has(u)) continue;
    seen.add(u);
    // a click opens that item: the transaction that made it
    pics.push(h(doc, 'li', null, h(doc, 'a', { href: `#/app/${addr}?tx=${lc(e.tx)}`, class: 'thumb', 'aria-label': `${name} #${mintId(e)}, in the feed` }, img(doc, u, ''))));
  }
  if (pics.length) side.appendChild(h(doc, 'section', { class: 'box', 'aria-labelledby': 'pics-h' },
    h(doc, 'h2', { class: 'box-title', id: 'pics-h' }, 'pictures made here'), h(doc, 'ul', { class: 'thumbs' }, ...pics)));
  const launched = num(app.launchTime); const ln = num(app.launchNumber);
  side.appendChild(h(doc, 'section', { class: 'box', 'aria-labelledby': 'facts-h' },
    h(doc, 'h2', { class: 'box-title', id: 'facts-h' }, 'facts'),
    h(doc, 'dl', { class: 'facts' },
      d.maker ? h(doc, 'dt', null, 'made by') : null,
      d.maker ? h(doc, 'dd', null, walletName(doc, d.maker, c.names, 'q')) : null,
      h(doc, 'dt', null, d.contracts.length > 1 ? 'contracts' : 'contract'),
      h(doc, 'dd', { class: 'contract-list' }, ...d.contracts.map((x) => h(doc, 'span', { class: 'contract-fact' }, link(doc, etherscanAddr(x), shortAddr(x), 'q addr', true), d.contracts.length > 1 ? h(doc, 'span', { class: 'label-plain' }, ` ${appName(c.apps, x)}`) : null))),
      h(doc, 'dt', null, 'chain'), h(doc, 'dd', null, 'Ethereum'),
      launched != null || ln != null ? h(doc, 'dt', null, 'launched') : null,
      launched != null || ln != null ? h(doc, 'dd', null, [launched != null ? new Date(launched * 1000).toISOString().slice(0, 10) : null, ln != null ? `launch #${ln}` : null].filter(Boolean).join(' · ')) : null,
      null)));
  // top users sit in the right column under the facts; the activity starts right under the head
  if (top) side.appendChild(top);
  place(root, page(doc, c, 'app-view', name, head, h(doc, 'div', { class: 'cols' }, main, side)));
  return { found: true, items: d.feed.length, events: d.events, launches: d.launches };
}

// ---------- apps (#/apps) ----------
/** One row per launch, with this week's activity, whether it has a site and written sentences. */
export function appRows(c, period = 'week') {
  const p = PERIODS.find((x) => x.key === period) || PERIODS[1];
  // weekly activity worked out at build time (data/apps.json), rolled to now, plus live events;
  // 24 hours, month and all time are counted at build time too (data/apps.json "counts")
  const act = c.pre?.apps?.activity || c.pre?.home?.activity;
  const pc = p.key !== 'week' ? c.pre?.apps?.counts?.[p.key] : null;
  let counts = p.key === 'week' ? weekCounts(c.state) : null;
  if (pc && typeof pc === 'object') {
    counts = { ...pc };
    for (const e of countable(c.apps, c.events)) if (newer(c, e) && (p.secs == null || (num(e.time) ?? 0) >= c.now - p.secs)) counts[lc(e.contract || e.app)] = (counts[lc(e.contract || e.app)] || 0) + 1;
  } else if (!counts && act && p.key === 'week') {
    counts = {};
    for (const [a, times] of Object.entries(act)) for (const [t, n] of times) if (t >= c.now - WEEK_S && t <= c.now + 3600) counts[a] = (counts[a] || 0) + n;
    for (const e of countable(c.apps, c.events)) if (newer(c, e) && (num(e.time) ?? 0) >= c.now - WEEK_S) counts[lc(e.contract || e.app)] = (counts[lc(e.contract || e.app)] || 0) + 1;
  }
  const ranked = rankApps(c.apps, c.events, c.now, counts);
  const byLead = new Map(ranked.map((r) => [r.addr, r]));
  const rows = [];
  for (const g of listedGroups(c.apps)) {
    const r = byLead.get(g.lead);
    const app = r ? r.app : c.apps[g.lead];
    const recent = r ? r.recent : c.events.reduce((n, e) => n + (g.contracts.includes(lc(e?.app)) && (num(e.time) ?? 0) >= c.now - WEEK_S && !HIDDEN_EV.includes(e.event) && !isTradeEvent(e, c.apps) ? 1 : 0), 0);
    const sentences = g.contracts.some((x) => Object.keys(c.apps[x]?.templates || {}).length > 0);
    rows.push({ addr: g.lead, app, recent, contracts: g.contracts, site: safeUrl(app?.siteUrl), sentences,
      name: launchTitle(c.apps, g.lead, g.launchNumber), n: num(app?.launchNumber) ?? -1 });
  }
  return rows;
}
const isOwnSite = (x) => /^appcaster(?:-|\.)/.test(String(x?.host || ''));
/** An app as one row: small screenshot (when it has one), icon, name, one line, chips, activity. */
export function appRow(doc, c, r, mixed = false) {
  const src = [r.addr, ...(r.contracts || [])].map((x) => previewOf(x, c.apps[x], c.media)).find(Boolean) || null;
  const line = cleanDesc(r.app?.description, r.name, r.app?.name, r.app?.launchSlug);
  return h(doc, 'li', { class: 'app-row' },
    // no screenshot: a light grey box of the same size with the app's icon in its middle, so every row lines up
    src ? h(doc, 'a', { href: `#/app/${r.addr}`, class: 'shot-sm', tabindex: '-1', 'aria-hidden': 'true' }, img(doc, src, ''))
      : h(doc, 'a', { href: `#/app/${r.addr}`, class: 'shot-sm shot-none', tabindex: '-1', 'aria-hidden': 'true' }, appIcon(doc, c.apps, r.addr)),
    h(doc, 'div', { class: 'app-row-body' },
      h(doc, 'a', { href: `#/app/${r.addr}`, class: 'name nm' }, appIcon(doc, c.apps, r.addr), h(doc, 'span', null, r.name), mixed ? h(doc, 'span', { class: 'kind-tag' }, 'app') : null),
      line ? h(doc, 'p', { class: 'line' }, line) : null,
      r.site ? h(doc, 'p', { class: 'chips-sm' }, h(doc, 'span', { class: 'chip-sm lit' }, 'has a site')) : null),
    r.recent ? h(doc, 'span', { class: 'count label' }, `${r.recent} ${r.when || 'this week'}`) : null);
}

// ---------- sites (#/apps?filter=sites, #/site/<host>) ----------
let sitesHooked = false;
/** The sites catalogue (data/sites.json, read once when a page needs it, merged with the live sites read); null until it arrives (the page redraws). */
export function sitesData() {
  if (!sitesHooked) { sitesHooked = true; onSites(() => redrawSoon()); }
  if (typeof fetch === 'function') loadSites(fetch);
  return sitesList();
}
/** While the sites list is not read: "reading…", or "could not load" with a retry of the sites file. */
export function sitesPending(doc) {
  if (sitesState() === 'error') {
    const b = h(doc, 'button', { type: 'button', class: 'btn' }, 'try again');
    b.addEventListener?.('click', () => { if (typeof fetch === 'function') retrySites(fetch); redrawSoon(); });
    return h(doc, 'div', { class: 'empty', role: 'status' }, h(doc, 'p', null, 'could not load the sites list'), b);
  }
  return h(doc, 'p', { class: 'empty', role: 'status' }, 'reading the sites list…');
}
export const ARTIFACT = (hash) => (/^[0-9a-f]{64}$/.test(hash || '') ? `https://api.imd.fun/artifacts/${hash}` : null);
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "5 dec 2026" */
export const dateText = (t) => { if (!t) return 'date unknown'; const d = new Date(t * 1000); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** A site as one list row: the small screenshot (or the full one, loaded only when the row scrolls into view). */
export function siteRow(doc, c, r, mixed = false) {
  const full = !r.thumb && ARTIFACT(r.shot);
  const src = r.thumb || full;
  const pic = src ? img(doc, r.thumb || TRANSPARENT, '') : null;
  if (pic) { pic.setAttribute?.('loading', 'lazy'); pic.setAttribute?.('decoding', 'async'); }
  // an older site has no small copy: its full screenshot is asked for only once the row is in view
  if (pic && full) whenSeen(pic, () => pic.setAttribute('src', full));
  return h(doc, 'li', { class: 'app-row site-list-row' },
    pic ? h(doc, 'a', { href: `#/site/${r.host}`, class: 'shot-sm', tabindex: '-1', 'aria-hidden': 'true' }, pic)
      : h(doc, 'a', { href: `#/site/${r.host}`, class: 'shot-sm shot-none', tabindex: '-1', 'aria-hidden': 'true' }, siteIcon(doc, r)),
    h(doc, 'div', { class: 'app-row-body' },
      h(doc, 'a', { href: `#/site/${r.host}`, class: 'name nm' }, siteIcon(doc, r), h(doc, 'span', null, r.name), mixed ? h(doc, 'span', { class: 'kind-tag' }, 'site') : null),
      h(doc, 'p', { class: 'line' }, r.host)),
    h(doc, 'span', { class: 'count label' }, `${r.n} ${r.n === 1 ? 'version' : 'versions'}`));
}
/** The site's own favicon (read from its page at build time), or a letter tile. */
export function siteIcon(doc, r, cls = 'site-ico') {
  // a site only the live read knows: imd's own screenshot first (its previewHash), else its favicon, else a letter tile
  if (r.live && !r.icon && /^[0-9a-f]{64}$/.test(String(r.shot || ''))) return h(doc, 'img', { class: `${cls} site-shot-ico`, src: `https://api.imd.fun/artifacts/${r.shot}`, alt: '', width: '20', height: '20', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', 'aria-hidden': 'true' });
  return r.icon ? h(doc, 'img', { class: cls, src: r.icon, alt: '', width: '20', height: '20', loading: 'lazy', decoding: 'async', 'aria-hidden': 'true' })
    : h(doc, 'span', { class: `${cls} letter`, 'aria-hidden': 'true', 'data-l': (Array.from(String(r.name || r.host || '?').trim())[0] || '?').toUpperCase() });
}
const TRANSPARENT = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
let seenIO = null; const seenFns = new WeakMap();
/** Runs fn once, when el first intersects the viewport (at once where IntersectionObserver is missing). */
export function whenSeen(el, fn) {
  if (typeof IntersectionObserver !== 'function') { fn(); return; }
  seenIO ||= new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seenIO.unobserve(e.target); const f = seenFns.get(e.target); seenFns.delete(e.target); f?.(); } });
  seenFns.set(el, fn); seenIO.observe(el);
}
/** A site's page: screenshot, name, open site, made by, first published, number of versions, the versions. */
function withChecking(list, ok) { list.checking = ok.checking(); return list; }
const checkingText = (n) => `checking ${n === 1 ? 'one more address' : `${n} more addresses`} for wallets…`;

// The ten wallets with the most events in an app, per period counted back from now.
export const TOP_USERS = 10;
export const TOP_PERIODS = [
  { key: 'day', label: 'last 24 hours', tab: '24h', secs: 24 * 3600 },
  { key: 'week', label: 'last 7 days', tab: 'week', secs: 7 * 24 * 3600 },
  { key: 'month', label: 'last month', tab: 'month', secs: 30 * 24 * 3600 },
  { key: 'all', label: 'all time', tab: 'all time', secs: null },
];
export function topUsers(c, feed, period = 'week', max = TOP_USERS) {
  const p = TOP_PERIODS.find((x) => x.key === period) || TOP_PERIODS[1];
  const since = p.secs == null ? null : c.now - p.secs;
  const counts = new Map();
  const ok = rankableWallets(c);
  // copies and deliveries a wallet received count for the app, never for the wallet: classified with every event
  // of the transaction that is known (the whole snapshot, plus the app's own list) and its sender
  const rkey = (e) => `${lc(e?.tx)}|${num(e?.logIndex) ?? 0}`;
  const got = new Set();
  for (const L of [c.events, (feed || []).filter((e) => e?.kind === 'event')]) for (const e of receivedSet(L)) got.add(rkey(e));
  for (const e of feed || []) {
    if (e?.kind !== 'event' || isTradeEvent(e, c.apps)) continue;
    if (got.has(rkey(e))) continue;
    const who = personOf(e);
    if (!ok(who)) continue;
    const t = num(e.time);
    if (since != null && (t == null || t < since)) continue;
    const r = counts.get(who) || { addr: who, count: 0, mints: 0, last: -1 };
    r.count++; r.last = Math.max(r.last, num(e.block) ?? -1);
    if (isMint(e)) r.mints++;
    counts.set(who, r);
  }
  ok.flush();
  return withChecking([...counts.values()].sort((x, y) => (y.count - x.count) || (y.last - x.last) || (x.addr < y.addr ? -1 : 1)).slice(0, max), ok);
}
const topTab = new Map(); // app -> chosen period, kept across redraws
function topUsersBox(doc, c, addr, feed) {
  const chosen = topTab.get(addr) || 'week';
  // each top user's app breakdown, as on the people page: their events per app in the same period,
  // this app first
  const breakdown = new Map();
  const chipsOf = (r, p) => {
    if (!breakdown.has(p.key)) {
      const since = p.secs == null ? null : c.now - p.secs;
      const m = new Map(); const got = receivedSet(c.events);
      for (const e of visibleEvents(c.events)) {
        if (got.has(e)) continue;
        const t = num(e.time);
        if (since != null && (t == null || t < since)) continue;
        const who = personOf(e);
        if (!m.has(who)) m.set(who, new Map());
        const a = lc(e.app);
        m.get(who).set(a, (m.get(who).get(a) || 0) + 1);
      }
      breakdown.set(p.key, m);
    }
    if (Array.isArray(r.apps)) return r.apps;
    const apps = breakdown.get(p.key).get(r.addr) || new Map();
    return [...apps.entries()].sort((x, y) => ((y[0] === addr) - (x[0] === addr)) || (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1));
  };
  const id = (k) => `top-${addr.slice(2, 10)}-${k}`;
  const tabs = h(doc, 'div', { class: 'tabs top-tabs', role: 'tablist', 'aria-label': 'top users period' });
  const box = h(doc, 'section', { class: 'box top-users', 'aria-labelledby': `${id('h')}` },
    h(doc, 'h2', { class: 'box-title', id: id('h') }, 'top users'), tabs);
  const btns = [];
  for (const p of TOP_PERIODS) {
    const on = p.key === chosen;
    const b = h(doc, 'button', { type: 'button', class: `tab${on ? ' on' : ''}`, role: 'tab', id: id(`t-${p.key}`),
      'aria-selected': String(on), 'aria-controls': id(`p-${p.key}`), tabindex: on ? '0' : '-1', 'aria-label': p.label }, p.tab);
    btns.push(b); tabs.appendChild(b);
    const pt = c.pre?.app?.[addr]?.top?.[p.key];
    // a day and a week roll from now, live events included; longer periods are the build's
    const wk = p.secs != null && p.secs <= WEEK_S ? weekPeople(c.state, p.secs, addr) : null;
    // Sidenotes: its users are the wallets that wrote notes, replies, likes and hides (read from the chain in the browser)
    const fromNotes = NOTES.ready && NOTES.isSidenotes(addr) && NOTES.people ? Object.assign(NOTES.people(p.secs == null ? null : c.now - p.secs).slice(0, TOP_USERS), { checking: 0 }) : null;
    const ranked = fromNotes ? fromNotes : wk ? Object.assign(wk.slice(0, TOP_USERS).map((r) => ({ ...r, apps: [...r.apps].sort((x, y) => ((y[0] === addr) - (x[0] === addr)) || (y[1] - x[1])) })), { checking: 0 }) : Array.isArray(pt) ? Object.assign(pt.slice(), { checking: 0 }) : topUsers(c, feed, p.key);
    const panel = h(doc, 'div', { class: 'top-panel', role: 'tabpanel', id: id(`p-${p.key}`), 'aria-labelledby': id(`t-${p.key}`), hidden: on ? null : '' },
      ranked.length ? h(doc, 'ol', { class: 'people people-sm' }, ...ranked.map((r, i) => personRow(doc, c, r, i, chipsOf(r, p).filter((x) => lc(Array.isArray(x) ? x[0] : x?.app) !== lc(addr)), `${plural(r.count, 'event')}${r.mints ? ` · ${plural(r.mints, 'mint')}` : ''}`)))
        : h(doc, 'p', { class: 'empty' }, ranked.checking ? checkingText(ranked.checking) : `no wallets in the ${p.label}`),
      ranked.length && ranked.checking ? h(doc, 'p', { class: 'empty checking', role: 'status' }, checkingText(ranked.checking)) : null);
    box.appendChild(panel);
  }
  const select = (i, focus) => {
    btns.forEach((b, j) => {
      const on = i === j;
      b.setAttribute('aria-selected', String(on)); b.setAttribute('tabindex', on ? '0' : '-1');
      b.className = `tab${on ? ' on' : ''}`;
      const panel = box.querySelector?.(`#${b.getAttribute('aria-controls')}`);
      if (panel) { if (on) panel.removeAttribute('hidden'); else panel.setAttribute('hidden', ''); }
    });
    topTab.set(addr, TOP_PERIODS[i].key);
    if (focus) btns[i].focus?.();
  };
  btns.forEach((b, i) => {
    b.addEventListener?.('click', () => select(i, false));
    b.addEventListener?.('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); select((i + 1) % btns.length, true); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); select((i + btns.length - 1) % btns.length, true); }
    });
  });
  return box;
}

// ---------- profile ----------

// What a wallet (or contract) made and did, by app, using the feed's attribution.
export function profileData(state, addr) {
  const c = ctx(state);
  const who = lc(addr);
  const made = appGroups(c.apps).filter((g) => g.contracts.some((k) => makerOf(c.apps[k]) === who)).map((g) => g.lead);
  const did = visibleEvents(c.events).filter((e) => personOf(e) === who);
  // One transaction is one item in both views: group the wallet's history by transaction
  // first, then give each transaction to one app, the app of its written sentence or mint
  // (describeGroup), so a Paper Route delivery and the IMD Daily it minted stay together.
  const evKey = (e) => `${lc(e.tx)}:${num(e.logIndex) ?? ''}:${lc(e.app)}:${num(e.block) ?? ''}`;
  const primary = new Map();
  for (const g of groupFeed(buildFeed({}, did), c.apps)) {
    if (g?.kind !== 'tx') continue;
    for (const e of g.events) primary.set(evKey(e), g.app);
  }
  const byApp = new Map();
  for (const a of made) byApp.set(a, { app: a, made: true, events: [] });
  for (const e of did) {
    const a = primary.get(evKey(e)) ?? lc(e.app);
    if (!byApp.has(a)) byApp.set(a, { app: a, made: false, events: [] });
    byApp.get(a).events.push(e);
  }
  const groups = [...byApp.values()].map((g) => {
    const apps = c.apps[g.app] ? { [g.app]: c.apps[g.app] } : {};
    const feed = buildFeed(g.made ? apps : {}, g.events);
    return { ...g, count: g.events.length, feed, latest: feed[0]?.block ?? -1 };
  }).sort((x, y) => (y.count - x.count) || (y.latest - x.latest) || (x.app < y.app ? -1 : 1));
  const p = c.pre?.wallet?.[who]?.stats;
  if (p) {
    const fresh = did.filter((e) => newer(c, e));
    const seen = new Map(groups.map((g) => [g.app, g]));
    const all = (p.groups || []).map((x) => {
      const g = seen.get(x.app) || { app: x.app, made: x.made, events: [], feed: [], latest: -1 };
      seen.delete(x.app);
      return { ...g, made: g.made || x.made, count: x.count + g.events.filter((e) => newer(c, e)).length };
    });
    const merged = [...all, ...seen.values()].sort((x, y) => (y.count - x.count) || (y.latest - x.latest) || (x.app < y.app ? -1 : 1));
    return { made, did, groups: merged, isApp: Boolean(c.apps[who]), total: p.events + fresh.length, mints: p.mints + fresh.filter(isMint).length };
  }
  return { made, did, groups, isApp: Boolean(c.apps[who]) };
}

// Explorer jobs per wallet (scripts/explorer.mjs -> site/jobs.json). The browser reads a wallet's
// jobs from its own file (data/jobs/{address}.json); the build sets the whole map.
let JOBS = {};
export function setJobs(j) { JOBS = j && typeof j === 'object' ? j : {}; }
export function jobsOf(c, addr) {
  const who = lc(addr);
  const w = c?.pre?.jobs?.[who];
  if (w && Array.isArray(w.jobs)) return w.jobs;
  return Array.isArray(JOBS[who]) ? JOBS[who] : (MAKERS?.wallets?.[who] || []);
}

// which by-app groups the visitor opened or closed, kept until the page is reloaded
export const openGroups = new Map();

// ---------- ordered (jobs ordered from the swarm, Intake contract) ----------

/** This address's orders, newest first; null while they are still being read. */
export function ordersOf(c, addr) {
  const who = lc(addr);
  // before intake.json is read: the wallet's own orders, from its file (scripts/split.mjs)
  const fresh = (Array.isArray(c.ordersNew) ? c.ordersNew : []).filter((o) => lc(o?.payer) === who);
  if (!c.orders) {
    const w = c.pre?.wallet?.[who];
    if (!w || !Array.isArray(w.orders)) return fresh.length ? fresh : null;
    const seen = new Set(); const out = [];
    for (const o of [...fresh, ...w.orders]) { const k = `${lc(o?.tx)}:${num(o?.i) ?? 0}`; if (!seen.has(k)) { seen.add(k); out.push(o); } }
    return out.sort((x, y) => (num(y.time) ?? 0) - (num(x.time) ?? 0));
  }
  return c.orders.filter((o) => lc(o?.payer) === who);
}

/**
 * What a wallet built, as one list and one count (the builders list uses the same count): every job
 * the explorer lists on the wallet's /ordered page (title, age, a link to its job page), then each
 * Intake order that matches none of them in time (within JOB_WINDOW_S) as "request · time · transaction".
 */
export function builtJobs(addr, orders, jobList = null) {
  const who = lc(addr);
  const src = Array.isArray(jobList) ? jobList : (Array.isArray(JOBS[who]) ? JOBS[who] : (MAKERS?.wallets?.[who] || []));
  const seenJob = new Set();
  const jobs = src.filter((j) => /^[0-9a-f-]{36}$/.test(String(j?.id)) && !seenJob.has(j.id) && seenJob.add(j.id))
    .map((j) => ({ job: true, id: j.id, title: typeof j.title === 'string' && j.title.trim() ? j.title.trim() : 'job', time: num(j.at) }));
  const seenOrder = new Set();
  const mine = (orders || []).filter((o) => {
    if (lc(o?.payer) !== who) return false;
    const k = `${lc(o.tx)}:${num(o.i) ?? 0}`;
    if (seenOrder.has(k)) return false;
    seenOrder.add(k); return true;
  });
  // One order matches one job, and only when the pairing is unambiguous: the job has exactly one
  // order within JOB_WINDOW_S and that order has exactly one job within it (orders carry no job id).
  const near = (t, u) => t != null && u != null && Math.abs(t - u) <= JOB_WINDOW_S;
  const ordersNear = jobs.map((j) => mine.filter((o) => near(j.time, num(o.time))));
  const jobsNear = mine.map((o) => jobs.filter((j) => near(j.time, num(o.time))));
  const matched = new Set();
  jobs.forEach((j, i) => {
    if (ordersNear[i].length !== 1) return;
    const o = ordersNear[i][0];
    if (jobsNear[mine.indexOf(o)].length === 1) matched.add(o);
  });
  const extra = mine.filter((o) => !matched.has(o)).map((o) => ({ ...o, job: false }));
  return [...jobs, ...extra].sort((x, y) => (num(y.time) ?? -1) - (num(x.time) ?? -1));
}
export function orderedView(doc, c, addr, made, ordered0) {
  const jl = jobsOf(c, addr);
  const ordered = ordered0 || jl.length ? builtJobs(addr, ordered0 || [], jl) : null;
  const out = [];
  if (made.length) {
    const week = c.now - 7 * 24 * 3600; const wr = weekRows(c.state);
    out.push(h(doc, 'h2', { class: 'section-title' }, 'apps made'),
      h(doc, 'ul', { class: 'made-cards' }, ...made.map((a) => appCard(doc, {
        addr: a, app: c.apps[a], name: launchTitle(c.apps, a, num(c.apps[a]?.launchNumber)),
        recent: wr ? wr.filter((r) => r.app === a).length : c.events.filter((e) => lc(e?.app) === a && (num(e.time) ?? 0) >= week && !HIDDEN_EV.includes(e.event) && !isTradeEvent(e, c.apps)).length,
      }, c.media))));
  }
  if (made.length && ordered && !ordered.length && c.ordersStatus === 'live') return out;
  out.push(h(doc, 'h2', { class: 'section-title' }, 'jobs ordered',
    ordered ? h(doc, 'span', { class: 'label' }, plural(ordered.length, 'job')) : null));
  if (!ordered) {
    out.push(h(doc, 'p', { class: 'empty' }, c.ordersStatus === 'error' ? 'could not read the orders right now' : 'reading orders…'));
    if (c.ordersStatus === 'error') out.push(retryOrders(doc, c));
    return out;
  }
  const note = ordersNote(doc, c);
  if (!ordered.length) {
    // never say "has not ordered" until the whole history up to the chain head has been read
    out.push(h(doc, 'p', { class: 'empty' }, c.ordersStatus === 'live'
      ? 'this wallet has not ordered a job from the swarm'
      : `no orders from this wallet up to block ${c.ordersTo ?? '?'}`), note);
    return out;
  }
  if (note) out.push(note);
  const key = `ordered:${lc(addr)}`;
  const n = shownFor(key);
  out.push(h(doc, 'ol', { class: 'jobs' }, ...ordered.slice(0, n).map((o) => (o.job ? jobItem(doc, o, c) : orderItem(doc, o, c)))));
  out.push(moreButton(doc, ordered.length - n, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); }));
  return out;
}

/** How far the Intake history has been read, when it is not complete: a status line with a retry. */
export function ordersNote(doc, c) {
  const st = c.ordersStatus;
  if (st === 'live' || (!c.orders && !c.ordersNew)) return null;
  const upTo = c.ordersTo != null ? `block ${c.ordersTo}` : 'the snapshot';
  const text = st === 'reading' ? `orders read up to ${upTo} · reading newer blocks…`
    : st === 'paused' ? `orders read up to ${upTo} · newer blocks not read yet`
      : `orders read up to ${upTo} · could not read newer blocks`;
  const b = st === 'reading' ? null : retryOrders(doc, c);
  return h(doc, 'div', { class: 'status orders-status', role: 'status' }, h(doc, 'span', null, text), b ? h(doc, 'span', null, b) : null);
}
function retryOrders(doc, c) {
  if (!c.ordersRetry) return null;
  const b = h(doc, 'button', { type: 'button', class: 'btn retry' }, c.ordersStatus === 'paused' ? 'continue reading' : 'try again');
  b.addEventListener?.('click', () => c.ordersRetry());
  return b;
}

/** One explorer job: its title (a link to its explorer job page) and its age. Plain text. */
export function jobItem(doc, j, c) {
  return h(doc, 'li', { class: 'job', 'data-key': `job:${j.id}` },
    link(doc, `${EXPLORER}/jobs/${j.id}`, j.title, 'ask', true),
    num(j.time) != null ? h(doc, 'span', { class: 'label', 'data-time': num(j.time) }, timeText(j.time, c.now))
      : h(doc, 'span', { class: 'label' }, 'date unknown'));
}
/** One order with no explorer job: "request · time · transaction". */
export function orderItem(doc, o, c) {
  const t = txUrl(o.tx);
  return h(doc, 'li', { class: 'job', 'data-key': `order:${lc(o.tx)}:${num(o.i) ?? 0}` },
    h(doc, 'span', { class: 'tag' }, 'request'),
    h(doc, 'span', { class: 'label', 'data-time': num(o.time), title: `block ${o.block}` }, timeText(o.time, c.now)),
    t ? link(doc, t, 'transaction', 'q', true) : null);
}
export const EXPLORER = 'https://explorer.imd.fun';
/**
 * The explorer's job for an order. The explorer's job pages carry no payment or quote reference, so
 * the only link is time: a job is used only when it is the one job of that wallet within 2 hours of
 * the order AND the order is the one order of that wallet within 2 hours of the job. Anything
 * ambiguous (two payments near one job, two jobs near one payment) keeps the generic order line.
 */
export const JOB_WINDOW_S = 7200;
export function explorerJob(o, orders = null) {
  const who = lc(o?.payer);
  const jobs = jobsOf(null, who);
  const t = num(o?.time);
  if (!Array.isArray(jobs) || t == null) return null;
  const near = jobs.filter((j) => num(j.at) != null && /^[0-9a-f-]{36}$/.test(String(j.id)) && j.title && Math.abs(j.at - t) <= JOB_WINDOW_S);
  if (near.length !== 1) return null;
  const job = near[0];
  // distinct payments (by transaction and log index) of the same wallet near the same job
  const mine = (Array.isArray(orders) ? orders : [o]).filter((x) => lc(x?.payer) === who && num(x?.time) != null && Math.abs(num(x.time) - job.at) <= JOB_WINDOW_S);
  const keys = new Set(mine.map((x) => `${lc(x.tx)}:${num(x.i) ?? 0}`));
  keys.add(`${lc(o.tx)}:${num(o.i) ?? 0}`);
  if (keys.size !== 1) return null;
  return { ...job, d: Math.abs(job.at - t) };
}

// ---------- people ----------

export const PERIODS = [
  { key: 'day', label: 'last 24 hours', tab: '24h', secs: 24 * 3600 },
  { key: 'week', label: 'last 7 days', tab: 'week', secs: 7 * 24 * 3600 },
  { key: 'month', label: 'last month', tab: 'month', secs: 30 * 24 * 3600 },
  { key: 'all', label: 'all time', tab: 'all time', secs: null },
];

// Wallets only (never the zero address, a listed app contract or a known token/protocol
// contract), ranked by visible events in the period, counted back from now. Every event
// counts; grouping by transaction is how the feed shows them, not how they are counted.
/** "in the last 7 days", ", all time": the words after a count of wallets or apps. */
export const periodWords = (p) => (p.secs == null ? ', all time' : ` in the ${p.label}`);
export function rankPeople(state, period = 'all') {
  const c = ctx(state);
  const p = PERIODS.find((x) => x.key === period) || PERIODS[3];
  const rolled = p.secs != null && p.secs <= WEEK_S ? weekPeople(state, p.secs) : null; // a day, a week: from now, live events included
  if (rolled) return Object.assign(withNotePeople(rolled, c.now - p.secs), { checking: 0 });
  const since = p.secs == null ? null : c.now - p.secs;
  const got = receivedSet(c.events); // copies and deliveries a wallet received do not count
  const map = new Map();
  const ok = rankableWallets(c);
  const preRows0 = c.pre?.people?.users?.[p.key];
  const preRows = Array.isArray(preRows0) ? [...preRows0, ...(c.pre?.peopleMore?.[p.key] || [])] : preRows0;
  if (Array.isArray(preRows)) for (const r of fromPre(preRows)) map.set(r.addr, r);
  for (const e of countable(c.apps, c.events)) {
    if (Array.isArray(preRows) && !newer(c, e)) continue;
    if (got.has(e)) continue;
    const who = personOf(e);
    if (!ok(who)) continue;
    const t = num(e.time);
    if (since != null && (t == null || t < since)) continue;
    const r = map.get(who) || { addr: who, count: 0, mints: 0, apps: new Map(), last: null };
    r.count++;
    const a = lc(e.app);
    r.apps.set(a, (r.apps.get(a) || 0) + 1);
    if (isMint(e)) r.mints++;
    const b = num(e.block);
    if (b != null && (r.last == null || b > r.last.block)) r.last = { block: b, time: t };
    map.set(who, r);
  }
  ok.flush();
  const ranked = withChecking([...map.values()].sort((x, y) => (y.count - x.count) || ((y.last?.block ?? -1) - (x.last?.block ?? -1)) || (x.addr < y.addr ? -1 : 1)), ok);
  return Object.assign(withNotePeople(ranked, since), { checking: ranked.checking || 0 });
}

// Builders: wallets ranked by the apps they made (the explorer's "ordered by" wallet of the job that
// made each app, scripts/explorer.mjs; counted by launch date for the period), then by the jobs they
// ordered: the larger of the Intake orders read from the chain and the jobs the explorer lists on the
// wallet's /ordered page, both in the period. Wallets only; no amounts.
export function rankBuilders(state, period = 'all') {
  const c = ctx(state);
  const p = PERIODS.find((x) => x.key === period) || PERIODS[3];
  const since = p.secs == null ? null : c.now - p.secs;
  const inP = (t) => since == null || (t != null && t >= since);
  const preB = c.pre?.people?.builders?.[p.key];
  if (!c.orders && Array.isArray(preB)) {
    // worked out at build time; orders read since then add their unmatched requests to the same count
    const fresh = (Array.isArray(c.ordersNew) ? c.ordersNew : []).filter((o) => inP(num(o.time)));
    if (!fresh.length) return Object.assign(preB.slice(), { checking: 0 });
    const rows = new Map(preB.map((r) => [r.addr, { ...r }]));
    for (const o of fresh) {
      const who = lc(o?.payer);
      if (!ADDR_LC.test(who) || c.apps[who] || (c.orderContracts instanceof Set && c.orderContracts.has(who))) continue;
      const r = rows.get(who) || { addr: who, made: [], sites: 0, jobs: 0, count: 0, last: -1 };
      r.jobs++; r.count = r.jobs; r.last = Math.max(r.last ?? -1, num(o.time) ?? -1);
      rows.set(who, r);
    }
    return Object.assign([...rows.values()].sort(byBuilder), { checking: 0 });
  }
  const map = new Map();
  const ok = rankableWallets(c);
  const row = (who) => map.get(who) || (map.set(who, { addr: who, made: [], sites: 0, orders: 0, explorer: 0, kinds: new Map(), last: -1 }), map.get(who));
  // hosted sites linked to no app, counted by the date of their first publication for the wallet that ordered it
  for (const [w, ts] of Object.entries(siteMakersOf(state))) {
    if (!ok(lc(w))) continue;
    const n = ts.filter((t) => inP(num(t))).length;
    if (n) { const r = row(lc(w)); r.sites = n; r.last = Math.max(r.last, ...ts.map((t) => num(t) ?? -1)); }
  }
  for (const g of appGroups(c.apps)) {
    const maker = g.contracts.map((k) => makerOf(c.apps[k])).find(Boolean);
    if (!maker || !ok(maker)) continue;
    const t = Math.max(...g.contracts.map((k) => num(c.apps[k]?.launchTime) ?? -1));
    if (!inP(t >= 0 ? t : null)) continue;
    const r = row(maker); r.made.push(g.lead); r.last = Math.max(r.last, t);
  }
  for (const o of c.orders || []) {
    const who = lc(o?.payer);
    if (!ok(who)) continue;
    const t = num(o.time);
    if (!inP(t)) continue;
    const r = row(who); r.orders++; r.last = Math.max(r.last, t ?? -1);
    if (o.kind) r.kinds.set(o.kind, (r.kinds.get(o.kind) || 0) + 1);
  }
  for (const [w, jobs] of Object.entries(Object.keys(JOBS).length ? JOBS : (MAKERS?.wallets || {}))) {
    if (!Array.isArray(jobs) || !ok(lc(w))) continue;
    const n = jobs.filter((j) => inP(num(j.at))).length;
    if (!n) continue;
    const r = row(lc(w)); r.explorer = n; r.last = Math.max(r.last, ...jobs.map((j) => num(j.at) ?? -1));
  }
  ok.flush();
  const list = [...map.values()].map((r) => { const n = builtJobs(r.addr, c.orders).filter((j) => since == null || inP(num(j.time))).length; return { ...r, jobs: n, count: n }; })
    .filter((r) => r.made.length || r.sites || r.jobs);
  return withChecking(list.sort(byBuilder), ok);
}
/** Builders: apps made, then sites published, then jobs ordered. */
export const byBuilder = (x, y) => (y.made.length - x.made.length) || ((y.sites || 0) - (x.sites || 0)) || (y.jobs - x.jobs) || (y.last - x.last) || (x.addr < y.addr ? -1 : 1);
/** { wallet: [first-publication times of its sites] }: worked out at build time (scripts/split.mjs). */
function siteMakersOf(state) { return state?.siteMakers || state?.pre?.people?.siteMakers || {}; }
/** "2 apps · 3 sites · 11 jobs" */
export function builderCount(r) {
  return [r.made?.length ? plural(r.made.length, 'app') : null, r.sites ? plural(r.sites, 'site') : null, r.jobs ? plural(r.jobs, 'job') : null].filter(Boolean).join(' · ') || '0 jobs';
}

/**
 * One ranked person: rank, name (20px mark), up to three small chips (icon, name, count) then
 * "+N more", and the counts at the right. 1280: one line. 390: name; counts; chips.
 */
export function personRow(doc, c, r, i, chips, countText) {
  const all = chips || [];
  const list = all.filter(([a]) => isListed(c.apps, a)); // a lone token or hook gets no chip
  const total = Math.max(all.length, num(r.nApps) ?? 0) - (all.length - list.length);
  const box = h(doc, 'span', { class: 'chips-app' }, ...list.slice(0, 3).map(([a, k]) => h(doc, 'a', { href: `#/app/${a}`, class: 'chip-app', title: appName(c.apps, a) },
    appIcon(doc, c.apps, a), h(doc, 'span', { class: 'chip-name' }, appName(c.apps, a)), k != null ? h(doc, 'span', { class: 'chip-n' }, String(k)) : null)),
  total > 3 ? h(doc, 'span', { class: 'chip-more' }, `+${total - 3} more`) : null);
  return h(doc, 'li', { class: 'person' },
    h(doc, 'span', { class: 'rank' }, String(i + 1)),
    h(doc, 'span', { class: 'person-name' }, walletName(doc, r.addr, c.names, 'name')),
    list.length ? box : h(doc, 'span', { class: 'chips-app' }),
    h(doc, 'span', { class: 'count' }, countText));
}

function peopleHref(who, period) {
  const q = [who === 'builders' ? 'who=builders' : null, period !== 'week' ? `period=${period}` : null].filter(Boolean);
  return q.length ? `#/people?${q.join('&')}` : '#/people';
}

export function renderPeople(root, state, period = 'week', who = 'users') {
  const doc = root.ownerDocument;
  const c = ctx(state);
  setTitle(doc, who === 'builders' ? 'builders' : 'people');
  const p = PERIODS.find((x) => x.key === period) || PERIODS[1];
  const kindSwitch = h(doc, 'nav', { class: 'tabs who-tabs', 'aria-label': 'who' },
    ...[['users', 'top users'], ['builders', 'builders']].map(([k, text]) => h(doc, 'a', { href: peopleHref(k, p.key),
      class: `tab${k === who ? ' on' : ''}`, 'aria-current': k === who ? 'page' : null }, text)));
  const periodTabs = h(doc, 'nav', { class: 'tabs', 'aria-label': 'period' },
    ...PERIODS.map((x) => h(doc, 'a', { href: peopleHref(who, x.key),
      class: `tab${x.key === p.key ? ' on' : ''}`, 'aria-current': x.key === p.key ? 'page' : null }, x.tab)));
  if (who === 'builders') {
    const ranked = rankBuilders(state, p.key);
    const head = h(doc, 'div', { class: 'head' },
      h(doc, 'div', { class: 'head-body' },
        h(doc, 'h1', { class: 'title' }, 'people'),
        h(doc, 'p', { class: 'caption' }, `${plural(ranked.length, 'builder')}${periodWords(p)} · ranked by apps made (by launch date), then by sites published, then by jobs ordered from the swarm`)));
    const key = `builders:${p.key}`;
    const n = shownFor(key);
    let list;
    if (!ranked) list = h(doc, 'div', null, h(doc, 'p', { class: 'empty' }, c.ordersStatus === 'error' ? 'could not read the orders right now' : 'reading orders…'),
      c.ordersStatus === 'error' ? retryOrders(doc, c) : null);
    else if (!ranked.length) list = h(doc, 'p', { class: 'empty' }, ranked.checking ? checkingText(ranked.checking)
      : c.ordersStatus === 'live' ? `no one ordered a job in the ${p.label}` : `no orders in the ${p.label} up to block ${c.ordersTo ?? '?'}`);
    else {
      list = h(doc, 'ol', { class: 'people' }, ...ranked.slice(0, n).map((r, i) => personRow(doc, c, r, i, r.made.map((a) => [a, null]), builderCount(r))));
    }
    const more = ranked && ranked.length ? moreButton(doc, ranked.length - n, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); }) : null;
    const checking = ranked && ranked.length && ranked.checking ? h(doc, 'p', { class: 'empty checking', role: 'status' }, checkingText(ranked.checking)) : null;
    place(root, page(doc, c, 'people-view', 'people', head, kindSwitch, periodTabs, ranked ? ordersNote(doc, c) : null, list, checking, more));
    return { people: ranked ? ranked.length : null, shown: ranked ? Math.min(n, ranked.length) : 0, period: p.key, who };
  }
  const ranked = rankPeople(state, p.key);
  // the ranking was worked out at build time for every wallet; the first 300 travel in people.json
  // and the rest in pages (data/people/{period}/{n}.json) read when "show 50 more" reaches them
  const preRows = p.secs != null && p.secs <= WEEK_S && weekRows(state) ? null : c.pre?.people?.users?.[p.key];
  const preTotal = num(c.pre?.people?.totals?.[p.key]);
  // rows already read: people.json's first 300 plus every history page fetched since (peopleMore);
  // ranked already counts all of them, so only the rows still unread are added to the population
  const loaded = Array.isArray(preRows) ? preRows.length + (c.pre?.peopleMore?.[p.key]?.length || 0) : 0;
  const unread = Array.isArray(preRows) && preTotal != null ? Math.max(0, preTotal - loaded) : 0;
  const total = ranked.length + unread;
  const head = h(doc, 'div', { class: 'head' },
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, 'people'),
      h(doc, 'p', { class: 'caption' }, `${plural(total, 'wallet')}${periodWords(p)} · ranked by events in that time`)));
  const key = `people:${p.key}`;
  const n = shownFor(key);
  let list;
  if (!ranked.length) list = h(doc, 'p', { class: 'empty' }, ranked.checking ? checkingText(ranked.checking) : `no one in the ${p.label}`);
  else {
    list = h(doc, 'ol', { class: 'people' }, ...ranked.slice(0, n).map((r, i) => personRow(doc, c, r, i,
      [...r.apps.entries()].sort((x, y) => (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1)), plural(r.count, 'event'))));
  }
  const more = ranked.length ? moreButton(doc, total - n, STEP, () => {
    shownBy.set(key, n + STEP);
    if (unread && n + STEP > ranked.length - STEP && typeof state.loadPeople === 'function') state.loadPeople(p.key).then(() => redrawSoon());
    else redrawSoon();
  }) : null;
  const checking = ranked.length && ranked.checking ? h(doc, 'p', { class: 'empty checking', role: 'status' }, checkingText(ranked.checking)) : null;
  place(root, page(doc, c, 'people-view', 'people', head, kindSwitch, periodTabs, list, checking, more));
  return { people: ranked.length, shown: Math.min(n, ranked.length), period: p.key, who: 'users' };
}

// ---------- router ----------

const PARTS = { apps: () => import('./views-apps.mjs'), site: () => import('./views-site.mjs'), profile: () => import('./views-profile.mjs') };
const PARTS_READ = {};
const partFlight = {};
/** Read one page chunk (apps, site, profile) once; a failed read is asked again on the next visit. */
export function loadPart(k) {
  if (PARTS_READ[k]) return Promise.resolve(PARTS_READ[k]);
  return (partFlight[k] ||= PARTS[k]().then((m) => { PARTS_READ[k] = m; return m; }, (e) => { partFlight[k] = null; throw e; }));
}
/** All three page chunks (tests, and a visitor already on one of those pages). */
export function loadParts() { return Promise.all(Object.keys(PARTS).map(loadPart)); }
export function route(hash, root, state) {
  const r = parseRoute(hash);
  if (!r || !root) return false;
  const doc = root.ownerDocument;
  if (r.page === 'app') renderApp(root, state, r.addr, r.pageNo, r.tx);
  else if (PARTS[r.page]) {
    // the apps, site and profile pages are each their own chunk: drawn once it is read
    const m = PARTS_READ[r.page];
    if (!m) {
      const c = ctx(state);
      if (!root.querySelector?.('.part-wait')) place(root, page(doc, c, 'part-wait', 'loading', h(doc, 'p', { class: 'empty' }, 'loading this page…')));
      loadPart(r.page).then(() => redrawSoon(), () => {
        place(root, page(doc, ctx(state), 'part-wait part-failed', 'not loaded', h(doc, 'p', { class: 'empty' }, 'could not load this page'),
          h(doc, 'div', { class: 'links pad' }, link(doc, String(globalThis.location?.hash || '#/'), 'try again', 'btn'))));
      });
    } else if (r.page === 'profile') m.renderProfile(root, state, r.addr, r.pageNo, r.app || null, r.view);
    else if (r.page === 'apps') m.renderApps(root, state, r.sort, r.filter, r.period, r.all);
    else m.renderSite(root, state, r.host);
  }
  else if (r.page === 'people') renderPeople(root, state, r.period, r.who);
  else {
    const c = ctx(state);
    setTitle(doc, 'not found');
    place(root, page(doc, c, 'bad-view', 'not found',
      h(doc, 'p', { class: 'empty' }, `that is not a valid ${r.what} address`),
      h(doc, 'div', { class: 'links pad' }, link(doc, '#/', 'home', 'btn'))));
  }
  return true;
}

// Register on window.appcaster in any load order; redraw if home already started.
export function register(win = globalThis) {
  if (!win) return null;
  const ns = (win.appcaster && typeof win.appcaster === 'object') ? win.appcaster : (win.appcaster = {});
  ns.route = route;
  ns.views = { shown: shownNow, setShown, builderCount, appRows, renderApp, renderPeople, rankPeople, rankBuilders, topUsers, ordersOf, profileData, appData, parseRoute, attributedPerson, makerOf, pageOf, loadPart, loadParts };
  if (typeof ns.redraw === 'function') { try { ns.redraw(); } catch { /* home redraws on its own */ } }
  return ns;
}

if (typeof window !== 'undefined') register(window);
