// appcaster home: "apps to play with" strip + one feed across all imd apps.
// Read-only. No wallet, no balances, no prices, no transactions.
// All chain text is written with text nodes, never as HTML.

export const ZERO = '0x0000000000000000000000000000000000000000';
export const HIDDEN = new Set(['Approval', 'ApprovalForAll', 'Transfer']);
const WEEK = 7 * 24 * 60 * 60;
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
  return typeof n === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i.test(n) ? n : shortAddr(a);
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

// The person of an ERC-1155 mint is its recipient. Snapshots written before ERC-1155 mints were
// recognised stored the operator (the first address field), so this is applied on read as well.
export function withMintPerson(ev) {
  if (ev?.event !== 'TransferSingle' || !isMint(ev)) return ev;
  const to = String(ev.args?.to ?? '').toLowerCase();
  if (!ADDR.test(to)) return ev;
  return { ...ev, person: to, tokenId: ev.tokenId ?? (ev.args?.id != null ? String(ev.args.id) : null) };
}

export function appName(apps, addr) {
  const a = apps?.[addr];
  return (a && typeof a.name === 'string' && a.name.trim()) ? a.name.trim() : shortAddr(addr);
}

function argValue(v, names) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x) => argValue(x, names)).join(', ');
  if (typeof v === 'object') return '';
  const s = String(v);
  return ADDR.test(s) ? walletLabel(s, names) : s;
}

