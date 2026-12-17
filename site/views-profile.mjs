// appcaster: the profile page, its own chunk (loaded by views.mjs route() on the first visit to it).

import { h, link, img, previewOf, buildFeed, appName, walletLabel, shortAddr, etherscanAddr, isMint, appIcon, cleanDesc, withNotes, leadOf, safeUrl, weekRows, fadeIn, mintLoaderNow } from './home.mjs';

import { groupFeed, fillList, isWallet, isKnownContract, NOTES } from './feed.mjs';
import { avatar, pictureCandidates } from './names.mjs';
import { mintLabel, actIcon } from './feed.mjs';
import { threadInPlace, tokenSubject } from './notes.mjs';
import { mintImageSrc, storedSize, GATEWAY_WAIT_MS } from './mint-picture.mjs';
import * as COL from './collected.mjs';

import { GROUP_PAGE, GROUP_ROWS, builtJobs, ctx, pageSide, itemsList, jobsOf, lc, openGroups, ordersOf, page, pageOf, pager, place, plural, profileData, setTitle, orderedView } from './views.mjs';

function groupLabel(g) {
  return [g.made ? 'made it' : null, plural(g.count, 'event')].filter(Boolean).join(' · ');
}

export function renderProfile(root, state, addr, pageNo = 1, only = null, view = 'latest') {
  const doc = root.ownerDocument;
  const c = ctx(state);
  const label = walletLabel(addr, c.names);
  setTitle(doc, label);
  const { made, did, groups: built, isApp, total: builtTotal, mints: preMints } = profileData(state, addr);
  // the wallet's sidenotes: its notes and replies are rows (likes and hides count as its Sidenotes events, never rows)
  const nb = NOTES.ready && NOTES.by ? NOTES.by(addr) : { rows: [], posts: [], events: 0 };
  // the wallet's own posts (notes about itself), newest first: a section "posts" above the activity
  const posts = nb.posts || [];
  const allNotes = [...nb.rows, ...posts];
  let groups = built;
  if (nb.events) {
    const sn = NOTES.sidenotes;
    const had = built.find((g) => g.app === sn);
    const g = had ? { ...had, count: had.count + nb.events, feed: withNotes(had.feed, allNotes), events: [...(had.events || []), ...Array.from({ length: nb.events })] }
      : { app: sn, made: false, count: nb.events, feed: withNotes([], allNotes), events: Array.from({ length: nb.events }), latest: Math.max(-1, ...allNotes.map((x) => x.block)) };
    groups = [...built.filter((x) => x.app !== sn), g].sort((x, y) => (y.count - x.count) || ((y.latest ?? -1) - (x.latest ?? -1)) || (x.app < y.app ? -1 : 1));
  }
  const total = nb.events ? (builtTotal ?? did.length) + nb.events : builtTotal;
  // The zero address and known token/protocol contracts are not people.
  const zero = lc(addr) === '0x' + '0'.repeat(40);
  const contract = !isApp && !zero && isKnownContract(addr);
  const kind = isApp || contract ? 'contract' : zero ? null : 'wallet';
  const mints = preMints ?? did.filter(isMint).length;
  const ordered = ordersOf(c, addr);
  // the number the built tab shows above "jobs ordered" (orderedView)
  const jobs = ordered || jobsOf(c, addr).length ? builtJobs(addr, ordered || [], jobsOf(c, addr)).length : 0;
  const facts = [
    made.length ? `made ${plural(made.length, 'app')}` : null,
    jobs ? plural(jobs, 'job') : null,
    (total ?? did.length) ? plural(total ?? did.length, 'event') : null,
    mints ? plural(mints, 'mint') : null,
    groups.filter((g) => g.count).length ? `in ${plural(groups.filter((g) => g.count).length, 'app')}` : null,
  ].filter(Boolean).join(' · ');
  const head = h(doc, 'div', { class: 'head profile-head' },
    avatar(doc, addr, 'avatar avatar-lg'),
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title', 'data-wallet': isWallet(c.apps, addr) ? lc(addr) : null }, label),
      label !== shortAddr(addr) ? h(doc, 'p', { class: 'label addr' }, shortAddr(addr)) : null,
      isApp ? h(doc, 'p', { class: 'label' }, 'this address is the app ', link(doc, `#/app/${addr}`, appName(c.apps, addr), 'name')) : null,
      zero ? h(doc, 'p', { class: 'label' }, 'the zero address is not a wallet: it stands for "nobody" in mints and burns') : null,
      contract ? h(doc, 'p', { class: 'label' }, 'this address is a contract (a token or protocol), not a person') : null,
      kind ? h(doc, 'p', { class: 'label-links' }, link(doc, etherscanAddr(addr), `${kind} on etherscan ↗`, 'q', true)) : null));
  const base = `#/profile/${addr}`;
  // the right column: what the page already sums up (its counts, the apps used with their counts, the apps built)
  const used = groups.filter((g) => g.count);
  const appLine = (a, extra) => h(doc, 'li', { class: 'top-row' },
    h(doc, 'a', { href: `#/app/${a}`, class: 'name nm' }, appIcon(doc, c.apps, a), h(doc, 'span', null, appName(c.apps, a))), extra);
  // what the wallet collected (every mint to it through an indexed app) and the days it did anything (UTC)
  const col = collectedData(c, addr);
  const act = activityOf(c, addr, did, col.list, made, [...(ordered || []).map((o) => o?.time), ...jobsOf(c, addr).map((j) => j?.at)]);
  const nothing = !(total ?? did.length) && !did.length && !nb.events && !posts.length && !nb.rows.length && !made.length
    && !col.list.length && !(ordered && ordered.length) && !jobsOf(c, addr).length;
  // "nothing" is only said once both first reads have answered: the app events up to the newest block (state.eventsRead,
  // home.mjs; not set when a page is drawn without it) and the wallet's notes. The orders read since the build are part
  // of the first. Until then an empty-looking wallet may still have a mint, an app, a note or a post
  const notesKnown = Boolean(NOTES.ready && typeof NOTES.resolved === 'function' && NOTES.resolved());
  const notesFailed = Boolean(NOTES.ready && typeof NOTES.failed === 'function' && NOTES.failed());
  const events = c.state.eventsRead;
  const eventsFailed = events === 'failed';
  const eventsKnown = events === undefined || (events === 'done' && !(c.ordersStatus == null || /^(?:loading|reading)$/.test(c.ordersStatus)));
  const known = notesKnown && eventsKnown;
  const failed = [eventsFailed ? 'app events' : null, notesFailed ? 'notes' : null].filter(Boolean).join(' and ');
  const since = act.first != null ? COL.sinceWords(act.first, c.now) : null;
  const sumLine = nothing ? (known ? 'nothing yet' : failed ? `${failed} could not be read` : 'reading…')
    : [facts, since ? `since ${since}` : null].filter(Boolean).join(' · ');
  // the summary box: in the side column at a desktop width, directly under the header at a phone's (style.css)
  const sumBox = (where) => h(doc, 'section', { class: `box box-sum sum-${where}`, 'aria-labelledby': `${where}-sum` },
    h(doc, 'h2', { class: 'box-title', id: `${where}-sum` }, 'summary'),
    h(doc, 'p', { class: 'label counts' }, sumLine),
    activityStrip(doc, act.strip));
  const side = h(doc, 'aside', { class: 'side', 'aria-label': 'summary' },
    sumBox('side'),
    used.length ? h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-used' }, h(doc, 'h2', { class: 'box-title', id: 'side-used' }, 'apps used'),
      h(doc, 'ul', { class: 'top-list' }, ...used.slice(0, 6).map((g) => appLine(g.app, h(doc, 'span', { class: 'count label' }, plural(g.count, 'event'))))),
      used.length > 6 ? link(doc, `${base}?view=apps`, `all ${used.length} apps →`, 'box-link') : null) : null,
    made.length ? h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-made' }, h(doc, 'h2', { class: 'box-title', id: 'side-made' }, 'apps built'),
      h(doc, 'ul', { class: 'top-list' }, ...made.slice(0, 6).map((a) => appLine(a, null)))) : null);

  // one app's full history for this person, paged
  const g1 = only ? groups.find((g) => g.app === only) : null;
  if (only) {
    const name = appName(c.apps, only);
    const parts = [head, sumBox('top'),
      h(doc, 'div', { class: 'links pad' }, link(doc, `${base}?view=apps`, '← all apps', 'btn')),
      h(doc, 'h2', { class: 'section-title' }, link(doc, `#/app/${only}`, name, 'name'),
        g1 ? h(doc, 'span', { class: 'label' }, groupLabel(g1)) : null)];
    const feed = g1 ? g1.feed : [];
    const pg = pageOf(feed.length, pageNo);
    parts.push(itemsList(doc, feed, c, `nothing in ${name} in this snapshot`, `profile:${addr}:${only}:${pageNo}`, pageNo, `${base}?app=${only}`, false, { wallet: addr, app: only }));
    place(root, pageSide(doc, c, 'profile-view', label, side, ...parts));
    return { groups: groups.length, events: did.length, made: made.length, app: only, rows: feed.length, page: pg.pageNo, pages: pg.pages };
  }

  // two views: everything newest first (default), or grouped by app
  const tab = (key, text, href) => h(doc, 'a', { href, class: `tab${view === key ? ' on' : ''}`, 'aria-current': view === key ? 'page' : null }, text);
  const toggle = h(doc, 'nav', { class: 'tabs', 'aria-label': 'profile view' },
    // by app from the snapshot's counts too: a wallet whose group kept none of its events still has apps
    tab('latest', 'latest', base), tab('collected', `collected · ${COL.pieceCount(col.groups)}`, `${base}?view=collected`),
    // all four on every profile with anything on it; a tab with no rows shows its own empty words
    tab('apps', 'by app', `${base}?view=apps`), tab('built', made.length ? `built · ${made.length}` : 'built', `${base}?view=built`));
  // a wallet with nothing on appcaster: the header, its summary and three ways to start, no tabs. Until both first reads
  // have answered only the header and one quiet line; a failed read says which and offers a retry
  if (nothing && kind === 'wallet' && !known) {
    const status = failed
      ? h(doc, 'p', { class: 'empty', role: 'status' }, `${failed} could not be read. `, retryButton(doc, () => {
        if (notesFailed && typeof NOTES.retry === 'function') NOTES.retry();
        if (eventsFailed && typeof c.state.retryEvents === 'function') c.state.retryEvents();
      }))
      : h(doc, 'p', { class: 'empty', role: 'status' }, 'reading…');
    place(root, pageSide(doc, c, 'profile-view', label, null, head, status));
    return { groups: 0, events: 0, made: 0, view: failed ? 'read-failed' : 'checking', start: false };
  }
  if (nothing && kind === 'wallet') {
    place(root, pageSide(doc, c, 'profile-view', label, side, head, sumBox('top'), startBox(doc, c)));
    return { groups: 0, events: 0, made: 0, view: 'start', start: true };
  }
  if (view === 'collected') {
    place(root, pageSide(doc, c, 'profile-view', label, side, head, sumBox('top'), toggle, ...collectedView(doc, c, addr, col.groups)));
    return { groups: groups.length, events: did.length, made: made.length, view: 'collected', pieces: COL.pieceCount(col.groups), apps: col.groups.length };
  }
  if (view === 'built') {
    place(root, pageSide(doc, c, 'profile-view', label, side, head, sumBox('top'), toggle, ...orderedView(doc, c, addr, made, ordered)));
    return { groups: groups.length, events: did.length, made: made.length, view: 'built', orders: ordered ? ordered.length : null };
  }
  if (view !== 'apps') {
    const feed = withNotes(buildFeed(made.length ? Object.fromEntries(made.map((a) => [a, c.apps[a]])) : {}, did), nb.rows);
    const postsBox = posts.length ? h(doc, 'section', { class: 'posts', 'aria-labelledby': 'posts-h' },
      h(doc, 'h2', { class: 'section-title', id: 'posts-h' }, 'posts'),
      fillList(doc, h(doc, 'ol', { class: 'items' }), posts.slice().sort((x, y) => y.block - x.block || (y.note?.logIndex ?? 0) - (x.note?.logIndex ?? 0)), c.apps, c.media, c.names, c.now, { view: { wallet: addr } })) : null;
    place(root, pageSide(doc, c, 'profile-view', label, side, head, sumBox('top'), toggle, postsBox,
      posts.length ? h(doc, 'h2', { class: 'section-title' }, 'activity') : null,
      itemsList(doc, feed, c, 'nothing made or done in this snapshot', `profile:${addr}:latest`, 1, null, false, { wallet: addr })));
    return { groups: groups.length, events: did.length, made: made.length, view: 'latest', rows: feed.length, posts: posts.length };
  }

  // by app: each app with its newest rows and a link to the rest
  const parts = [head, sumBox('top'), toggle];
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
      const ol = fillList(doc, h(doc, 'ol', { class: 'items' }), grouped.slice(0, GROUP_ROWS), c.apps, c.media, c.names, c.now, { view: { wallet: addr, app: g.app } });
      const rest = grouped.length - GROUP_ROWS;
      // events counted in the snapshot but not loaded (moved to the wallet's history pages by the group cap)
      const unread = g.count > (g.events?.length ?? 0) && Boolean(c.olderOf && c.olderOf({ wallet: addr, app: g.app }) != null);
      body.appendChild(g.feed.length ? ol : h(doc, 'p', { class: 'empty' }, unread ? 'older activity not loaded yet' : 'nothing yet'));
      body.appendChild(h(doc, 'p', { class: 'quiet group-links' },
        unread ? link(doc, `${base}?app=${g.app}`, `all events in ${name}`, 'q')
          : rest > 0 ? link(doc, `${base}?app=${g.app}`, `all ${grouped.length} in ${name}`, 'q') : null,
        link(doc, `#/app/${g.app}`, `${name} app page`, 'q')));
    };
    if (open) { build(); shown += Math.min(GROUP_ROWS, grouped.length); }
    const gapp = c.apps[g.app] || {};
    const gsrc = previewOf(g.app, gapp, c.media);
    const gline = cleanDesc(gapp.description, name, gapp.name, gapp.launchSlug);
    const btn = h(doc, 'button', { type: 'button', class: 'group-toggle app-row', 'aria-expanded': String(open), 'aria-controls': bodyId },
      gsrc ? h(doc, 'span', { class: 'shot-sm' }, img(doc, gsrc, '')) : null,
      h(doc, 'span', { class: 'app-row-body' },
        h(doc, 'span', { class: 'name nm' }, appIcon(doc, c.apps, g.app), h(doc, 'span', null, name)),
        gline ? h(doc, 'span', { class: 'line' }, gline) : null),
      h(doc, 'span', { class: 'count label' }, groupLabel(g)),
      h(doc, 'span', { class: 'arrow', 'aria-hidden': 'true' }, '▾'));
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
  place(root, pageSide(doc, c, 'profile-view', label, side, ...parts));
  return { groups: groups.length, events: did.length, made: made.length, page: pg.pageNo, pages: pg.pages, shown };
}


