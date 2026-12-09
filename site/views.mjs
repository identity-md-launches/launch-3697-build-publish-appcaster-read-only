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

import {
  h, link, img, nameTile, previewOf, feedItem, statusBar, buildFeed, visibleEvents,
  appName, walletLabel, shortAddr, safeUrl, etherscanAddr, isAddress, isMint, num,
  replaceStatus, captureFocus, restoreFocus, STEP, appCard, timeText, txUrl,
} from './home.mjs';
import { groupFeed, mergePeople, fillList, moreButton, isWallet, isKnownContract, walletLink, legacyStart, adoptRows, groupsSig } from './feed.mjs';
import { avatar } from './names.mjs';
import { CONTRACT_BLOCK } from './contracts.mjs';
import { verdictOf, requestVerdicts, onVerdicts } from './wallets.mjs';

export const PAGE = 50; // rows of a history or ranking drawn at once
export const GROUP_ROWS = 5; // rows per app on a profile's overview
export const GROUP_PAGE = 20; // app groups per profile overview page

// The goal names one maker, for two apps. No one else is credited.
export const KNOWN_MAKER = '0xb9aae5df8205c0393e58782cd437bdeb94f1421d';
const MADE_BY_KNOWN = new Set(['changeme', 'fivewords']);

const lc = (a) => String(a ?? '').toLowerCase();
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
  if (m) return { page: 'app', addr: m[1].toLowerCase(), pageNo };
  m = s.match(/^\/profile\/(0x[0-9a-fA-F]{40})$/);
  if (m) {
    const r = { page: 'profile', addr: m[1].toLowerCase(), pageNo };
    if (ADDR_LC.test(lc(q.app))) r.app = lc(q.app);
    r.view = q.view === 'apps' || q.view === 'ordered' ? q.view : 'latest';
    return r;
  }
  if (s === '/people') return { page: 'people', pageNo, period: PERIODS.some((p) => p.key === q.period) ? q.period : 'week', who: q.who === 'builders' ? 'builders' : 'users' };
  if (/^\/(app|profile)\//.test(s)) return { page: 'bad', what: s.startsWith('/app/') ? 'app' : 'wallet' };
  return null;
}

// The person an event is attributed to: the same one the feed links and names.
export function attributedPerson(ev) {
  return lc(isAddress(ev?.person) ? ev.person : ev?.app);
}
const personOf = attributedPerson;

