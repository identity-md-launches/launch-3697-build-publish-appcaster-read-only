// appcaster: read-only feed of what people make and mint in Ethereum IMD apps.
// Hash routes: #/ (home), #/apps, #/app/<address>, #/people, #/p/<address>.
// No wallet, no transactions, no balances or prices. Chain text only ever goes into text nodes.
import './style.css';
import { describeEvent, isWish, safeUrl, shortAddr, timeText, txUrl, walletLabel, isMint, visibleEvents } from './home.mjs';
import { readEvents as readEventsJs, getBlock, DEFAULT_RPC } from './chain.mjs';
import { expandSnapshot } from './lib/snapfile.mjs';

type Args = Record<string, unknown>;
const readEvents = readEventsJs as unknown as (o: { apps: string[]; abis: Record<string, unknown[]>; fromBlock: number; toBlock: number; rpcUrl: string }) => Promise<unknown[]>;
interface Ev { app: string; block: number; logIndex: number; tx: string; time: number | null; event: string; args: Args; person: string; tokenId: string | null }
interface App {
  name: string; launchNumber: number; kind: string; launchBlock: number | null; launchTime: number | null; launchTx: string | null;
  siteUrl: string | null; sourceRepoUrl: string | null; previewUrl: string | null; description: string | null; maker: string | null;
  templates: Record<string, string>;
}
interface Media { src: string | null; text: string | null }
interface Digest {
  toBlock: number | null; blockHash: string | null; cutoffTime: number | null; count: number; visible: number;
  recent: Ev[]; apps: Record<string, { total: number; week: number; last: number }>; peopleTotal: number;
  people: [string, number, Record<string, number>][]; names: Record<string, string>;
}
type Item = ({ kind: 'event' } & Ev) | { kind: 'launch'; app: string; block: number; logIndex: number; time: number | null; tx: string | null; launchNumber: number };

const PAGE = 30;
const WEEK = 7 * 24 * 3600;
const MAKER = '0xb9aae5df8205c0393e58782cd437bdeb94f1421d';
const CREDITED = new Set(['changeme', 'fivewords']);

const S = {
  apps: {} as Record<string, App>,
  media: {} as Record<string, Media>,
  digest: null as Digest | null,
  names: {} as Record<string, string>,
  full: null as Ev[] | null,
  fullPromise: null as Promise<Ev[]> | null,
  live: [] as Ev[],
  liveState: 'idle' as 'idle' | 'reading' | 'done' | 'failed',
  liveTo: null as number | null,
  liveError: '',
  shown: PAGE,
};

// ---------- DOM helpers (text nodes only)
type Kid = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, string | null | undefined> | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  for (const c of kids) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}
const ext = (href: string, text: string, cls = 'btn') => h('a', { href, class: cls, target: '_blank', rel: 'noopener noreferrer' }, text);
const loc = (href: string, text: string, cls?: string) => h('a', { href, class: cls }, text);

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

// ---------- data
const appName = (a: string) => S.apps[a]?.name || shortAddr(a);
const label = (a: string) => walletLabel(a, S.names);
const keyOf = (e: { tx: string | null; logIndex: number }) => `${e.tx}:${e.logIndex}`;

function oneLine(a: string): string {
  const app = S.apps[a];
  if (!app) return '';
  if (app.description) return app.description;
  const kind = app.kind === 'univ4_hook' ? 'Uniswap v4 hook' : app.kind === 'evm_project' ? 'Contract project' : 'Contract';
  return `${kind} from IMD launch #${app.launchNumber}.`;
}