// ---------- collected, the activity strip, three ways to start ----------

/** The wallet's collected pieces: its build-time list (data/wallet) and the mints to it the page has read since. */
export function collectedData(c, addr) {
  const who = lc(addr);
  const entry = c.pre?.wallet?.[who] || null;
  const media = { ...(entry?.media || {}), ...(c.media || {}) };
  const list = COL.mergeCollected(entry?.collected, COL.collectedOf(c.events, who));
  const groups = COL.collectedGroups(list, { media, leadOf: (a) => leadOf(c.apps, a) || a, label: (x) => mintLabel(c.apps, { app: x.app, contract: x.c }, x.id, media),
    namesOf: (x) => appNames(c, x.app),
    setOf: (a) => (a === calendarOf(c) ? COL.SWARMVENT.doors : null),
    kindOf: (a) => (a === calendarOf(c) ? 'door' : isDaily(c, a) ? 'issue' : null) });
  // a piece the build stored no name for: the name read live keeps to one line (tileOf)
  for (const g of groups) for (const p of g.pieces) { p.app = g.app; p.late = p.kind === 'piece' && !p.txt && !entry?.media?.[`mint:${p.c}:${p.id}`]?.text; }
  return { list, groups, media };
}

/** Every name an app goes by (its contracts' names, its launch slug, the name appcaster shows): a token named so is unnamed. */
function appNames(c, a) {
  const lead = leadOf(c.apps, a) || a;
  return [a, lead].flatMap((k) => [c.apps?.[k]?.name, c.apps?.[k]?.launchSlug, c.apps?.[k] ? appName(c.apps, k) : null]).filter(Boolean);
}