// Maker credit only for the two apps the goal names, and only to their maker.
export function makerOf(app) {
  if (!app || typeof app !== 'object') return null;
  const name = typeof app.name === 'string' ? app.name.trim().toLowerCase() : '';
  if (!MADE_BY_KNOWN.has(name)) return null;
  if (app.maker != null && lc(app.maker) !== KNOWN_MAKER) return null;
  return KNOWN_MAKER;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function ctx(state) {
  const s = state && typeof state === 'object' ? state : {};
  return {
    apps: s.apps && typeof s.apps === 'object' ? s.apps : {},
    events: Array.isArray(s.events) ? s.events : [],
    media: s.media && typeof s.media === 'object' ? s.media : {},
    names: s.names && typeof s.names === 'object' ? s.names : null,
    now: s.now ?? Math.floor(Date.now() / 1000),
    status: s.status,
    retry: typeof s.retry === 'function' ? s.retry : null,
    orders: Array.isArray(s.orders) ? s.orders : null, // null while the Intake read is under way
    orderContracts: s.orderContracts instanceof Set ? s.orderContracts : new Set(),
    orderPayers: s.orderPayers instanceof Set ? s.orderPayers : new Set(), // classified with the Intake snapshot
    ordersStatus: s.ordersStatus || null, // loading | reading | paused | partial | live | error
    ordersTo: num(s.ordersTo),
    ordersRetry: typeof s.ordersRetry === 'function' ? s.ordersRetry : null,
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
function pager(doc, pg, base, query = [], labels = ['newest', '← newer', 'older →', 'oldest'], noun = 'rows') {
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
const shownBy = new Map();
export function shownFor(key) { return shownBy.get(key) ?? STEP; }
if (typeof window !== 'undefined') window.addEventListener?.('hashchange', () => shownBy.clear());
function redrawSoon() { try { globalThis.appcaster?.redraw?.(); } catch { /* next background read redraws */ } }

// Grouped feed rows (one per transaction), the first `shown`, plus "show 50 more".
// A legacy "?page=N" link (50 ungrouped rows a page) starts at the group holding that old
// page's first row, with a link back to the newest; "show 50 more" continues from there.
function itemsList(doc, items, c, emptyText, key, pageNo = 1, base = null, merge = false) {
  // merge: several people doing the same thing show once (home and app pages; never a profile)
  const groups = merge ? mergePeople(groupFeed(items, c.apps), c.apps, c.media) : groupFeed(items, c.apps);
  if (!groups.length) return [h(doc, 'p', { class: 'empty' }, emptyText)];
  const start = legacyStart(items, groups, pageNo);
  const n = shownFor(key);
  const ol = fillList(doc, h(doc, 'ol', { class: 'items' }), groups.slice(start, start + n), c.apps, c.media, c.names, c.now);
  if (merge) {
    // A lazy picture can make two neighbours equal: home.mjs asks regroup() after each one
    // resolves and redraws when the grouping changed (place() keeps the unaffected rows).
    ol.groupSig = groupsSig(groups);
    ol.regroup = (media) => groupsSig(mergePeople(groupFeed(items, c.apps), c.apps, media));
  }
  const back = start > 0 && base ? h(doc, 'p', { class: 'quiet pad older' }, `older items from page ${pageNo} of the old list · `, link(doc, base, 'back to newest', 'q')) : null;
  return [back, ol, moreButton(doc, groups.length - start - n, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); })];
}

function page(doc, c, cls, label, ...parts) {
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

// What a page shows, read from the freshly built elements: tags, attributes and text,
// without the status line and without "x ago" text (that ages in place, updateTimes).
// Taken before anything loads lazily, so two builds of the same content compare equal.
export function viewSig(node, out = []) {
  for (const k of Array.from(node.childNodes || [])) {
    if (k == null) continue;
    if (k.tagName === undefined) { out.push(`"${k.data ?? k.textContent ?? ''}`); continue; }
    const attrs = k.attributes ? Array.from(k.attributes).map((a) => [a.name, a.value]) : Object.entries(k.attrs || {});
    out.push(`<${k.tagName}.${k.className || ''}${attrs.filter(([n]) => n !== 'class').map(([n, v]) => ` ${n}=${v}`).join('')}>`);
    if (k.getAttribute?.('data-time') == null) viewSig(k, out);
    out.push('>');
  }
  return out.join('');
}

// Put a page into root. A background read that changes nothing the page shows keeps the
// drawn page (focus, open "more" toggles, loaded pictures) and swaps only its status
// line, as Home does. Otherwise the new page goes in and focus returns to the same
// control in the same feed row, if one had it.
function place(root, sec) {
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

function setTitle(doc, t) { try { if ('title' in doc) doc.title = `${t} · appcaster`; } catch { /* no title */ } }

// ---------- app ----------

// An app's history: its launch row plus its visible events, newest first.
export function appData(state, addr) {
  const c = ctx(state);
  const a = lc(addr);
  const app = c.apps[a] || null;
  const own = c.events.filter((e) => lc(e?.app) === a);
  // The launch row is the whole launch's: named after its main contract (a helper's page,
  // e.g. FinalistArtC, still says "new app: Brand Genesis NFT" and links to it).
  const n = num(app?.launchNumber);
  const launch = app ? Object.fromEntries(Object.entries(c.apps).filter(([k, v]) => lc(k) === a || (n != null && num(v?.launchNumber) === n))) : {};
  const feed = buildFeed(launch, own);
  const events = feed.filter((i) => i.kind === 'event');
  const people = new Set(events.map(personOf).filter((p) => isWallet(c.apps, p)));
  return {
    app, feed, events: events.length, launches: feed.length - events.length,
    mints: events.filter(isMint).length, people: people.size, maker: makerOf(app),
  };
}

export function renderApp(root, state, addr, pageNo = 1) {
  const doc = root.ownerDocument;
  const c = ctx(state);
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
  const name = appName(c.apps, addr);
  setTitle(doc, name);
  const d = appData(state, addr);
  const src = previewOf(addr, app, c.media);
  const site = safeUrl(app.siteUrl);
  const source = safeUrl(app.sourceRepoUrl);
  const line = typeof app.description === 'string' && app.description.trim() ? app.description.trim() : null;
  const facts = [
    num(app.launchNumber) != null ? `launch #${num(app.launchNumber)}` : 'launched',
    plural(d.events, 'event'),
    d.mints ? plural(d.mints, 'mint') : null,
    plural(d.people, 'person', 'people'),
  ].filter(Boolean).join(' · ');
  const head = h(doc, 'div', { class: 'head app-head' },
    h(doc, 'figure', { class: 'shot-lg' }, src ? img(doc, src, `screenshot of ${name}`) : nameTile(doc, name)),
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, name),
      line ? h(doc, 'p', { class: 'line' }, line) : h(doc, 'p', { class: 'line muted' }, 'no description yet'),
      h(doc, 'p', { class: 'label counts' }, facts),
      d.maker ? h(doc, 'p', { class: 'label maker' }, 'made by ', walletLink(doc, d.maker, c.names, 'name')) : null,
      h(doc, 'div', { class: 'links' },
        site ? link(doc, site, `open ${name}`, 'btn primary', true) : null,
        link(doc, etherscanAddr(addr), 'contract', 'btn', true),
        source ? link(doc, source, 'source', 'btn', true) : null)));
  place(root, page(doc, c, 'app-view', name, head,
    topUsersBox(doc, c, addr, d.feed),
    h(doc, 'h2', { class: 'section-title' }, 'feed'),
    itemsList(doc, d.feed, c, 'nothing here yet', `app:${addr}:${pageNo}`, pageNo, `#/app/${addr}`, true)));
  return { found: true, items: d.feed.length, events: d.events, launches: d.launches };
}

// A ranking with `checking`: the number of first-seen addresses it left out while their
// wallet check is pending (the page says so rather than claiming they are not there).
function withChecking(list, ok) { list.checking = ok.checking(); return list; }
const checkingText = (n) => `checking ${n === 1 ? 'one more address' : `${n} more addresses`} for wallets…`;

// The ten wallets with the most events in an app, per period counted back from now.
export const TOP_USERS = 10;
export const TOP_PERIODS = [
  { key: 'week', label: 'last week', secs: 7 * 24 * 3600 },
  { key: 'month', label: 'last month', secs: 30 * 24 * 3600 },
  { key: 'all', label: 'all time', secs: null },
];
export function topUsers(c, feed, period = 'week', max = TOP_USERS) {
  const p = TOP_PERIODS.find((x) => x.key === period) || TOP_PERIODS[0];
  const since = p.secs == null ? null : c.now - p.secs;
  const counts = new Map();
  const ok = rankableWallets(c);
  for (const e of feed || []) {
    if (e?.kind !== 'event') continue;
    const who = personOf(e);
    if (!ok(who)) continue;
    const t = num(e.time);
    if (since != null && (t == null || t < since)) continue;
    const r = counts.get(who) || { addr: who, count: 0, last: -1 };
    r.count++; r.last = Math.max(r.last, num(e.block) ?? -1);
    counts.set(who, r);
  }
  ok.flush();
  return withChecking([...counts.values()].sort((x, y) => (y.count - x.count) || (y.last - x.last) || (x.addr < y.addr ? -1 : 1)).slice(0, max), ok);
}
const topTab = new Map(); // app -> chosen period, kept across redraws
function topUsersBox(doc, c, addr, feed) {
  const chosen = topTab.get(addr) || 'week';
  const id = (k) => `top-${addr.slice(2, 10)}-${k}`;
  const tabs = h(doc, 'div', { class: 'tabs top-tabs', role: 'tablist', 'aria-label': 'top users period' });
  const box = h(doc, 'section', { class: 'box top-users', 'aria-labelledby': `${id('h')}` },
    h(doc, 'h2', { class: 'box-title', id: id('h') }, 'top users'), tabs);
  const btns = [];
  for (const p of TOP_PERIODS) {
    const on = p.key === chosen;
    const b = h(doc, 'button', { type: 'button', class: `tab${on ? ' on' : ''}`, role: 'tab', id: id(`t-${p.key}`),
      'aria-selected': String(on), 'aria-controls': id(`p-${p.key}`), tabindex: on ? '0' : '-1' }, p.label);
    btns.push(b); tabs.appendChild(b);
    const ranked = topUsers(c, feed, p.key);
    const panel = h(doc, 'div', { class: 'top-panel', role: 'tabpanel', id: id(`p-${p.key}`), 'aria-labelledby': id(`t-${p.key}`), hidden: on ? null : '' },
      ranked.length ? h(doc, 'ol', { class: 'top-list' }, ...ranked.map((r, i) => h(doc, 'li', { class: 'top-row' },
        h(doc, 'span', { class: 'rank label' }, String(i + 1)), avatar(doc, r.addr),
        walletLink(doc, r.addr, c.names, 'name'),
        h(doc, 'span', { class: 'count label' }, plural(r.count, 'event')))))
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
  const made = Object.entries(c.apps)
    .filter(([a, app]) => isAddress(a) && makerOf(app) === who)
    .map(([a]) => lc(a));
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
  return { made, did, groups, isApp: Boolean(c.apps[who]) };
}

// which by-app groups the visitor opened or closed, kept until the page is reloaded
const openGroups = new Map();

// ---------- ordered (jobs ordered from the swarm, Intake contract) ----------

/** This address's orders, newest first; null while they are still being read. */
export function ordersOf(c, addr) {
  if (!c.orders) return null;
  const who = lc(addr);
  return c.orders.filter((o) => lc(o?.payer) === who);
}

function orderedView(doc, c, addr, made, ordered) {
  const out = [];
  if (made.length) {
    const week = c.now - 7 * 24 * 3600;
    out.push(h(doc, 'section', { class: 'strip made-strip', 'aria-labelledby': 'made-title' },
      h(doc, 'div', { class: 'strip-head' }, h(doc, 'h2', { class: 'strip-title', id: 'made-title' }, 'apps this wallet made')),
      h(doc, 'ul', { class: 'cards made-cards' }, ...made.map((a) => appCard(doc, {
        addr: a, app: c.apps[a],
        recent: c.events.filter((e) => lc(e?.app) === a && (num(e.time) ?? 0) >= week && !['Approval', 'ApprovalForAll', 'Transfer', 'BatchMetadataUpdate', 'MetadataUpdate'].includes(e.event)).length,
      }, c.media)))));
  }
  out.push(h(doc, 'h2', { class: 'section-title' }, 'jobs ordered from the swarm',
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
  out.push(h(doc, 'ol', { class: 'items orders' }, ...ordered.slice(0, n).map((o) => orderItem(doc, o, c))));
  out.push(moreButton(doc, ordered.length - n, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); }));
  return out;
}

/** How far the Intake history has been read, when it is not complete: a status line with a retry. */
export function ordersNote(doc, c) {
  const st = c.ordersStatus;
  if (st === 'live' || !c.orders) return null;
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

/** "{person} ordered a job from the swarm", the time, a transaction link; the kind and the ask when readable. */
export function orderItem(doc, o, c) {
  const who = lc(o.payer);
  const person = c.apps[who] ? link(doc, `#/app/${who}`, appName(c.apps, who), 'who') : walletLink(doc, who, c.names);
  const t = txUrl(o.tx);
  return h(doc, 'li', { class: 'item order', 'data-key': `order:${lc(o.tx)}:${num(o.i) ?? 0}` },
    h(doc, 'div', { class: 'row' }, avatar(doc, who),
      h(doc, 'div', { class: 'body' },
        h(doc, 'p', { class: 'sentence' }, person, ' ordered a job from the swarm'),
        h(doc, 'p', { class: 'sub' },
          o.kind ? `${o.kind} · ` : null,
          h(doc, 'span', { 'data-time': num(o.time), title: `block ${o.block}` }, timeText(o.time, c.now))),
        typeof o.text === 'string' && o.text ? h(doc, 'p', { class: 'ask' }, o.text) : null)),
    t ? h(doc, 'p', { class: 'quiet' }, link(doc, t, 'transaction', 'q', true)) : null);
}

function groupLabel(g) {
  return [g.made ? 'made it' : null, plural(g.count, 'event')].filter(Boolean).join(' · ');
}

export function renderProfile(root, state, addr, pageNo = 1, only = null, view = 'latest') {
  const doc = root.ownerDocument;
  const c = ctx(state);
  const label = walletLabel(addr, c.names);
  setTitle(doc, label);
  const { made, did, groups, isApp } = profileData(state, addr);
  // The zero address and known token/protocol contracts are not people.
  const zero = lc(addr) === '0x' + '0'.repeat(40);
  const contract = !isApp && !zero && isKnownContract(addr);
  const kind = isApp || contract ? 'contract' : zero ? null : 'wallet';
  const mints = did.filter(isMint).length;
  const facts = [
    made.length ? `made ${plural(made.length, 'app')}` : null,
    plural(did.length, 'event'),
    mints ? plural(mints, 'mint') : null,
    `in ${plural(groups.filter((g) => g.count).length, 'app')}`,
  ].filter(Boolean).join(' · ');
  const head = h(doc, 'div', { class: 'head profile-head' },
    avatar(doc, addr, 'avatar avatar-lg'),
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title', 'data-wallet': isWallet(c.apps, addr) ? lc(addr) : null }, label),
      label !== shortAddr(addr) ? h(doc, 'p', { class: 'label' }, shortAddr(addr)) : null,
      isApp ? h(doc, 'p', { class: 'label' }, 'this address is the app ', link(doc, `#/app/${addr}`, appName(c.apps, addr), 'name')) : null,
      zero ? h(doc, 'p', { class: 'label' }, 'the zero address is not a wallet: it stands for "nobody" in mints and burns') : null,
      contract ? h(doc, 'p', { class: 'label' }, 'this address is a contract (a token or protocol), not a person') : null,
      h(doc, 'p', { class: 'label counts' }, facts),
      kind ? h(doc, 'div', { class: 'links' }, link(doc, etherscanAddr(addr), kind, 'btn', true)) : null));
  const base = `#/profile/${addr}`;

  // one app's full history for this person, paged
  const g1 = only ? groups.find((g) => g.app === only) : null;
  if (only) {
    const name = appName(c.apps, only);
    const parts = [head,
      h(doc, 'div', { class: 'links pad' }, link(doc, `${base}?view=apps`, '← all apps', 'btn')),
      h(doc, 'h2', { class: 'section-title' }, link(doc, `#/app/${only}`, name, 'name'),
        g1 ? h(doc, 'span', { class: 'label' }, groupLabel(g1)) : null)];
    const feed = g1 ? g1.feed : [];
    const pg = pageOf(feed.length, pageNo);
    parts.push(itemsList(doc, feed, c, `nothing in ${name} in this snapshot`, `profile:${addr}:${only}:${pageNo}`, pageNo, `${base}?app=${only}`));
    place(root, page(doc, c, 'profile-view', label, ...parts));
    return { groups: groups.length, events: did.length, made: made.length, app: only, rows: feed.length, page: pg.pageNo, pages: pg.pages };
  }

  // two views: everything newest first (default), or grouped by app
  const tab = (key, text, href) => h(doc, 'a', { href, class: `tab${view === key ? ' on' : ''}`, 'aria-current': view === key ? 'page' : null }, text);
  const ordered = ordersOf(c, addr);
  const toggle = h(doc, 'nav', { class: 'tabs', 'aria-label': 'profile view' },
    tab('latest', 'latest', base), tab('apps', 'by app', `${base}?view=apps`),
    ordered && ordered.length ? tab('ordered', 'ordered', `${base}?view=ordered`) : null);
  if (view === 'ordered') {
    place(root, page(doc, c, 'profile-view', label, head, toggle, ...orderedView(doc, c, addr, made, ordered)));
    return { groups: groups.length, events: did.length, made: made.length, view: 'ordered', orders: ordered ? ordered.length : null };
  }
  if (view !== 'apps') {
    const feed = buildFeed(made.length ? Object.fromEntries(made.map((a) => [a, c.apps[a]])) : {}, did);
    place(root, page(doc, c, 'profile-view', label, head, toggle,
      itemsList(doc, feed, c, 'nothing made or done in this snapshot', `profile:${addr}:latest`)));
    return { groups: groups.length, events: did.length, made: made.length, view: 'latest', rows: feed.length };
  }

  // by app: each app with its newest rows and a link to the rest
  const parts = [head, toggle];
  const pg = pageOf(groups.length, pageNo, GROUP_PAGE);
  if (!groups.length) parts.push(h(doc, 'p', { class: 'empty' }, 'nothing made or done in this snapshot'));
  const nav = pager(doc, pg, base, ['view=apps'], ['first', '← back', 'more apps →', 'last'], 'apps');
  parts.push(nav);
  let shown = 0;
  groups.slice(pg.start, pg.end).forEach((g, idx) => {
    const name = appName(c.apps, g.app);
    const grouped = groupFeed(g.feed, c.apps);
    // Groups start collapsed (app name and count in the black header), except the first one.
    const key = `${lc(addr)}:${g.app}`;
    const open = openGroups.has(key) ? openGroups.get(key) : idx === 0 && pg.pageNo === 1;
    const bodyId = `grp-${lc(addr).slice(2, 8)}-${g.app.slice(2, 12)}`;
    const body = h(doc, 'div', { class: 'group-body', id: bodyId, hidden: open ? null : '' });
    let built = false;
    const build = () => {
      if (built) return; built = true;
      const ol = fillList(doc, h(doc, 'ol', { class: 'items' }), grouped.slice(0, GROUP_ROWS), c.apps, c.media, c.names, c.now);
      const rest = grouped.length - GROUP_ROWS;
      body.appendChild(g.feed.length ? ol : h(doc, 'p', { class: 'empty' }, 'nothing yet'));
      body.appendChild(h(doc, 'p', { class: 'quiet group-links' },
        rest > 0 ? link(doc, `${base}?app=${g.app}`, `all ${grouped.length} in ${name}`, 'q') : null,
        link(doc, `#/app/${g.app}`, `${name} app page`, 'q')));
    };
    if (open) { build(); shown += Math.min(GROUP_ROWS, grouped.length); }
    const btn = h(doc, 'button', { type: 'button', class: 'group-toggle', 'aria-expanded': String(open), 'aria-controls': bodyId },
      h(doc, 'span', { class: 'name' }, name), h(doc, 'span', { class: 'label' }, groupLabel(g)));
    btn.addEventListener?.('click', () => {
      const now = btn.getAttribute('aria-expanded') !== 'true';
      if (now) { build(); body.removeAttribute('hidden'); } else body.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', String(now));
      openGroups.set(key, now);
      globalThis.appcaster?.namesSoon?.();
    });
    parts.push(h(doc, 'section', { class: 'group', 'aria-label': name },
      h(doc, 'h2', { class: 'section-title group-head' }, btn), body));
  });
  if (nav) parts.push(pager(doc, pg, base, ['view=apps'], ['first', '← back', 'more apps →', 'last'], 'apps'));
  place(root, page(doc, c, 'profile-view', label, ...parts));
  return { groups: groups.length, events: did.length, made: made.length, page: pg.pageNo, pages: pg.pages, shown };
}

// ---------- people ----------

export const PERIODS = [
  { key: 'day', label: 'last 24 hours', secs: 24 * 3600 },
  { key: 'week', label: 'last week', secs: 7 * 24 * 3600 },
  { key: 'month', label: 'last month', secs: 30 * 24 * 3600 },
  { key: 'all', label: 'all time', secs: null },
];

// Wallets only (never the zero address, a listed app contract or a known token/protocol
// contract), ranked by visible events in the period, counted back from now. Every event
// counts; grouping by transaction is how the feed shows them, not how they are counted.
export function rankPeople(state, period = 'all') {
  const c = ctx(state);
  const p = PERIODS.find((x) => x.key === period) || PERIODS[3];
  const since = p.secs == null ? null : c.now - p.secs;
  const map = new Map();
  const ok = rankableWallets(c);
  for (const e of visibleEvents(c.events)) {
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
  return withChecking([...map.values()].sort((x, y) => (y.count - x.count) || ((y.last?.block ?? -1) - (x.last?.block ?? -1)) || (x.addr < y.addr ? -1 : 1)), ok);
}

// Builders: wallets ranked by the jobs they ordered from the swarm (Intake) in the period.
// Wallets only: never an app contract, a known contract or a payer that is a contract (Safes and
// other smart wallets stay wallets; first-seen payers are checked live first). No amounts.
export function rankBuilders(state, period = 'all') {
  const c = ctx(state);
  if (!c.orders) return null;
  const p = PERIODS.find((x) => x.key === period) || PERIODS[3];
  const since = p.secs == null ? null : c.now - p.secs;
  const map = new Map();
  const ok = rankableWallets(c);
  for (const o of c.orders) {
    const who = lc(o?.payer);
    if (!ok(who)) continue;
    const t = num(o.time);
    if (since != null && (t == null || t < since)) continue;
    const r = map.get(who) || { addr: who, count: 0, kinds: new Map(), last: -1 };
    r.count++; r.last = Math.max(r.last, num(o.block) ?? -1);
    if (o.kind) r.kinds.set(o.kind, (r.kinds.get(o.kind) || 0) + 1);
    map.set(who, r);
  }
  ok.flush();
  return withChecking([...map.values()].sort((x, y) => (y.count - x.count) || (y.last - x.last) || (x.addr < y.addr ? -1 : 1)), ok);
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
    ...[['users', 'users'], ['builders', 'builders']].map(([k, text]) => h(doc, 'a', { href: peopleHref(k, p.key),
      class: `tab${k === who ? ' on' : ''}`, 'aria-current': k === who ? 'page' : null }, text)));
  const periodTabs = h(doc, 'nav', { class: 'tabs', 'aria-label': 'period' },
    ...PERIODS.map((x) => h(doc, 'a', { href: peopleHref(who, x.key),
      class: `tab${x.key === p.key ? ' on' : ''}`, 'aria-current': x.key === p.key ? 'page' : null }, x.label)));
  if (who === 'builders') {
    const ranked = rankBuilders(state, p.key);
    const head = h(doc, 'div', { class: 'head' },
      h(doc, 'div', { class: 'head-body' },
        h(doc, 'h1', { class: 'title' }, 'people'),
        h(doc, 'p', { class: 'label counts' }, ranked
          ? `${plural(ranked.length, 'wallet')} ordered jobs from the swarm in the ${p.label === 'all time' ? 'intake’s whole history' : p.label} · ranked by jobs ordered`
          : 'reading jobs ordered from the swarm…')));
    const key = `builders:${p.key}`;
    const n = shownFor(key);
    let list;
    if (!ranked) list = h(doc, 'div', null, h(doc, 'p', { class: 'empty' }, c.ordersStatus === 'error' ? 'could not read the orders right now' : 'reading orders…'),
      c.ordersStatus === 'error' ? retryOrders(doc, c) : null);
    else if (!ranked.length) list = h(doc, 'p', { class: 'empty' }, ranked.checking ? checkingText(ranked.checking)
      : c.ordersStatus === 'live' ? `no one ordered a job in the ${p.label}` : `no orders in the ${p.label} up to block ${c.ordersTo ?? '?'}`);
    else {
      list = h(doc, 'ol', { class: 'people' });
      ranked.slice(0, n).forEach((r, i) => {
        const kinds = [...r.kinds.entries()].sort((x, y) => (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1)).slice(0, 3);
        list.appendChild(h(doc, 'li', { class: 'person' },
          h(doc, 'span', { class: 'rank label' }, String(i + 1)),
          avatar(doc, r.addr),
          h(doc, 'div', { class: 'person-body' }, walletLink(doc, r.addr, c.names, 'name'),
            kinds.length ? h(doc, 'p', { class: 'apps-line' }, kinds.map(([k, v]) => `${k} ${v}`).join(' · ')) : null),
          h(doc, 'span', { class: 'count label' }, plural(r.count, 'job'))));
      });
    }
    const more = ranked && ranked.length ? moreButton(doc, ranked.length - n, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); }) : null;
    const checking = ranked && ranked.length && ranked.checking ? h(doc, 'p', { class: 'empty checking', role: 'status' }, checkingText(ranked.checking)) : null;
    place(root, page(doc, c, 'people-view', 'people', head, kindSwitch, periodTabs, ranked ? ordersNote(doc, c) : null, list, checking, more));
    return { people: ranked ? ranked.length : null, shown: ranked ? Math.min(n, ranked.length) : 0, period: p.key, who };
  }
  const ranked = rankPeople(state, p.key);
  const head = h(doc, 'div', { class: 'head' },
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, 'people'),
      h(doc, 'p', { class: 'label counts' }, `${plural(ranked.length, 'wallet')} active in the ${p.label === 'all time' ? 'snapshot and since' : p.label} · ranked by events in that time`)));
  const key = `people:${p.key}`;
  const n = shownFor(key);
  let list;
  if (!ranked.length) list = h(doc, 'p', { class: 'empty' }, ranked.checking ? checkingText(ranked.checking) : `no one in the ${p.label}`);
  else {
    list = h(doc, 'ol', { class: 'people' });
    ranked.slice(0, n).forEach((r, i) => {
      const top = [...r.apps.entries()].sort((x, y) => (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1)).slice(0, 3);
      const appsLine = h(doc, 'p', { class: 'apps-line' });
      top.forEach(([a, k], j) => {
        if (j) appsLine.appendChild(doc.createTextNode(' · '));
        appsLine.appendChild(link(doc, `#/app/${a}`, appName(c.apps, a), 'name'));
        appsLine.appendChild(doc.createTextNode(` ${k}`));
      });
      if (r.apps.size > 3) appsLine.appendChild(doc.createTextNode(` · +${r.apps.size - 3} more`));
      list.appendChild(h(doc, 'li', { class: 'person' },
        h(doc, 'span', { class: 'rank label' }, String(i + 1)),
        avatar(doc, r.addr),
        h(doc, 'div', { class: 'person-body' }, walletLink(doc, r.addr, c.names, 'name'), appsLine),
        h(doc, 'span', { class: 'count label' }, `${plural(r.count, 'event')}${r.mints ? ` · ${plural(r.mints, 'mint')}` : ''}`)));
    });
  }
  const more = ranked.length ? moreButton(doc, ranked.length - n, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); }) : null;
  const checking = ranked.length && ranked.checking ? h(doc, 'p', { class: 'empty checking', role: 'status' }, checkingText(ranked.checking)) : null;
  place(root, page(doc, c, 'people-view', 'people', head, kindSwitch, periodTabs, list, checking, more));
  return { people: ranked.length, shown: Math.min(n, ranked.length), period: p.key, who: 'users' };
}

// ---------- router ----------

export function route(hash, root, state) {
  const r = parseRoute(hash);
  if (!r || !root) return false;
  const doc = root.ownerDocument;
  if (r.page === 'app') renderApp(root, state, r.addr, r.pageNo);
  else if (r.page === 'profile') renderProfile(root, state, r.addr, r.pageNo, r.app || null, r.view);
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
  ns.views = { renderApp, renderProfile, renderPeople, rankPeople, rankBuilders, topUsers, ordersOf, profileData, appData, parseRoute, attributedPerson, makerOf, pageOf };
  if (typeof ns.redraw === 'function') { try { ns.redraw(); } catch { /* home redraws on its own */ } }
  return ns;
}

if (typeof window !== 'undefined') register(window);
