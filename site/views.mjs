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
  replaceStatus, captureFocus, restoreFocus,
} from './home.mjs';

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
    return r;
  }
  if (s === '/people') return { page: 'people', pageNo };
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
  };
}

// One page of `total` rows: {pageNo (clamped), pages, start, end}.
export function pageOf(total, pageNo, size = PAGE) {
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, num(pageNo) ?? 1), pages);
  const start = (p - 1) * size;
  return { pageNo: p, pages, start, end: Math.min(total, start + size), total };
}

function pageHref(base, query, p) {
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

// One page of feed rows plus its pager.
function itemsPage(doc, items, c, emptyText, pageNo, base, query) {
  if (!items.length) return [h(doc, 'p', { class: 'empty' }, emptyText)];
  const pg = pageOf(items.length, pageNo);
  const ol = h(doc, 'ol', { class: 'items', start: pg.start + 1 });
  for (const it of items.slice(pg.start, pg.end)) ol.appendChild(feedItem(doc, it, c.apps, c.media, c.names, c.now));
  const nav = pager(doc, pg, base, query);
  return [nav, ol, nav ? pager(doc, pg, base, query) : null];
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
  const feed = buildFeed(app ? { [a]: app } : {}, own);
  const events = feed.filter((i) => i.kind === 'event');
  const people = new Set(events.map(personOf));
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
      d.maker ? h(doc, 'p', { class: 'label maker' }, 'made by ', link(doc, `#/profile/${d.maker}`, walletLabel(d.maker, c.names), 'name')) : null,
      h(doc, 'div', { class: 'links' },
        site ? link(doc, site, 'open', 'btn primary', true) : null,
        link(doc, etherscanAddr(addr), 'contract', 'btn', true),
        source ? link(doc, source, 'source', 'btn', true) : null)));
  const pg = pageOf(d.feed.length, pageNo);
  place(root, page(doc, c, 'app-view', name, head,
    h(doc, 'h2', { class: 'section-title' }, 'feed'),
    itemsPage(doc, d.feed, c, 'nothing here yet', pg.pageNo, `#/app/${addr}`, [])));
  return { found: true, items: d.feed.length, events: d.events, launches: d.launches, page: pg.pageNo, pages: pg.pages,
    shown: pg.end - pg.start };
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
  const byApp = new Map();
  for (const a of made) byApp.set(a, { app: a, made: true, events: [] });
  for (const e of did) {
    const a = lc(e.app);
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

function groupLabel(g) {
  return [g.made ? 'made it' : null, plural(g.count, 'event')].filter(Boolean).join(' · ');
}

export function renderProfile(root, state, addr, pageNo = 1, only = null) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  const label = walletLabel(addr, c.names);
  setTitle(doc, label);
  const { made, did, groups, isApp } = profileData(state, addr);
  const mints = did.filter(isMint).length;
  const facts = [
    made.length ? `made ${plural(made.length, 'app')}` : null,
    plural(did.length, 'event'),
    mints ? plural(mints, 'mint') : null,
    `in ${plural(groups.filter((g) => g.count).length, 'app')}`,
  ].filter(Boolean).join(' · ');
  const head = h(doc, 'div', { class: 'head profile-head' },
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, label),
      label !== shortAddr(addr) ? h(doc, 'p', { class: 'label' }, shortAddr(addr)) : null,
      isApp ? h(doc, 'p', { class: 'label' }, 'this address is the app ', link(doc, `#/app/${addr}`, appName(c.apps, addr), 'name')) : null,
      h(doc, 'p', { class: 'label counts' }, facts),
      h(doc, 'div', { class: 'links' }, link(doc, etherscanAddr(addr), isApp ? 'contract' : 'wallet', 'btn', true))));
  const base = `#/profile/${addr}`;

  // one app's full history for this person, paged
  const g1 = only ? groups.find((g) => g.app === only) : null;
  if (only) {
    const name = appName(c.apps, only);
    const parts = [head,
      h(doc, 'div', { class: 'links pad' }, link(doc, base, '← all apps', 'btn')),
      h(doc, 'h2', { class: 'section-title' }, link(doc, `#/app/${only}`, name, 'name'),
        g1 ? h(doc, 'span', { class: 'label' }, groupLabel(g1)) : null)];
    const feed = g1 ? g1.feed : [];
    const pg = pageOf(feed.length, pageNo);
    parts.push(itemsPage(doc, feed, c, `nothing in ${name} in this snapshot`, pg.pageNo, base, [`app=${only}`]));
    place(root, page(doc, c, 'profile-view', label, ...parts));
    return { groups: groups.length, events: did.length, made: made.length, app: only, rows: feed.length,
      page: pg.pageNo, pages: pg.pages, shown: pg.end - pg.start };
  }

  // overview: each app with its newest rows and a link to the rest
  const parts = [head];
  const pg = pageOf(groups.length, pageNo, GROUP_PAGE);
  if (!groups.length) parts.push(h(doc, 'p', { class: 'empty' }, 'nothing made or done in this snapshot'));
  const nav = pager(doc, pg, base, [], ['first', '← back', 'more apps →', 'last'], 'apps');
  parts.push(nav);
  let shown = 0;
  for (const g of groups.slice(pg.start, pg.end)) {
    const name = appName(c.apps, g.app);
    const ol = h(doc, 'ol', { class: 'items' });
    for (const it of g.feed.slice(0, GROUP_ROWS)) { ol.appendChild(feedItem(doc, it, c.apps, c.media, c.names, c.now)); shown++; }
    const rest = g.feed.length - GROUP_ROWS;
    parts.push(h(doc, 'section', { class: 'group', 'aria-label': name },
      h(doc, 'h2', { class: 'section-title' },
        link(doc, `#/app/${g.app}`, name, 'name'),
        h(doc, 'span', { class: 'label' }, groupLabel(g))),
      g.feed.length ? ol : h(doc, 'p', { class: 'empty' }, 'nothing yet'),
      rest > 0 ? h(doc, 'div', { class: 'links pad' },
        link(doc, `${base}?app=${g.app}`, `all ${g.feed.length} in ${name} →`, 'btn more')) : null));
  }
  if (nav) parts.push(pager(doc, pg, base, [], ['first', '← back', 'more apps →', 'last'], 'apps'));
  place(root, page(doc, c, 'profile-view', label, ...parts));
  return { groups: groups.length, events: did.length, made: made.length, page: pg.pageNo, pages: pg.pages, shown };
}