function retryButton(doc, onPress) {
  const b = h(doc, 'button', { type: 'button', class: 'btn retry' }, 'retry');
  b.addEventListener?.('click', onPress);
  return b;
}

/** The launch times of the apps this wallet made, as its "latest" shows them (buildFeed's launch rows). */
function launchTimes(c, made) {
  if (!made || !made.length) return [];
  return buildFeed(Object.fromEntries(made.filter((a) => c.apps?.[a]).map((a) => [a, c.apps[a]])), [])
    .filter((it) => it.kind === 'launch').map((it) => Number(it.time));
}

/**
 * The UTC days the wallet did anything appcaster shows (its events, mints, app launches, its notes, posts and likes,
 * and the dated requests its "built" tab lists: Intake orders and the explorer's jobs, `built` as unix times).
 */
export function activityOf(c, addr, did, collected, made = [], built = []) {
  const entry = c.pre?.wallet?.[lc(addr)] || null;
  const times = [...did.map((e) => Number(e.time)), ...collected.map((x) => x.t), ...launchTimes(c, made),
    ...(built || []).map((t) => (t == null || t === '' ? NaN : Number(t))),
    ...(typeof NOTES.times === 'function' ? NOTES.times(addr) : [])].filter((t) => Number.isFinite(t) && t > 0);
  const days = new Set([...(entry?.activity?.days || []), ...times.map(COL.dayOf)]);
  const firsts = [entry?.activity?.first, ...times].filter((t) => Number.isFinite(t) && t > 0);
  return { days, first: firsts.length ? Math.min(...firsts) : null, strip: COL.stripDays(days, c.now) };
}