// Fill "{field}" placeholders. Result is plain text; caller writes it as a text node.
export function fillTemplate(tpl, ev, apps, names) {
  const person = walletLabel(ev.person || ev.app, names);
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

export function describeEvent(ev, apps, names) {
  const app = appName(apps, ev.app);
  const person = walletLabel(ev.person || ev.app, names);
  if (isMint(ev)) {
    const id = ev.tokenId ?? ev.args?.tokenId ?? ev.args?.id;
    return id != null ? `${person} minted ${app} #${id}` : `${person} minted ${app}`;
  }
  const tpl = apps?.[ev.app]?.templates?.[ev.event];
  if (typeof tpl === 'string' && tpl) {
    const filled = fillTemplate(tpl, ev, apps, names);
    if (filled) return filled;
  }
  return `${person} · ${ev.event || 'event'} · ${app}`;
}

export function isWish(ev, apps) {
  const tpl = apps?.[ev.app]?.templates?.[ev.event];
  return /wish/i.test(String(ev.event || '')) || (typeof tpl === 'string' && /\bwish/i.test(tpl));
}

function num(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  return null;
}

// Visible events: drop approvals and non-mint transfers.
export function visibleEvents(events) {
  return (Array.isArray(events) ? events : []).filter((ev) =>
    ev && typeof ev === 'object' && isAddress(ev.app) && (!HIDDEN.has(ev.event) || isMint(ev))).map(withMintPerson);
}

// One "new app" item per launch plus visible events, newest first.
export function buildFeed(apps, events) {
  const items = [];
  for (const [addr, a] of Object.entries(apps || {})) {
    if (!isAddress(addr) || !a || typeof a !== 'object') continue;
    items.push({ kind: 'launch', app: addr.toLowerCase(), block: num(a.launchBlock), logIndex: -1,
      time: num(a.launchTime), tx: a.launchTx ?? null, launchNumber: num(a.launchNumber) });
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

// Apps with a site, most visible events in the last 7 days first.
export function rankApps(apps, events, now = Math.floor(Date.now() / 1000)) {
  const counts = {};
  for (const ev of visibleEvents(events)) {
    const t = num(ev.time);
    if (t != null && t >= now - WEEK && t <= now + 3600) counts[ev.app.toLowerCase()] = (counts[ev.app.toLowerCase()] || 0) + 1;
  }
  return Object.entries(apps || {})
    .filter(([addr, a]) => isAddress(addr) && a && safeUrl(a.siteUrl))
    .map(([addr, a]) => ({ addr: addr.toLowerCase(), app: a, recent: counts[addr.toLowerCase()] || 0 }))
    .sort((x, y) => (y.recent - x.recent) || ((num(y.app.launchNumber) ?? 0) - (num(x.app.launchNumber) ?? 0)));
}

export function timeText(t, now = Math.floor(Date.now() / 1000)) {
  const s = num(t);
  if (s == null) return 'time unknown';
  const d = now - s;
  if (d < 0) return new Date(s * 1000).toISOString().slice(0, 10);
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 30 * 86400) return `${Math.floor(d / 86400)}d ago`;
  return new Date(s * 1000).toISOString().slice(0, 10);
}

// ---------- DOM ----------

function h(doc, tag, attrs, ...kids) {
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

function link(doc, href, text, cls, external) {
  return h(doc, 'a', { href, class: cls, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, text);
}

function img(doc, src, alt, cls) {
  return h(doc, 'img', { src, alt, class: cls, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
}

function previewOf(addr, app, media) {
  const m = media?.[`preview:${addr}`];
  return safeUrl(m?.src, { relative: true }) || safeUrl(app?.previewUrl, { relative: true });
}

function nameTile(doc, name) {
  return h(doc, 'div', { class: 'tile', 'aria-hidden': 'true' }, h(doc, 'span', null, name));
}

function appCard(doc, { addr, app, recent }, media) {
  const name = appName({ [addr]: app }, addr);
  const src = previewOf(addr, app, media);
  const site = safeUrl(app.siteUrl);
  const line = typeof app.description === 'string' && app.description.trim() ? app.description.trim() : null;
  return h(doc, 'li', { class: 'card' },
    h(doc, 'a', { href: `#/app/${addr}`, class: 'shot' }, src ? img(doc, src, `screenshot of ${name}`) : nameTile(doc, name)),
    h(doc, 'div', { class: 'card-body' },
      link(doc, `#/app/${addr}`, name, 'name'),
      line ? h(doc, 'p', { class: 'line' }, line) : null,
      h(doc, 'div', { class: 'card-foot' },
        h(doc, 'span', { class: 'label' }, recent ? `${recent} this week` : 'quiet this week'),
        link(doc, site, 'open', 'btn', true))));
}

function mintPicture(doc, ev, apps, media) {
  const id = ev.tokenId ?? ev.args?.tokenId;
  const m = media?.[`mint:${ev.app}:${id}`];
  if (!m) return null;
  const src = safeUrl(m.src, { relative: true });
  const alt = `${appName(apps, ev.app)} #${id}`;
  if (src) return h(doc, 'figure', { class: 'pic' }, img(doc, src, alt));
  if (typeof m.text === 'string' && m.text.trim()) {
    return h(doc, 'figure', { class: 'pic textcard' }, h(doc, 'p', null, m.text));
  }
  return null;
}

function feedItem(doc, it, apps, media, names, now) {
  const app = apps?.[it.app];
  const name = appName(apps, it.app);
  const site = safeUrl(app?.siteUrl);
  const tx = txUrl(it.tx);
  let pic = null; let sentence; let cls = 'item';
  if (it.kind === 'launch') {
    sentence = `new app: ${name}`;
    cls += ' launch';
    const src = previewOf(it.app, app, media);
    pic = h(doc, 'figure', { class: 'pic' }, src ? img(doc, src, `screenshot of ${name}`) : nameTile(doc, name));
  } else {
    sentence = describeEvent(it, apps, names);
    if (isMint(it)) { cls += ' mint'; pic = mintPicture(doc, it, apps, media); }
    if (isWish(it, apps)) cls += ' wish';
  }
  const person = it.kind === 'event' ? (it.person || it.app) : null;
  return h(doc, 'li', { class: cls },
    h(doc, 'div', { class: 'meta' },
      link(doc, `#/app/${it.app}`, name, 'name'),
      h(doc, 'span', { class: 'label', title: it.block != null ? `block ${it.block}` : 'block unknown' }, timeText(it.time, now))),
    pic,
    h(doc, 'p', { class: 'sentence' }, sentence),
    h(doc, 'div', { class: 'links' },
      person && isAddress(person) ? link(doc, `#/profile/${person.toLowerCase()}`, walletLabel(person, names), 'btn') : null,
      link(doc, `#/app/${it.app}`, 'app', 'btn'),
      site ? link(doc, site, 'site', 'btn', true) : null,
      tx ? link(doc, tx, 'tx', 'btn', true) : null));
}

// renderHome(root, {apps, events, media, names?, now?, status?, onRetry?})
// status: {state: 'snapshot'|'live'|'loading'|'error', text}
export function renderHome(root, opts = {}) {
  const doc = root.ownerDocument;
  const apps = opts.apps && typeof opts.apps === 'object' ? opts.apps : {};
  const events = Array.isArray(opts.events) ? opts.events : [];
  const media = opts.media && typeof opts.media === 'object' ? opts.media : {};
  const names = opts.names || null;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const limit = opts.limit ?? 200;

  const ranked = rankApps(apps, events, now);
  const strip = h(doc, 'section', { class: 'strip', 'aria-label': 'apps to play with' },
    h(doc, 'h2', { class: 'strip-title' }, 'apps to play with'));
  if (ranked.length) {
    const ul = h(doc, 'ul', { class: 'cards' });
    for (const r of ranked) ul.appendChild(appCard(doc, r, media));
    strip.appendChild(ul);
  } else {
    strip.appendChild(h(doc, 'p', { class: 'empty' }, 'no apps with a site yet'));
  }

  const feed = buildFeed(apps, events);
  const sec = h(doc, 'section', { class: 'feed', 'aria-label': 'feed' });
  const st = opts.status;
  if (st && st.text) {
    const bar = h(doc, 'div', { class: `status ${st.state || ''}`, role: 'status' }, h(doc, 'span', null, st.text));
    if (st.state === 'error' && typeof opts.onRetry === 'function') {
      const b = h(doc, 'button', { type: 'button', class: 'btn retry' }, 'try again');
      b.addEventListener('click', () => opts.onRetry());
      bar.appendChild(b);
    }
    sec.appendChild(bar);
  }
  if (feed.length) {
    const ol = h(doc, 'ol', { class: 'items' });
    for (const it of feed.slice(0, limit)) ol.appendChild(feedItem(doc, it, apps, media, names, now));
    sec.appendChild(ol);
    if (feed.length > limit) sec.appendChild(h(doc, 'p', { class: 'empty' }, `showing the newest ${limit} of ${feed.length}`));
  } else {
    sec.appendChild(h(doc, 'p', { class: 'empty' }, 'nothing in the feed yet'));
  }
  root.replaceChildren(strip, sec);
  return { apps: ranked.length, items: feed.length };
}

// ---------- startup (browser only) ----------

async function getJson(paths) {
  for (const p of paths) {
    try {
      const r = await fetch(p, { cache: 'no-cache' });
      if (r.ok) return await r.json();
    } catch { /* try next */ }
  }
  return null;
}

function mergeEvents(a, b) {
  const seen = new Map();
  for (const ev of [...a, ...b]) if (ev) seen.set(`${ev.block}:${ev.tx}:${ev.logIndex}:${ev.app}`, ev);
  return [...seen.values()];
}

// Integration point: a sibling module may set window.appcaster.live = async (state) =>
// ({apps?, events?, media?, names?}) to read newer blocks. Its result is merged over the snapshot.
export async function start(root, win = globalThis) {
  const ns = (win.appcaster = win.appcaster || {});
  const state = { apps: {}, events: [], media: {}, names: null, status: { state: 'loading', text: 'loading snapshot…' } };
  const draw = () => {
    const hash = String(win.location?.hash || '');
    if (hash && hash !== '#' && hash !== '#/' && typeof ns.route === 'function' && ns.route(hash, root, state) === true) return;
    renderHome(root, { ...state, onRetry: refresh });
  };
  async function refresh() {
    if (!state.loaded) { await loadSnapshot(); draw(); }
    if (typeof ns.live !== 'function') return;
    state.status = { state: 'loading', text: `showing snapshot${state.snapTo ? ` to block ${state.snapTo}` : ''} · reading newer blocks…` };
    draw();
    try {
      const fresh = await ns.live(state);
      if (fresh?.apps) state.apps = { ...state.apps, ...fresh.apps };
      if (Array.isArray(fresh?.events)) state.events = mergeEvents(state.events, fresh.events);
      if (fresh?.media) state.media = { ...state.media, ...fresh.media };
      if (fresh?.names) state.names = { ...(state.names || {}), ...fresh.names };
      state.status = { state: 'live', text: 'live' };
    } catch {
      state.status = { state: 'error', text: 'live data failed · showing the snapshot' };
    }
    draw();
  }
  ns.state = state; ns.refresh = refresh; ns.renderHome = renderHome; ns.redraw = draw;

  async function loadSnapshot() {
    const [apps, snap, media] = await Promise.all([
      getJson(['./apps.json', './data/apps.json']),
      getJson(['./events.json', './data/events.json']),
      getJson(['./media.json', './data/media.json']),
    ]);
    if (apps && typeof apps === 'object' && !Array.isArray(apps)) state.apps = apps;
    if (Array.isArray(snap?.events)) state.events = mergeEvents(snap.events, state.events);
    if (media && typeof media === 'object' && !Array.isArray(media)) state.media = { ...media, ...state.media };
    state.snapTo = num(snap?.toBlock);
    state.loaded = Boolean(apps || snap);
    state.status = state.loaded
      ? { state: 'snapshot', text: state.snapTo != null ? `snapshot to block ${state.snapTo}` : 'snapshot' }
      : { state: 'error', text: 'could not load the snapshot' };
  }
  await loadSnapshot();
  draw();
  win.addEventListener?.('hashchange', draw);
  if (typeof ns.live === 'function') await refresh();
  return state;
}

if (typeof document !== 'undefined' && document.getElementById?.('home')) {
  start(document.getElementById('home'), window);
}