// ---------- people ----------

// Everyone events are attributed to, ranked by visible events. The counts add up
// to the number of visible events: a contract (an app too) is ranked when it is
// the attributed person, exactly as the feed names it.
export function rankPeople(state) {
  const c = ctx(state);
  const map = new Map();
  for (const e of visibleEvents(c.events)) {
    const p = personOf(e);
    if (!isAddress(p)) continue;
    const r = map.get(p) || { addr: p, count: 0, mints: 0, apps: new Map(), last: null, isApp: Boolean(c.apps[p]) };
    r.count++;
    if (isMint(e)) r.mints++;
    const a = lc(e.app);
    r.apps.set(a, (r.apps.get(a) || 0) + 1);
    const b = num(e.block);
    if (b != null && (r.last == null || b > r.last.block)) r.last = { block: b, time: num(e.time) };
    map.set(p, r);
  }
  return [...map.values()].sort((x, y) => (y.count - x.count) || ((y.last?.block ?? -1) - (x.last?.block ?? -1)) || (x.addr < y.addr ? -1 : 1));
}

export function renderPeople(root, state, pageNo = 1) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  setTitle(doc, 'people');
  const ranked = rankPeople(state);
  const total = ranked.reduce((n, r) => n + r.count, 0);
  const head = h(doc, 'div', { class: 'head' },
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, 'people'),
      h(doc, 'p', { class: 'label counts' }, `${plural(ranked.length, 'address', 'addresses')} · ${plural(total, 'event')} · ranked by events`)));
  const pg = pageOf(ranked.length, pageNo);
  let list;
  if (!ranked.length) list = h(doc, 'p', { class: 'empty' }, 'no one yet');
  else {
    list = h(doc, 'ol', { class: 'people', start: pg.start + 1 });
    ranked.slice(pg.start, pg.end).forEach((r, i) => {
      const top = [...r.apps.entries()].sort((x, y) => (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1)).slice(0, 3);
      const appsLine = h(doc, 'p', { class: 'apps-line' });
      if (r.isApp) {
        appsLine.appendChild(doc.createTextNode('app: '));
        appsLine.appendChild(link(doc, `#/app/${r.addr}`, appName(c.apps, r.addr), 'name'));
        appsLine.appendChild(doc.createTextNode(' · '));
      }
      top.forEach(([a, n], j) => {
        if (j) appsLine.appendChild(doc.createTextNode(' · '));
        appsLine.appendChild(link(doc, `#/app/${a}`, appName(c.apps, a), 'name'));
        appsLine.appendChild(doc.createTextNode(` ${n}`));
      });
      if (r.apps.size > 3) appsLine.appendChild(doc.createTextNode(` · +${r.apps.size - 3} more`));
      list.appendChild(h(doc, 'li', { class: 'person' },
        h(doc, 'span', { class: 'rank label' }, String(pg.start + i + 1)),
        h(doc, 'div', { class: 'person-body' },
          link(doc, `#/profile/${r.addr}`, walletLabel(r.addr, c.names), 'name'),
          appsLine),
        h(doc, 'span', { class: 'count label' }, `${plural(r.count, 'event')}${r.mints ? ` · ${plural(r.mints, 'mint')}` : ''}`)));
    });
  }
  const labels = ['top', '← higher', 'lower →', 'bottom'];
  const nav = pager(doc, pg, '#/people', [], labels, 'ranks');
  place(root, page(doc, c, 'people-view', 'people', head, nav, list, nav ? pager(doc, pg, '#/people', [], labels, 'ranks') : null));
  return { people: ranked.length, events: total, page: pg.pageNo, pages: pg.pages, shown: pg.end - pg.start };
}

// ---------- router ----------

export function route(hash, root, state) {
  const r = parseRoute(hash);
  if (!r || !root) return false;
  const doc = root.ownerDocument;
  if (r.page === 'app') renderApp(root, state, r.addr, r.pageNo);
  else if (r.page === 'profile') renderProfile(root, state, r.addr, r.pageNo, r.app || null);
  else if (r.page === 'people') renderPeople(root, state, r.pageNo);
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
  ns.views = { renderApp, renderProfile, renderPeople, rankPeople, profileData, appData, parseRoute, attributedPerson, makerOf, pageOf };
  if (typeof ns.redraw === 'function') { try { ns.redraw(); } catch { /* home redraws on its own */ } }
  return ns;
}

if (typeof window !== 'undefined') register(window);