/** 30 squares, oldest left, today right: ink on an active day, light grey on another; the count under them. */
export function activityStrip(doc, strip) {
  const on = strip.filter((d) => d.on).length;
  const words = `active on ${on} of the last ${strip.length} days`;
  return h(doc, 'div', { class: 'act-wrap' },
    h(doc, 'div', { class: 'act-strip', role: 'img', 'aria-label': `${words}, oldest day first` },
      ...strip.map((d) => h(doc, 'span', { class: d.on ? 'sq on' : 'sq', title: new Date(d.day * 86400000).toISOString().slice(0, 10) }))),
    h(doc, 'p', { class: 'act-count', 'aria-hidden': 'true' }, words));
}

// which tile's thread is open per card, and which cards show all their pieces, kept while the page is open
const OPEN_TILE = new Map();
const SHOW_ALL = new Set();

function appHref(c, a) {
  const site = safeUrl(c.apps?.[a]?.siteUrl);
  return site || `#/app/${a}`;
}

/** Whether an indexed app is The IMD Daily (its contract "IMDDaily", or its vault): it makes newspaper issues. */
function isDaily(c, a) {
  const app = c.apps?.[a];
  return Boolean(app) && /^imd ?daily( ?vault)?$/i.test(String(app.name || '').trim());
}

