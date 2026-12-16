// appcaster: the profile page, its own chunk (loaded by views.mjs route() on the first visit to it).

import { h, link, img, previewOf, buildFeed, appName, walletLabel, shortAddr, etherscanAddr, isMint, appIcon, cleanDesc, withNotes } from './home.mjs';

import { groupFeed, fillList, isWallet, isKnownContract, NOTES } from './feed.mjs';
import { avatar } from './names.mjs';

import { GROUP_PAGE, GROUP_ROWS, ctx, pageSide, itemsList, jobsOf, lc, openGroups, ordersOf, page, pageOf, pager, place, plural, profileData, setTitle, orderedView } from './views.mjs';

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
  const facts = [
    made.length ? `made ${plural(made.length, 'app')}` : null,
    plural(total ?? did.length, 'event'),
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
      h(doc, 'p', { class: 'label counts head-counts' }, facts),
      kind ? h(doc, 'p', { class: 'label-links' }, link(doc, etherscanAddr(addr), `${kind} on etherscan ↗`, 'q', true)) : null));
  const base = `#/profile/${addr}`;
  // the right column: what the page already sums up (its counts, the apps used with their counts, the apps built)
  const used = groups.filter((g) => g.count);
  const appLine = (a, extra) => h(doc, 'li', { class: 'top-row' },
    h(doc, 'a', { href: `#/app/${a}`, class: 'name nm' }, appIcon(doc, c.apps, a), h(doc, 'span', null, appName(c.apps, a))), extra);
  const side = h(doc, 'aside', { class: 'side', 'aria-label': 'summary' },
    h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-sum' }, h(doc, 'h2', { class: 'box-title', id: 'side-sum' }, 'summary'),
      h(doc, 'p', { class: 'label counts' }, facts)),
    used.length ? h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-used' }, h(doc, 'h2', { class: 'box-title', id: 'side-used' }, 'apps used'),
      h(doc, 'ul', { class: 'top-list' }, ...used.slice(0, 6).map((g) => appLine(g.app, h(doc, 'span', { class: 'count label' }, plural(g.count, 'event'))))),
      used.length > 6 ? link(doc, `${base}?view=apps`, `all ${used.length} apps →`, 'box-link') : null) : null,
    made.length ? h(doc, 'section', { class: 'box', 'aria-labelledby': 'side-made' }, h(doc, 'h2', { class: 'box-title', id: 'side-made' }, 'apps built'),
      h(doc, 'ul', { class: 'top-list' }, ...made.slice(0, 6).map((a) => appLine(a, null)))) : null);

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
    parts.push(itemsList(doc, feed, c, `nothing in ${name} in this snapshot`, `profile:${addr}:${only}:${pageNo}`, pageNo, `${base}?app=${only}`, false, { wallet: addr, app: only }));
    place(root, pageSide(doc, c, 'profile-view', label, side, ...parts));
    return { groups: groups.length, events: did.length, made: made.length, app: only, rows: feed.length, page: pg.pageNo, pages: pg.pages };
  }

  // two views: everything newest first (default), or grouped by app
  const tab = (key, text, href) => h(doc, 'a', { href, class: `tab${view === key ? ' on' : ''}`, 'aria-current': view === key ? 'page' : null }, text);
  const ordered = ordersOf(c, addr);
  const toggle = h(doc, 'nav', { class: 'tabs', 'aria-label': 'profile view' },
    // by app from the snapshot's counts too: a wallet whose group kept none of its events still has apps
    tab('latest', 'latest', base), did.length || groups.some((g) => g.count) ? tab('apps', 'by app', `${base}?view=apps`) : null,
    (ordered && ordered.length) || made.length || jobsOf(c, addr).length ? tab('built', 'built', `${base}?view=built`) : null);
  if (view === 'built') {
    place(root, pageSide(doc, c, 'profile-view', label, side, head, toggle, ...orderedView(doc, c, addr, made, ordered)));
    return { groups: groups.length, events: did.length, made: made.length, view: 'built', orders: ordered ? ordered.length : null };
  }
  if (view !== 'apps') {
    const feed = withNotes(buildFeed(made.length ? Object.fromEntries(made.map((a) => [a, c.apps[a]])) : {}, did), nb.rows);
    const postsBox = posts.length ? h(doc, 'section', { class: 'posts', 'aria-labelledby': 'posts-h' },
      h(doc, 'h2', { class: 'section-title', id: 'posts-h' }, 'posts'),
      fillList(doc, h(doc, 'ol', { class: 'items' }), posts.slice().sort((x, y) => y.block - x.block || (y.note?.logIndex ?? 0) - (x.note?.logIndex ?? 0)), c.apps, c.media, c.names, c.now, { view: { wallet: addr } })) : null;
    place(root, pageSide(doc, c, 'profile-view', label, side, head, toggle, postsBox,
      posts.length ? h(doc, 'h2', { class: 'section-title' }, 'activity') : null,
      itemsList(doc, feed, c, 'nothing made or done in this snapshot', `profile:${addr}:latest`, 1, null, false, { wallet: addr })));
    return { groups: groups.length, events: did.length, made: made.length, view: 'latest', rows: feed.length, posts: posts.length };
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