function merged(): Ev[] {
  const base = S.full ?? S.digest?.recent ?? [];
  const seen = new Set<string>();
  const out: Ev[] = [];
  for (const e of [...S.live, ...base]) {
    const k = keyOf(e);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out.sort((x, y) => y.block - x.block || y.logIndex - x.logIndex);
}

/** One "new app" item per launch, using the launch's most visible contract. */
function launchItems(): Item[] {
  const byLaunch = new Map<number, string[]>();
  for (const [addr, a] of Object.entries(S.apps)) {
    if (!Number.isSafeInteger(a.launchNumber)) continue;
    const list = byLaunch.get(a.launchNumber) || [];
    list.push(addr);
    byLaunch.set(a.launchNumber, list);
  }
  const items: Item[] = [];
  for (const [n, addrs] of byLaunch) {
    const score = (x: string) => (S.apps[x].siteUrl ? 1e9 : 0) + (S.digest?.apps[x]?.total ?? 0);
    const main = addrs.sort((x, y) => score(y) - score(x))[0];
    const a = S.apps[main];
    items.push({ kind: 'launch', app: main, block: a.launchBlock ?? 0, logIndex: -1, time: a.launchTime, tx: a.launchTx, launchNumber: n });
  }
  return items;
}

/** Feed items, newest first. Without the full snapshot only launches inside the loaded range are mixed in. */
function feedItems(filter?: (it: Item) => boolean): Item[] {
  const evs = merged();
  const floor = S.full ? 0 : (S.digest?.recent.at(-1)?.block ?? 0);
  const items: Item[] = [
    ...evs.map((e) => ({ kind: 'event' as const, ...e })),
    ...launchItems().filter((l) => l.block >= floor),
  ];
  const out = filter ? items.filter(filter) : items;
  return out.sort((x, y) => y.block - x.block || y.logIndex - x.logIndex);
}

function loadFull(): Promise<Ev[]> {
  if (!S.fullPromise) {
    S.fullPromise = getJson<unknown>('./events.json').then((raw) => {
      S.full = visibleEvents(expandSnapshot(raw).events) as Ev[];
      return S.full;
    });
    S.fullPromise.catch(() => { S.fullPromise = null; });
  }
  return S.fullPromise;
}

// ---------- live reading of blocks newer than the snapshot
let abiPromise: Promise<Record<string, unknown[]>> | null = null;
async function readLive() {
  if (S.liveState === 'reading' || !S.digest || S.digest.toBlock == null) return;
  S.liveState = 'reading';
  S.liveError = '';
  renderStatus();
  try {
    abiPromise ??= getJson<Record<string, unknown[]>>('./abi-events.json');
    const abis = await abiPromise.catch((e) => { abiPromise = null; throw e; });
    const latest = await getBlock('latest', { rpcUrl: DEFAULT_RPC });
    const from = (S.liveTo ?? S.digest.toBlock) + 1;
    if (latest.number >= from) {
      const evs = (await readEvents({ apps: Object.keys(abis), abis, fromBlock: from, toBlock: latest.number, rpcUrl: DEFAULT_RPC })) as Ev[];
      const known = new Set(S.live.map(keyOf));
      S.live = [...evs.filter((e) => !known.has(keyOf(e))), ...S.live];
    }
    S.liveTo = Math.max(latest.number, from - 1);
    S.liveState = 'done';
  } catch (e) {
    S.liveState = 'failed';
    S.liveError = e instanceof Error ? e.message : String(e);
  }
  render();
}

// ---------- pictures
function nameTile(text: string, big = false) {
  return h('div', { class: big ? 'tile tile-big' : 'tile' }, h('span', null, text));
}
function img(src: string, alt: string, eager: boolean, cls?: string) {
  return h('img', { src, alt, class: cls, loading: eager ? 'eager' : 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
}
/** Short name for a 64px tile: the capitals of a CamelCase name, else its first letters. */
function initials(name: string): string {
  const caps = name.replace(/[^A-Za-z0-9]/g, '').match(/[A-Z0-9]/g)?.join('') ?? '';
  return (caps.length >= 2 ? caps : name).slice(0, 3);
}
function appPicture(a: string, eager: boolean, small = false) {
  const m = S.media[`preview:${a}`];
  const src = m?.src ? safeUrl(m.src, { relative: true }) : null;
  return src ? img(src, `Screenshot of ${appName(a)}`, eager) : nameTile(small ? initials(appName(a)) : appName(a));
}

// ---------- feed items
function sentenceOf(it: Item): string {
  if (it.kind === 'launch') return `new app: ${appName(it.app)}`;
  const text = describeEvent(it, S.apps, S.names) as string;
  // "first address field, else the app": when the app is the person, say its name, not its address
  return it.person === it.app ? text.split(shortAddr(it.app)).join(appName(it.app)) : text;
}

function feedItem(it: Item, index: number) {
  const eager = index < 4;
  const a = S.apps[it.app];
  let pic: HTMLElement;
  let big = false;
  if (it.kind === 'event' && isMint(it)) {
    const m = S.media[`mint:${it.app}:${it.tokenId}`];
    const src = m?.src ? safeUrl(m.src, { relative: true }) : null;
    const title = `${appName(it.app)} #${it.tokenId ?? '?'}`;
    big = true;
    pic = src
      ? h('figure', { class: 'art' }, img(src, m?.text ? `${title}: ${m.text}` : title, eager))
      : h('figure', { class: 'art' }, h('div', { class: 'textcard' }, h('span', { class: 'textcard-title' }, title), m?.text ? h('span', null, m.text) : null));
  } else {
    pic = h('a', { href: `#/app/${it.app}`, class: 'thumb', tabindex: '-1', 'aria-hidden': 'true' }, appPicture(it.app, eager, true));
  }
  const wish = it.kind === 'event' && isWish(it, S.apps);
  const site = a?.siteUrl ? safeUrl(a.siteUrl) : null;
  const tx = txUrl(it.tx);
  const person = it.kind === 'event' && it.person && it.person !== it.app ? it.person : null;
  const body = h('div', { class: 'item-body' },
    h('p', { class: 'sentence' }, sentenceOf(it)),
    h('p', { class: 'meta' },
      loc(`#/app/${it.app}`, appName(it.app), 'chip'),
      person ? loc(`#/p/${person}`, label(person), 'chip') : null,
      site ? ext(site, 'site', 'chip') : null,
      tx ? ext(tx, 'tx', 'chip') : null,
      h('time', { class: 'when', datetime: it.time ? new Date(it.time * 1000).toISOString() : null, title: `block ${it.block}` }, timeText(it.time))));
  return h('li', { class: `item${big ? ' item-art' : ''}${wish ? ' wish' : ''}${it.kind === 'launch' ? ' item-launch' : ''}` }, pic, body);
}

function feedList(items: Item[], opts: { more: () => void; total: number; canLoadOlder: boolean; empty: string }) {
  const sec = h('section', { class: 'feed', 'aria-labelledby': 'feed-title' });
  const shown = items.slice(0, S.shown);
  if (!shown.length) sec.append(h('p', { class: 'empty' }, opts.empty));
  const ul = h('ol', { class: 'items' });
  shown.forEach((it, i) => ul.append(feedItem(it, i)));
  sec.append(ul);
  if (items.length > S.shown || opts.canLoadOlder) {
    const b = h('button', { type: 'button', class: 'btn btn-wide' }, 'show more');
    b.addEventListener('click', () => { b.disabled = true; b.textContent = 'loading…'; opts.more(); });
    sec.append(b);
  }
  return sec;
}

// ---------- status line (snapshot + live)
const statusEl = h('div', { class: 'status', role: 'status' });
function renderStatus() {
  statusEl.replaceChildren();
  const d = S.digest;
  if (!d) return;
  const snap = d.toBlock != null ? `snapshot to block ${d.toBlock.toLocaleString('en-US')}` : 'empty snapshot';
  let live = '';
  if (S.liveState === 'reading') live = 'reading newer blocks…';
  else if (S.liveState === 'done') live = `live to block ${(S.liveTo ?? 0).toLocaleString('en-US')}, ${S.live.length} new`;
  else if (S.liveState === 'failed') live = 'newer blocks could not be read';
  statusEl.append(h('span', null, snap));
  if (live) statusEl.append(h('span', null, ` · ${live}`));
  if (S.liveState === 'failed') {
    const b = h('button', { type: 'button', class: 'btn btn-small', title: S.liveError }, 'try again');
    b.addEventListener('click', () => { void readLive(); });
    statusEl.append(b);
  }
}

// ---------- pages
const main = document.getElementById('main') as HTMLElement;

function stripCard(a: string, eager: boolean) {
  const app = S.apps[a];
  const site = safeUrl(app.siteUrl)!;
  const week = S.digest?.apps[a]?.week ?? 0;
  return h('li', { class: 'card' },
    h('a', { href: `#/app/${a}`, class: 'shot', 'aria-label': `${app.name} details` }, appPicture(a, eager)),
    h('div', { class: 'card-body' },
      h('h2', { class: 'card-name' }, loc(`#/app/${a}`, app.name)),
      h('p', { class: 'card-line' }, oneLine(a)),
      h('div', { class: 'card-foot' },
        h('span', { class: 'note' }, week ? `${week} this week` : 'quiet this week'),
        ext(site, 'open', 'btn btn-invert'))));
}

function rankedSiteApps(): string[] {
  const now = Math.floor(Date.now() / 1000);
  const liveWeek: Record<string, number> = {};
  for (const e of S.live) if (e.time && e.time >= now - WEEK) liveWeek[e.app] = (liveWeek[e.app] || 0) + 1;
  const bySite = new Map<string, string>();
  const score = (x: string) => (S.digest?.apps[x]?.week ?? 0) + (liveWeek[x] ?? 0);
  for (const [addr, a] of Object.entries(S.apps)) {
    const site = safeUrl(a.siteUrl);
    if (!site) continue;
    const cur = bySite.get(site);
    if (!cur || score(addr) > score(cur) || (score(addr) === score(cur) && (S.digest?.apps[addr]?.total ?? 0) > (S.digest?.apps[cur]?.total ?? 0))) bySite.set(site, addr);
  }
  return [...bySite.values()].sort((x, y) => score(y) - score(x) || S.apps[y].launchNumber - S.apps[x].launchNumber);
}

function homePage() {
  const strip = h('section', { class: 'strip', 'aria-labelledby': 'strip-title' },
    h('h1', { id: 'strip-title', class: 'strip-title' }, 'apps to play with'));
  const ranked = rankedSiteApps();
  const cards = h('ul', { class: 'cards' });
  ranked.forEach((a, i) => cards.append(stripCard(a, i < 2)));
  strip.append(ranked.length ? cards : h('p', { class: 'empty' }, 'No app with a verified site yet.'));
  const items = feedItems();
  const head = h('div', { class: 'feed-head' }, h('h2', { id: 'feed-title' }, 'everything, newest first'), statusEl);
  const list = feedList(items, {
    total: items.length,
    canLoadOlder: !S.full && (S.digest?.visible ?? 0) > (S.digest?.recent.length ?? 0),
    empty: 'Nothing in the feed yet.',
    more: () => {
      S.shown += PAGE * 2;
      if (!S.full && S.shown > items.length) loadFull().then(render, () => fail('The full snapshot could not be loaded.'));
      else render();
    },
  });
  list.prepend(head);
  main.replaceChildren(strip, list);
}

function appsPage() {
  const rows = Object.keys(S.apps).sort((x, y) => (S.digest?.apps[y]?.total ?? 0) - (S.digest?.apps[x]?.total ?? 0) || S.apps[y].launchNumber - S.apps[x].launchNumber);
  const seen = new Set<number>();
  const ul = h('ol', { class: 'rows' });
  for (const a of rows) {
    const app = S.apps[a];
    const n = S.digest?.apps[a]?.total ?? 0;
    if (!n && seen.has(app.launchNumber)) continue; // one quiet row per launch
    seen.add(app.launchNumber);
    ul.append(h('li', { class: 'row' },
      h('div', { class: 'row-main' }, loc(`#/app/${a}`, app.name, 'row-name'), h('p', { class: 'row-line' }, oneLine(a))),
      h('span', { class: 'note' }, n ? `${n.toLocaleString('en-US')} events` : 'no events')));
  }
  main.replaceChildren(h('section', { class: 'page' }, h('h1', null, 'apps'),
    h('p', { class: 'lede' }, `${seen.size} Ethereum IMD launches. Apps without a verified ABI are listed without events.`), ul));
}

function appPage(a: string) {
  const app = S.apps[a];
  if (!app) { main.replaceChildren(h('section', { class: 'page' }, h('h1', null, 'app not found'), h('p', null, 'This address is not an Ethereum IMD app.'), loc('#/', 'back to the feed', 'btn'))); return; }
  const site = safeUrl(app.siteUrl);
  const repo = safeUrl(app.sourceRepoUrl);
  const stats = S.digest?.apps[a];
  const credit = app.maker && CREDITED.has(app.name.toLowerCase()) && app.maker === MAKER
    ? h('p', { class: 'note' }, 'made by ', loc(`#/p/${app.maker}`, label(app.maker))) : null;
  const head = h('section', { class: 'app-head' },
    h('div', { class: 'app-shot' }, appPicture(a, true)),
    h('div', { class: 'app-info' },
      h('h1', null, app.name),
      h('p', { class: 'lede' }, oneLine(a)),
      credit,
      h('p', { class: 'note' }, `IMD launch #${app.launchNumber} · ${stats ? `${stats.total.toLocaleString('en-US')} events in the snapshot` : 'no events in the snapshot'}`),
      h('div', { class: 'actions' },
        site ? ext(site, 'open', 'btn btn-solid') : null,
        ext(`https://etherscan.io/address/${a}`, 'contract'),
        repo ? ext(repo, 'source') : null)));
  const items = feedItems((it) => it.app === a);
  const list = feedList(items, {
    total: items.length, canLoadOlder: false, empty: S.full ? 'No events for this app.' : 'Loading this app’s events…',
    more: () => { S.shown += PAGE * 2; render(); },
  });
  list.prepend(h('div', { class: 'feed-head' }, h('h2', { id: 'feed-title' }, 'feed'), statusEl));
  main.replaceChildren(head, list);
  if (!S.full) loadFull().then(render, () => fail('The full snapshot could not be loaded.'));
}

function peoplePage() {
  const d = S.digest;
  const ol = h('ol', { class: 'rows' });
  (d?.people ?? []).forEach(([addr, n, apps], i) => {
    const top = Object.entries(apps).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([x]) => appName(x)).join(', ');
    ol.append(h('li', { class: 'row' },
      h('span', { class: 'rank' }, String(i + 1)),
      h('div', { class: 'row-main' }, loc(`#/p/${addr}`, label(addr), 'row-name'), h('p', { class: 'row-line' }, top)),
      h('span', { class: 'note' }, `${n.toLocaleString('en-US')} events`)));
  });
  main.replaceChildren(h('section', { class: 'page' }, h('h1', null, 'people'),
    h('p', { class: 'lede' }, `Wallets ranked by feed events in the snapshot. Top ${d?.people.length ?? 0} of ${d?.peopleTotal ?? 0}.`), ol));
}

function profilePage(p: string) {
  const sec = h('section', { class: 'page' }, h('h1', { class: 'wallet' }, label(p)),
    h('p', { class: 'note' }, ext(`https://etherscan.io/address/${p}`, shortAddr(p), 'chip')));
  main.replaceChildren(sec);
  if (!S.full) {
    sec.append(h('p', { class: 'empty' }, 'Loading this wallet’s events…'));
    loadFull().then(render, () => fail('The full snapshot could not be loaded.'));
    return;
  }
  const mine = merged().filter((e) => e.person === p);
  const groups = new Map<string, Ev[]>();
  for (const e of mine) groups.set(e.app, [...(groups.get(e.app) || []), e]);
  sec.append(h('p', { class: 'lede' }, `${mine.length.toLocaleString('en-US')} events in ${groups.size} apps.`));
  if (!mine.length) sec.append(h('p', { class: 'empty' }, 'No events from this wallet.'));
  for (const [a, evs] of [...groups].sort((x, y) => y[1].length - x[1].length)) {
    const ol = h('ol', { class: 'items' });
    evs.slice(0, 20).forEach((e, i) => ol.append(feedItem({ kind: 'event', ...e }, i)));
    sec.append(h('section', { class: 'group' },
      h('h2', null, loc(`#/app/${a}`, appName(a)), h('span', { class: 'note' }, ` · ${evs.length}`)), ol,
      evs.length > 20 ? h('p', { class: 'note' }, `Showing the newest 20 of ${evs.length}.`) : null));
  }
}

function fail(msg: string) {
  const b = h('button', { type: 'button', class: 'btn' }, 'try again');
  b.addEventListener('click', () => { void boot(); });
  main.replaceChildren(h('section', { class: 'page' }, h('p', { class: 'empty', role: 'alert' }, msg), b));
}

// ---------- router
let lastRoute = '';
function render() {
  const r = location.hash.replace(/^#\/?/, '');
  if (r !== lastRoute) { S.shown = PAGE; }
  const changed = r !== lastRoute;
  lastRoute = r;
  renderStatus();
  const m = /^(app|p)\/(0x[0-9a-fA-F]{40})$/.exec(r);
  if (m && m[1] === 'app') appPage(m[2].toLowerCase());
  else if (m) profilePage(m[2].toLowerCase());
  else if (r === 'people') peoplePage();
  else if (r === 'apps') appsPage();
  else homePage();
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.nav a')) {
    const target = a.getAttribute('href')!.replace(/^#\/?/, '');
    const on = target === '' ? r === '' : r === target || (target === 'apps' && r.startsWith('app/')) || (target === 'people' && r.startsWith('p/'));
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  if (changed) {
    const h1 = main.querySelector('h1');
    if (h1 && r !== '') { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }
  const title = main.querySelector('h1')?.textContent;
  document.title = r === '' || !title ? 'appcaster · what people make in IMD apps' : `${title} · appcaster`;
}

async function boot() {
  main.replaceChildren(h('p', { class: 'empty' }, 'Loading the snapshot…'));
  try {
    const [apps, media, digest] = await Promise.all([
      getJson<Record<string, App>>('./apps.json'),
      getJson<Record<string, Media>>('./media.json').catch(() => ({})),
      getJson<Digest>('./digest.json'),
    ]);
    S.apps = apps; S.media = media; S.digest = digest; S.names = digest.names || {};
  } catch {
    fail('The snapshot could not be loaded.');
    return;
  }
  render();
  void readLive();
}

window.addEventListener('hashchange', render);
void boot();