/** Swarmvent Calendar's lead address among the indexed apps, or null. */
function calendarOf(c) {
  return Object.keys(c.apps || {}).find((a) => /swarmvent/i.test(String(c.apps[a]?.name || '')) && leadOf(c.apps, a) === a) || null;
}

/**
 * The thread a piece opens: the one the feed opens for its representative mint, its newest copy (p.c, p.id). The
 * feed's mint row opens the token that row minted (notes.mjs rowThing), so the tile, its bubble and that row agree.
 */
function pieceSubject(p) {
  return tokenSubject(p.c, String(p.id));
}

// pictures read live that this page has already loaded once, with the address that answered (a later gateway's when
// the first failed): a redraw shows them at once from that address, without the text first
const LOADED = new Map();
/**
 * Puts a picture read live into a tile whose size is already set: the text stays until the image is loaded, then the
 * image takes its place. Its addresses are tried in the feed's order (pictureCandidates), each but the last for 8 s.
 */
function putPicture(doc, frame, src) {
  const list = [...new Set(pictureCandidates(src).map(mintImageSrc).filter(Boolean))];
  if (!list.length) return;
  const im = h(doc, 'img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
  // the frame keeps the aspect ratio it was given when the tile was made, so the image fills it and nothing moves
  const show = (url) => { LOADED.set(src, url); frame.className = 'tile-pic tile-late'; frame.replaceChildren(im); };
  const had = LOADED.get(src);
  if (had) {
    // the address that answered before; should it fail now, the addresses are tried again as on a first read
    im.addEventListener?.('error', () => { LOADED.delete(src); putPicture(doc, frame, src); }, { once: true });
    im.setAttribute('src', had); show(had); return;
  }
  fadeIn(im);
  let at = 0; let timer = null; let done = false;
  const next = () => { if (timer) clearTimeout(timer); if (done || ++at >= list.length) { done = true; return; } ask(); };
  const ask = () => { im.setAttribute('src', list[at]); timer = at < list.length - 1 ? setTimeout(next, GATEWAY_WAIT_MS) : null; };
  im.addEventListener?.('load', () => { if (done) return; done = true; if (timer) clearTimeout(timer); show(list[at]); });
  im.addEventListener?.('error', next);
  ask();
}

function tileOf(doc, c, p, onPress) {
  const subject = pieceSubject(p);
  const notes = NOTES.ready && typeof NOTES.count === 'function' ? NOTES.count(subject) : 0;
  const src = p.src ? mintImageSrc(p.src) : null;
  const sized = p.w > 0 && p.h > 0 ? [p.w, p.h] : null;
  // the tile has its size from the start: the stored picture's, else its contract's stored picture size, else square
  // (set on the frame itself, so it stays when a picture read live replaces the plain tile)
  const z = sized || storedSize(p.c) || [1, 1];
  const frame = h(doc, 'span', { class: src && sized ? 'tile-pic' : 'tile-pic tile-plain' });
  frame.style?.setProperty?.('aspect-ratio', `${z[0]} / ${z[1]}`);
  let w = p.words ? COL.tileWords(p.words) : null;
  // no picture, or one that does not load: the plain tile with the piece's own words (a wish), else its name
  // a piece whose picture and name are still being read live: an empty tile of its size and no label until they answer
  // (never the raw "#56" of a piece that turns out to be "issue #57"); "#id" only once the reads are over without a name
  const loader = src ? null : mintLoaderNow();
  let loading = Boolean(p.late && !w && loader && typeof loader.watch === 'function');
  const plain = () => {
    frame.className = `tile-pic tile-plain${w ? ' tile-words' : ''}`;
    frame.replaceChildren(loading && !w ? '' : h(doc, 'span', { class: `tile-plain-name${w?.cut ? ' cut' : ''}` }, w ? w.text : p.name));
  };
  if (src && sized) {
    // the stored picture (the event-media cache)
    const im = fadeIn(h(doc, 'img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }));
    im.setAttribute('width', String(p.w)); im.setAttribute('height', String(p.h));
    im.addEventListener?.('error', plain, { once: true });
    frame.appendChild(im);
  } else { plain(); if (src) putPicture(doc, frame, src); }
  const say = () => loading ? 'a piece, loading: open its notes' : `${p.name}${w ? `, ${w.text}${w.cut ? '…' : ''}` : ''}${p.n > 1 ? `, ${p.n} copies` : ''}${notes ? `, ${plural(notes, 'note')}` : ''}: open its notes`;
  // a name that may still be read live keeps to one line, so reading it moves nothing
  const nameEl = h(doc, 'span', { class: p.late ? 'tile-name one' : 'tile-name', title: p.late && !loading ? p.name : null }, loading ? '' : p.name);
  const btn = h(doc, 'button', { type: 'button', class: 'tile', 'aria-expanded': 'false', 'aria-label': say() },
    frame,
    h(doc, 'span', { class: 'tile-meta' },
      nameEl,
      p.n > 1 ? h(doc, 'span', { class: 'tile-copies' }, `×${p.n}`) : null,
      notes ? h(doc, 'span', { class: 'tile-notes' }, actIcon(doc, 'talk'), h(doc, 'span', null, String(notes))) : null));
  btn.addEventListener?.('click', () => onPress(p, subject, btn));
  // a piece with no stored picture (minted after the last build): its token's current tokenURI is read as the feed reads
  // a new mint's, once the tile comes near the screen; an older copy is asked when the newest one does not answer
  if (loader && typeof loader.watch === 'function') {
    // the reads are over: the label the piece has now (its name, else "#id"), in the tile and under it
    const settle = () => {
      if (!loading) return;
      loading = false; nameEl.textContent = p.name; if (p.late) nameEl.setAttribute('title', p.name);
      btn.setAttribute('aria-label', say());
      if (!frame.querySelector?.('img') && !frame.querySelector?.('.tile-plain-name')) plain();
    };
    const take = (got) => {
      if (!got || typeof got !== 'object' || got.failed === true) return false;
      const r = p.late ? COL.pieceName({ c: p.c, id: p.id, txt: p.txt }, { [`mint:${p.c}:${p.id}`]: got }, null, () => appNames(c, p.app)) : null;
      const nm = r ? r.name : p.name;
      if (nm !== p.name && nm !== `#${p.id}`) {
        p.name = nm; nameEl.textContent = nm; nameEl.setAttribute('title', nm); btn.setAttribute('aria-label', say());
        const t = frame.querySelector?.('.tile-plain-name'); if (t && !w) t.textContent = nm;
      }
      // a token with text and no image (a wish read from its tokenURI): its first 60 characters fill the plain tile now,
      // in the frame's reserved size; the label under it stays "#id"
      if (r?.words && !w) {
        p.words = r.words; w = COL.tileWords(r.words);
        if (frame.querySelector?.('.tile-plain-name')) plain();
        btn.setAttribute('aria-label', say());
      }
      if (got.src && mintImageSrc(got.src)) { const was = loading; loading = false; putPicture(doc, frame, got.src); loading = was; }
      settle();
      return true;
    };
    const ids = [...new Set([String(p.id), ...(p.ids || []).map(String)])].slice(0, 3);
    loader.watch(frame, p.c, ids[0], async (got) => {
      if (take(got)) return;
      if (!got?.failed) { settle(); return; }
      for (const id of ids.slice(1)) if (take(await loader.get(p.c, id))) return;
      settle();
    });
  }
  return btn;
}

function collectedCard(doc, c, addr, g) {
  const name = appName(c.apps, g.app);
  const cardKey = `${lc(addr)}:${g.app}`;
  const all = SHOW_ALL.has(cardKey);
  const shown = all ? g.pieces : g.pieces.slice(0, COL.SHOW_MAX);
  // the open thread sits in the grid right after the pressed tile's row (a full-width grid item), so it is next to
  // the tile on screen and in reading order; the tiles name it with aria-controls
  const threadId = `col-thread-${lc(addr).slice(2, 10)}-${g.app.slice(2, 12)}`;
  const thread = h(doc, 'li', { class: 'col-thread', id: threadId });
  const grid = h(doc, 'ul', { class: 'col-grid' });
  const tiles = new Map();
  const close = () => { OPEN_TILE.delete(cardKey); thread.replaceChildren(); thread.remove?.(); for (const b of tiles.values()) b.setAttribute('aria-expanded', 'false'); };
  const columns = () => {
    const win = doc.defaultView;
    // the grid's own columns once it is on the page; before that, the widths style.css gives (3 up to 680 px, else 5)
    const n = win && typeof win.getComputedStyle === 'function' ? String(win.getComputedStyle(grid).gridTemplateColumns || '').split(' ').filter((x) => /px$/.test(x)).length : 0;
    if (n > 0) return n;
    return win && typeof win.matchMedia === 'function' && win.matchMedia('(max-width: 680px)').matches ? 3 : 5;
  };
  // the thread goes right after the last tile of the pressed tile's row, at the grid's current column count
  let pressed = null;
  const placeThread = (btn) => {
    pressed = btn;
    const items = [...grid.children].filter((li) => li !== thread);
    const at = Math.max(0, items.findIndex((li) => li.contains?.(btn)));
    const cols = columns();
    const last = items[Math.min(items.length - 1, Math.floor(at / cols) * cols + cols - 1)];
    const next = last ? last.nextSibling : null;
    if (thread.parentNode === grid && (next === thread || (!next && grid.lastChild === thread))) return; // already there
    // moving the thread keeps its contents; the element that had focus inside it gets it back
    const active = doc.activeElement;
    const keep = active && active !== doc.body && thread.contains?.(active) ? active : null;
    if (next && next !== thread) grid.insertBefore(thread, next); else grid.appendChild(thread);
    if (keep && doc.activeElement !== keep) keep.focus?.({ preventScroll: true });
  };
  // a width change that changes the column count (a phone turned, a window resized) moves an open thread to its row
  const win0 = doc.defaultView;
  if (win0 && typeof win0.ResizeObserver === 'function') {
    let cols0 = 0;
    const ro = new win0.ResizeObserver(() => {
      if (!grid.isConnected) { if (cols0) ro.disconnect(); return; }
      const n = columns();
      if (n !== cols0) { const had = cols0; cols0 = n; if (had && thread.parentNode === grid && pressed) placeThread(pressed); }
    });
    ro.observe(grid);
  }
  const open = (p, subject, btn) => {
    if (OPEN_TILE.get(cardKey) === p.key) { close(); btn.focus?.({ preventScroll: true }); return; }
    close();
    OPEN_TILE.set(cardKey, p.key);
    btn.setAttribute('aria-expanded', 'true');
    thread.replaceChildren(h(doc, 'p', { class: 'note-meta col-thread-head' }, `notes on ${name} ${p.name}`),
      threadInPlace(doc, subject, `collected:${lc(addr)}:${p.key}`, { onEscape: () => { close(); btn.focus?.({ preventScroll: true }); } }));
    placeThread(btn);
    const win = doc.defaultView;
    if (win && typeof thread.getBoundingClientRect === 'function' && thread.getBoundingClientRect().top > (win.innerHeight || 0) - 80) thread.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };
  for (const p of shown) { const b = tileOf(doc, c, p, open); b.setAttribute('aria-controls', threadId); tiles.set(p.key, b); grid.appendChild(h(doc, 'li', null, b)); }
  const was = OPEN_TILE.get(cardKey);
  if (was && tiles.has(was)) { OPEN_TILE.delete(cardKey); const p = shown.find((x) => x.key === was); open(p, pieceSubject(p), tiles.get(was)); }
  const card = h(doc, 'section', { class: 'col-card', 'aria-label': `${name}: ${g.count}` },
    h(doc, 'div', { class: 'col-head' },
      h(doc, 'a', { href: `#/app/${g.app}`, class: 'name nm' }, appIcon(doc, c.apps, g.app), h(doc, 'span', null, name)),
      h(doc, 'span', { class: 'count label' }, g.count),
      link(doc, appHref(c, g.app), 'app ↗', 'btn col-app', appHref(c, g.app).startsWith('https://'))),
    grid);
  if (g.pieces.length > COL.SHOW_MAX && !all) {
    const more = h(doc, 'button', { type: 'button', class: 'q-btn col-more' }, `show all ${g.pieces.length}`);
    more.addEventListener?.('click', () => { SHOW_ALL.add(cardKey); const next = collectedCard(doc, c, addr, g); card.replaceWith(next); next.querySelectorAll('.tile')[COL.SHOW_MAX]?.focus?.({ preventScroll: true }); });
    card.appendChild(more);
  }
  return card;
}

/** The "collected" tab: one card per app, newest piece first, then the one grey line saying what this is. */
export function collectedView(doc, c, addr, groups) {
  if (!groups.length) return [h(doc, 'p', { class: 'empty' }, 'nothing collected yet')];
  return [h(doc, 'div', { class: 'col-cards' }, ...groups.map((g) => collectedCard(doc, c, addr, g))),
    h(doc, 'p', { class: 'col-foot' }, 'collected through apps on appcaster: minted by or delivered to this wallet. it may have moved since.')];
}

/** The most active app of the last week (counted as the feed counts it), or null. */
function weekTop(c) {
  const rows = weekRows({ ...c, events: c.events || [] }) || [];
  const n = new Map();
  for (const r of rows) { const a = leadOf(c.apps, lc(r.app)) || lc(r.app); if (c.apps?.[a]) n.set(a, (n.get(a) || 0) + 1); }
  return [...n.entries()].sort((x, y) => (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1))[0]?.[0] ?? null;
}

/** Three ways to start, on a profile with nothing on it. */
export function startBox(doc, c) {
  const cal = calendarOf(c);
  const door = cal ? COL.openDoor(c.now) : null;
  let first;
  if (cal && door != null) first = { title: "open today's door", line: `${appName(c.apps, cal)} · door ${door} is open now`, href: appHref(c, cal) };
  else {
    const top = weekTop(c);
    first = top ? { title: `try ${appName(c.apps, top)}`, line: cleanDesc(c.apps[top]?.description, appName(c.apps, top), c.apps[top]?.name, c.apps[top]?.launchSlug) || 'the most active app this week', href: appHref(c, top) } : null;
  }
  const write = h(doc, 'button', { type: 'button', class: 'btn start-btn' }, 'write');
  write.addEventListener?.('click', () => {
    if (typeof NOTES.openCompose === 'function') NOTES.openCompose();
    const win = doc.defaultView;
    if (win) win.location.hash = '#/';
  });
  const row = (n, title, line, action) => h(doc, 'li', { class: 'start-row' },
    h(doc, 'span', { class: 'start-n', 'aria-hidden': 'true' }, String(n)),
    h(doc, 'span', { class: 'start-body' }, h(doc, 'span', { class: 'start-title' }, title), h(doc, 'span', { class: 'start-line' }, line)),
    action);
  const rows = [];
  if (first) rows.push(row(rows.length + 1, first.title, first.line, link(doc, first.href, 'app ↗', 'btn start-btn', first.href.startsWith('https://'))));
  rows.push(row(rows.length + 1, 'post a note', 'on any app, token or site, or on this profile', write));
  rows.push(row(rows.length + 1, 'prompt an app', 'describe it and the swarm builds it', link(doc, 'https://explorer.imd.fun/launch', 'launch ↗', 'btn start-btn', true)));
  return h(doc, 'section', { class: 'box start-box', 'aria-labelledby': 'start-h' },
    h(doc, 'div', { class: 'start-head' }, h(doc, 'h2', { class: 'box-title', id: 'start-h' }, 'three ways to start'), h(doc, 'span', { class: 'start-note' }, 'each one shows up here')),
    h(doc, 'ol', { class: 'start-list' }, ...rows));
}
