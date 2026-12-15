// appcaster: the apps page, its own chunk (loaded by views.mjs route() on the first visit to it).

import { h, link, num, STEP } from './home.mjs';

import { moreButton } from './feed.mjs';

import { PERIODS, WEEK_S, appRow, appRows, ctx, page, place, plural, redrawSoon, setTitle, shownBy, shownFor, siteRow, sitesData, sitesPending } from './views.mjs';

export function renderApps(root, state, sort = null, filter = 'apps', period = 'week', all = false) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  setTitle(doc, 'apps');
  // show: apps (default) / sites / all; sort: most active / newest / a to z
  // ("apps with a site", an older link, shows apps with the site ones first)
  if (!['apps', 'sites', 'all', 'site'].includes(filter)) filter = 'apps';
  const show = filter === 'site' ? 'apps' : filter;
  const per = PERIODS.find((x) => x.key === period) || PERIODS[1];
  let rows = appRows(c, per.key);
  const total = rows.length;
  if (filter === 'site') rows = rows.filter((r) => r.site);
  // sites (data/sites.json, read on this page only): a hosted site linked to no app
  const sd = sitesData();
  // the directory lists every stored site, appcaster's own included (only the feed leaves it out)
  const sitesAll = show === 'all' || show === 'sites' ? (sd?.sites || []) : [];
  // hidden by default: one-version test / preview / random-id sites and older copies of a shared label
  const hiddenN = sitesAll.filter((x) => x.hide).length;
  const siteRows = sitesAll.filter((x) => all || !x.hide).map((x) => ({ ...x, isSite: true, recent: 0 }));
  if (show === 'sites') rows = [];
  // no sort in the address: sites newest first, apps and all most active first; a chosen sort is kept
  // ("most active" on sites orders by the newest update)
  if (!sort) sort = show === 'sites' ? 'new' : 'active';
  const by = { active: (x, y) => (y.recent - x.recent) || (y.n - x.n), new: (x, y) => (y.n - x.n),
    az: (x, y) => x.name.localeCompare(y.name, 'en', { sensitivity: 'base' }) };
  rows.sort(by[sort] || by.active);
  if (siteRows.length) {
    const sby = { active: (x, y) => (y.last ?? 0) - (x.last ?? 0), new: (x, y) => (y.first ?? 0) - (x.first ?? 0), az: (x, y) => x.name.localeCompare(y.name, 'en', { sensitivity: 'base' }) };
    siteRows.sort(sby[sort] || sby.active);
    // newest: apps by launch time and sites by first publication, one list
    // an app whose launch time is not read yet is placed by its deploy block: two apps compare by block, and
    // against a site it takes the time of the nearest timed app's block plus 12 s a block (its shown time stays empty)
    const blk = (r) => num(r.app?.launchBlock);
    const timed = rows.filter((r) => num(r.app?.launchTime) != null && blk(r) != null);
    const est = (r) => {
      const b = blk(r); if (b == null || !timed.length) return null;
      const ref = timed.reduce((a, x) => (Math.abs(blk(x) - b) < Math.abs(blk(a) - b) ? x : a));
      return num(ref.app.launchTime) + (b - blk(ref)) * 12;
    };
    const born = (r) => (r.isSite ? num(r.first) : num(r.app?.launchTime) ?? est(r)) ?? 0;
    const newer = (x, y) => {
      if (!x.isSite && !y.isSite && (num(x.app?.launchTime) == null || num(y.app?.launchTime) == null) && blk(x) != null && blk(y) != null) return blk(y) - blk(x);
      return born(y) - born(x) || (y.n ?? 0) - (x.n ?? 0);
    };
    rows = sort === 'az' ? [...rows, ...siteRows].sort(by.az)
      : sort === 'new' ? [...rows, ...siteRows].sort(newer)
        : [...rows, ...siteRows];
  }
  const href = (so, fi, pe = per.key, al = false) => {
    // the sort each list falls back to is left out of the address; any other is written
    const q = [so !== (fi === 'sites' ? 'new' : 'active') ? `sort=${so}` : null, fi !== 'apps' ? `filter=${fi}` : null,
      so === 'active' && fi !== 'sites' && pe !== 'week' ? `period=${pe}` : null, al ? 'all=1' : null].filter(Boolean);
    return q.length ? `#/apps?${q.join('&')}` : '#/apps';
  };
  const tabs = (label, list, on, mk) => h(doc, 'nav', { class: 'chips', 'aria-label': label },
    h(doc, 'span', { class: 'chips-label' }, label),
    ...list.map(([k, t]) => h(doc, 'a', { href: mk(k), class: `chip${k === on ? ' on' : ''}`, 'aria-current': k === on ? 'true' : null }, t)));
  const key = `apps:${sort}:${filter}:${per.key}:${all ? 1 : 0}`;
  const when = per.key === 'week' ? ' this week' : per.key === 'all' ? ', all time' : ` in the ${per.label}`;
  // the period tabs only when the order is "most active" and the list is not sites only
  const periodTabs = sort === 'active' && show !== 'sites' ? h(doc, 'nav', { class: 'tabs', 'aria-label': 'period' },
    ...PERIODS.map((x) => h(doc, 'a', { href: href('active', filter, x.key), class: `tab${x.key === per.key ? ' on' : ''}`, 'aria-current': x.key === per.key ? 'page' : null }, x.tab))) : null;
  const n = shownFor(key);
  // one label per row: the "app" / "site" tag only when the list mixes both
  const mixed = show === 'all';
  const list = h(doc, 'ol', { class: 'app-rows' }, ...rows.slice(0, n).map((r) => (r.isSite ? siteRow(doc, c, r, mixed) : appRow(doc, c, { ...r, when }, mixed))));
  // the header counts follow the view
  const weekAgo = c.now - WEEK_S;
  // updated: a version after the first publication, within the week (a first publication is not an update)
  const listed = all ? (sd?.sites || []) : (sd?.sites || []).filter((x) => !x.hide);
  const updated = listed.filter((x) => (x.n || 1) > 1 && (x.last ?? 0) > (x.first ?? 0) && (x.last ?? 0) >= weekAgo).length;
  const appCount = `${plural(total, 'app')} on Ethereum · ${plural(appRows(c, per.key).filter((r) => r.recent).length, 'app')} active${when}`;
  const siteCount = sd ? `${plural(listed.length, 'site')} · ${updated} updated this week` : 'reading the sites list…';
  const counts = show === 'sites' ? siteCount : show === 'all' ? `${appCount}${sd ? ` · ${siteCount}` : ''}` : appCount;
  const showAll = !all && hiddenN > 0 ? h(doc, 'p', { class: 'quiet show-all' },
    link(doc, href(sort, filter, per.key, true), `show all ${sitesAll.length}`, 'q')) : null;
  place(root, page(doc, c, 'apps-view', 'apps',
    h(doc, 'div', { class: 'head' }, h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, 'apps'),
      h(doc, 'p', { class: 'label counts' }, counts),
      // the default list is filtered: the link that lists every site sits right under its count
      showAll)),
    h(doc, 'div', { class: 'chip-rows' },
      tabs('show', [['apps', 'apps'], ['sites', 'sites'], ['all', 'all']], show, (k) => href(k === 'sites' && sort === 'active' ? 'new' : sort, k)),
      // the period tabs sit in the sort row, so there are only ever two control rows
      (() => { const t = tabs('sort', [['active', 'most active'], ['new', 'newest'], ['az', 'a to z']], sort, (k) => href(k, filter)); t.className = 'chips sort-row'; if (periodTabs) t.appendChild(periodTabs); return t; })()),
    (show === 'sites' || show === 'all') && !sd && !rows.length ? sitesPending(doc) : rows.length ? list : h(doc, 'p', { class: 'empty' }, show === 'sites' ? 'no sites like that' : 'no apps like that'),
    show === 'all' && !sd && rows.length ? sitesPending(doc) : null,
    moreButton(doc, rows.length - n, STEP, () => { shownBy.set(key, n + STEP); redrawSoon(); })));
  return { apps: rows.length, total, sort, filter: show, period: per.key, hidden: all ? 0 : hiddenN };
}
