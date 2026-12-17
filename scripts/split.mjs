// Split the snapshot into small per-page files at build time (no page fetches events.json):
//   data/home.json            newest 300 events + everything the home page needs (catalogue, activity, side lists, media)
//   data/page/{n}.json        older history, 300 events per page, newest first (n = 1, 2, …)
//   data/app/{lead}.json      one app: newest 300 events, counts, sentence forms, top users per period
//   data/wallet/{xx}.json     the wallets whose address starts 0x{xx}, keyed by full lowercase address:
//                             each the newest 300 events (fewer if the group would pass 500 KB), counts, per-app counts
//   data/people.json          top users (first 300, and totals) and builders for 24h, week, month and all time
//   data/people/{period}/{n}.json  the rest of each ranking, 300 a page
//   data/jobs/{addr}.json     a wallet's explorer jobs (the built tab)
//   data/tx/{xx}.json         transaction -> history page, by the hash's first byte
//   data/apps.json            weekly activity, and 24h / month / all-time counts, per contract
//   data/catalogue.json       the app catalogue without fields the site never reads, plus app pictures
//   data/abi/{addr}.json      the same, one file per app
//   data/owners.json          what a sidenote's target sits under: site -> app, job -> site or app, delivery -> job
// Older pages an app or wallet needs are listed in its file ("older"), so "show older" fetches only those.
// node scripts/split.mjs [--out dist/data]
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { markHidden } from '../site/site-hide.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PAGE_SIZE = 300;
// a wallet group file stays under this many bytes (500 KB)
export const GROUP_MAX = 500 * 1000;
const WEEK = 7 * 24 * 3600;
// sourceRepoUrl is always https://github.com/identity-md-launches/launch-{launchNumber}-{launchSlug}:
// it is dropped when it is exactly that (the app page puts it back), kept otherwise
const DROP = ['sourceCommit', 'launchId', 'createdAt'];
const repoOf = (v) => `https://github.com/identity-md-launches/launch-${v.launchNumber}-${v.launchSlug}`;
const lc = (a) => String(a ?? '').toLowerCase();
const ADDR = /^0x[0-9a-f]{40}$/;

export async function split({ out = path.join(ROOT, 'dist/data'), site = path.join(ROOT, 'site'), groupMax = GROUP_MAX } = {}) {
  // no network at build time: a first-seen address is left unranked rather than checked live
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline build'); };
  try {
    const H = await import('../site/home.mjs');
    const V = await import('../site/views.mjs');
    const A = await import('../site/actors.mjs');
    const O = await import('../site/orders.mjs');
    const F = await import('../site/feed.mjs');
    const C = await import('../site/collected.mjs');
    const rd = async (f) => JSON.parse(await readFile(path.join(site, f), 'utf8'));
    // the swarm snapshot and the known contracts: data the page reads beside home.json (data/known.json)
    const [swarm0, contracts0] = await Promise.all([rd('swarm.json'), rd('contracts.json')]);
    H.setKnown({ swarm: swarm0, contracts: contracts0.contracts });
    const [snap0, catalogue0, written, media, senders, abis, jobs0] = await Promise.all(
      ['events.json', 'apps.json', 'written.json', 'media.json', 'senders.json', 'abis.json', 'jobs.json'].map(rd));
    const jobsBy = Object.fromEntries(Object.entries(jobs0?.wallets || {}).map(([k, v]) => [lc(k), v]));
    V.setJobs(jobsBy);
    const snap = H.normalizeSnapshot(snap0);
    A.addSenders(senders);
    const catalogue = H.overlayWritten(catalogue0, written);
    const asOf = H.num(snap.toTime) ?? H.snapshotTime(snap, catalogue);
    const apps = H.foldSites(H.overlayMakers(H.overlayWritten(H.appsAtCutoff(catalogue, snap.toBlock, asOf), written)));
    // the events as the browser builds them: visible ones, actor replaced by the sender for helpers
    const raw = A.withSenders(H.visibleEvents(snap.events.filter((e) => e && (snap.toBlock == null || H.num(e.block) <= snap.toBlock))), apps)
      .map((e) => { const x = { ...e }; delete x.via; return e.via ? { ...x, via: e.via } : x; });
    const order = raw.map((e, i) => i).sort((x, y) => (H.num(raw[y].block) - H.num(raw[x].block)) || ((H.num(raw[y].logIndex) ?? 0) - (H.num(raw[x].logIndex) ?? 0)));
    const sorted = order.map((i) => raw[i]);
    const folded = H.foldAppEvents(apps, sorted);
    if (folded.length !== sorted.length) throw new Error('split: folding changed the event count');
    const ordersSnap = await O.loadOrderSnapshot({ fetch: async () => ({ ok: true, json: async () => rd('intake.json') }) });
    const state = { apps, events: folded, media: {}, names: {}, now: asOf, orders: ordersSnap.orders,
      orderContracts: ordersSnap.contracts, orderPayers: ordersSnap.payers, ordersStatus: 'live', ordersTo: ordersSnap.toBlock };

    const pageOf = new Map(); // event index (in sorted) -> page number (0 = home)
    sorted.forEach((e, i) => pageOf.set(i, Math.floor(i / PAGE_SIZE)));
    const pages = Math.ceil(sorted.length / PAGE_SIZE);
    // the stored width and height of each cached picture, so a row reserves its picture's space before it loads
    const dims = await mediaDims(media, site);
    const mediaFor = (evs) => {
      const m = {};
      for (const e of evs) {
        const k = `mint:${lc(e.contract || e.app)}:${e.tokenId}`;
        if (e.tokenId != null && media[k]) { const d = dims.get(media[k].src); m[k] = d ? { ...media[k], w: d[0], h: d[1] } : media[k]; }
      }
      return m;
    };
    const meta = { version: 2, fromBlock: snap.fromBlock, toBlock: snap.toBlock, blockHash: snap.blockHash, asOf, pageSize: PAGE_SIZE, pages };
    await rm(out, { recursive: true, force: true });
    for (const d of ['page', 'app', 'wallet', 'abi', 'tx', 'jobs', ...V.PERIODS.map((p) => `people/${p.key}`)]) await mkdir(path.join(out, d), { recursive: true });
    const sizes = {};
    const put = async (rel, obj) => { const s = JSON.stringify(obj); sizes[rel] = Buffer.byteLength(s); await writeFile(path.join(out, rel), s); };

    // weekly activity per contract, as [time, count] pairs, so the browser rolls the window from its own clock
    const times = new Map();
    for (const e of raw) {
      const t = H.num(e.time); const a = lc(e.app);
      if (t == null || t < asOf - WEEK || t > asOf + 3600 || H.isTradeEvent(e, apps)) continue;
      if (!times.has(a)) times.set(a, new Map());
      times.get(a).set(t, (times.get(a).get(t) || 0) + 1);
    }
    const activity = Object.fromEntries([...times].map(([a, m]) => [a, [...m].sort((x, y) => x[0] - y[0])]));

    // people and builders, every period; builders count the hosted sites (linked to no app) they first published
    const sitesSrc = await rd('sites.json').catch(() => null);
    const siteMakers = sitesSrc ? siteMakersOf(sitesSrc) : {};
    state.siteMakers = siteMakers;
    const people = { ...meta, users: {}, totals: {}, builders: {}, siteMakers };
    const userRow = (r) => {
      const chips = [...r.apps.entries()].filter(([a]) => H.isListed(apps, a)).sort((x, y) => (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1));
      return { addr: r.addr, count: r.count, mints: r.mints, last: r.last, apps: chips.slice(0, 3), nApps: chips.length };
    };
    for (const p of V.PERIODS) {
      // every ranked wallet: the first 300 in people.json, the rest in pages of 300 read on "show 50 more"
      const all = V.rankPeople(state, p.key).map(userRow);
      people.users[p.key] = all.slice(0, PAGE_SIZE);
      people.totals[p.key] = all.length;
      for (let n = 1; n * PAGE_SIZE < all.length; n++) await put(`people/${p.key}/${n}.json`, { ...meta, period: p.key, page: n, users: all.slice(n * PAGE_SIZE, (n + 1) * PAGE_SIZE) });
      people.builders[p.key] = V.rankBuilders(state, p.key).map((r) => ({ addr: r.addr, made: r.made, sites: r.sites || 0, jobs: r.jobs, count: r.count, last: r.last }));
    }
    await put('people.json', people);
    // app activity per contract for 24 hours, month and all time (the week rolls from `activity`)
    const counts = {};
    for (const p of V.PERIODS) {
      if (p.key === 'week') continue;
      const m = {};
      for (const e of raw) {
        const t = H.num(e.time);
        if (p.secs != null && (t == null || t < asOf - p.secs)) continue;
        if (H.isTradeEvent(e, apps)) continue;
        m[lc(e.app)] = (m[lc(e.app)] || 0) + 1;
      }
      counts[p.key] = m;
    }
    await put('apps.json', { ...meta, activity, counts });

    // home
    // catalogue (fields the site reads, written.json already laid over) with the app pictures;
    // mint pictures travel with their events. `abi: 1` marks a contract with event ABIs
    // (data/abi/{addr}.json, read by the live catch-up only for contracts that logged something).
    const slim = Object.fromEntries(Object.entries(catalogue).map(([k, v]) => {
      const x = { ...v }; for (const f of DROP) delete x[f];
      if (x.sourceRepoUrl === repoOf(x)) delete x.sourceRepoUrl;
      for (const [f, y] of Object.entries(x)) if (y == null || (typeof y === 'object' && !Array.isArray(y) && !Object.keys(y).length)) delete x[f];
      if (Array.isArray(abis[k]) && abis[k].some((i) => i && i.type === 'event')) x.abi = 1;
      return [k, x];
    }));
    const appMedia = Object.fromEntries(Object.entries(media).filter(([k]) => !k.startsWith('mint:')));
    // ordersTo: the Intake snapshot's cutoff (orders after it are read live); jobWallets: the wallets
    // with explorer jobs (data/jobs/{addr}.json, read with the wallet's page)
    const jobWallets = Object.keys(jobsBy).filter((w) => ADDR.test(w) && Array.isArray(jobsBy[w]) && jobsBy[w].length).sort();
    // sites (scripts/sites.mjs, site/sites.json): an app's linked site and its screenshot, then the
    // sites list and the feed's site and swarm work rows, grouped in two files
    const sitesIn = await rd('sites.json').catch(() => null);
    const iconsIn = await rd('site-icons.json').catch(() => ({}));
    const titles = new Map();
    for (const l of Object.values(jobs0?.wallets || {})) for (const j of Array.isArray(l) ? l : []) if (j?.id && j.title) titles.set(j.id, String(j.title));
    // the other site versions' job titles, read from each job's public record (scripts/job-titles.mjs)
    for (const [id, t] of Object.entries(await rd('job-titles.json').catch(() => ({})))) if (!titles.has(id) && typeof t === 'string' && t) titles.set(id, t);
    const resultsIn = await rd('results.json').catch(() => ({}));
    const delivered = new Set(Object.values(resultsIn || {}).map((r) => r && r.job).filter((j) => typeof j === 'string'));
    // a work picture's bytes (sha256) -> the tokenURI image address of the same picture (scripts/pic-alias.mjs)
    const alias = await rd('pic-alias.json').catch(() => ({}));
    const sw = sitesIn ? swarmData(sitesIn, slim, appMedia, { icons: iconsIn.icons || {}, shots: iconsIn.shots || {}, names: iconsIn.titles || {}, titles, delivered, alias, lead: (a) => H.leadOf(apps, a) }) : null;
    if (sw) {
      // the stored width and height of every large row picture, so its space is reserved before it loads
      const dims = await mediaDims(Object.fromEntries([...sw.feed.rows, ...sw.pages.flat()].filter((r) => r.thumb).map((r, i) => [i, { src: r.thumb }])), site);
      for (const r of [...sw.feed.rows, ...sw.pages.flat()]) { const d = r.thumb && dims.get(r.thumb); if (d) { r.w = d[0]; r.h = d[1]; } }
    }
    // each app's stored screenshot keeps its width and height, so the app header and the launch row reserve its space
    const previews = Object.entries(appMedia).filter(([k, m]) => k.startsWith('preview:') && m && m.src);
    const pdims = await mediaDims(Object.fromEntries(previews), site);
    for (const [k, m] of previews) { const d = pdims.get(m.src); if (d) appMedia[k] = { ...m, w: d[0], h: d[1] }; }
    const cat = { apps: slim, media: appMedia, ordersTo: ordersSnap.toBlock, jobWallets };
    if (sw) {
      await put('sites.json', sw.list); await put('swarm-feed.json', sw.feed);
      await mkdir(path.join(out, 'swarm'), { recursive: true });
      for (let n = 0; n < sw.pages.length; n++) await put(`swarm/${n + 1}.json`, { page: n + 1, rows: sw.pages[n] });
    }
    for (const w of jobWallets) await put(`jobs/${w}.json`, { ...meta, wallet: w, jobs: jobsBy[w] });
    await put('catalogue.json', cat);
    // a swarm delivery's job title (scripts/delivery-titles.mjs) names its job in the note box; only owners.json reads them
    const ownTitles = new Map(titles);
    for (const [id, t] of Object.entries(await rd('delivery-titles.json').catch(() => ({})))) if (!ownTitles.has(id) && typeof t === 'string' && t) ownTitles.set(id, t);
    await put('owners.json', ownersData({ src: sitesIn || {}, apps, siteApps: sw?.feed.siteApps || {}, jobsBy, titles: ownTitles, deliveries: await rd('deliveries.json').catch(() => ({})), events: folded, leadOf: H.leadOf, cut: F.cutTitle }));
    // the last week's counted events, compact: every "this week" number in the browser is counted from these and
    // the live ones (site/home.mjs weekRows). who is -1 when no known wallet acted
    const addrs = new Map(); const at = (a) => { if (!addrs.has(a)) addrs.set(a, addrs.size); return addrs.get(a); };
    const okWallet = V.rankableWallets(V.ctx(state));
    const week = [];
    const got = H.receivedSet(folded); // copies and deliveries a wallet received: counted for the app, never for the wallet
    for (const e of H.countable(apps, folded)) {
      const t = H.num(e.time); if (t == null || t < asOf - WEEK) continue;
      const who = H.personOfEvent(e);
      week.push([t, okWallet(who) && !got.has(e) ? at(who) : -1, at(lc(e.app)), at(lc(e.contract || e.app)), H.isMint(e) ? 1 : 0]);
    }
    await put('known.json', { swarm: swarm0, contracts: contracts0.contracts, week: { a: [...addrs.keys()], r: week } });

    const home = sorted.slice(0, PAGE_SIZE);
    // the feed's grouping, worked out here so the first draw needs none (site/feed.mjs makePlan):
    // the events as the page reads them (folded), grouped by transaction and by point 2's rule
    F.setFeedMedia(media);
    const planFor = (evs) => F.makePlan(evs, F.mergePeople(F.groupFeed(H.buildFeed(apps, evs), apps), apps));
    const homePlan = planFor(folded.slice(0, PAGE_SIZE));
    // the site and swarm work rows the first screen needs (as new as its first 40 events), so the first draw
    // never waits for data/swarm-feed.json; the full list replaces them once read (the same rows, plus older ones)
    const firstT = Math.min(...home.slice(0, 40).map((e) => Number(e.time)).filter(Number.isFinite));
    const swarmFirst = sw && Number.isFinite(firstT) ? sw.feed.rows.filter((r) => (r.t ?? 0) >= firstT).slice(0, 30) : [];
    // the notes known at build time (site/notes.json) ride in the feed's first file, so the first draw holds them in place
    const builtNotes = await rd('notes.json').catch(() => null);
    await put('home.json', { ...meta, activity, catalogue: cat, plan: homePlan, swarmFirst, events: home, media: mediaFor(home),
      ...(builtNotes && Array.isArray(builtNotes.logs) ? { notes: builtNotes } : {}),
      side: { users: people.users.week.slice(0, 5), builders: people.builders.week.slice(0, 5) } });
    for (let n = 1; n < pages; n++) {
      const evs = sorted.slice(n * PAGE_SIZE, (n + 1) * PAGE_SIZE);
      await put(`page/${n}.json`, { ...meta, page: n, events: evs, media: mediaFor(evs) });
    }

    // per app (one file per launch group lead)
    const byApp = new Map(); const byWho = new Map();
    folded.forEach((e, i) => {
      const a = lc(e.app);
      if (!byApp.has(a)) byApp.set(a, []);
      byApp.get(a).push(i);
      const w = V.attributedPerson(e);
      if (ADDR.test(w)) { if (!byWho.has(w)) byWho.set(w, []); byWho.get(w).push(i); }
    });
    const breakdown = new Map();
    for (const p of V.TOP_PERIODS) {
      const since = p.secs == null ? null : asOf - p.secs;
      const m = new Map();
      for (const e of folded) {
        const t = H.num(e.time);
        if (since != null && (t == null || t < since)) continue;
        if (H.isTradeEvent(e, apps) || got.has(e)) continue; // a wallet's chips count only what it did itself
        const who = V.attributedPerson(e); const a = lc(e.app);
        if (!m.has(who)) m.set(who, new Map());
        m.get(who).set(a, (m.get(who).get(a) || 0) + 1);
      }
      breakdown.set(p.key, m);
    }
    let appFiles = 0;
    for (const g of H.appGroups(apps)) {
      const idx = byApp.get(g.lead) || [];
      const own = idx.map((i) => folded[i]);
      const d = V.appData({ ...state, events: own }, g.lead);
      const top = {};
      for (const p of V.TOP_PERIODS) {
        top[p.key] = V.topUsers(state, d.feed, p.key).map((r) => {
          const chips = [...(breakdown.get(p.key).get(r.addr) || new Map()).entries()]
            .sort((x, y) => ((y[0] === g.lead) - (x[0] === g.lead)) || (y[1] - x[1]) || (x[0] < y[0] ? -1 : 1));
          return { addr: r.addr, count: r.count, mints: r.mints, last: r.last, apps: chips.slice(0, 3), nApps: chips.length };
        });
      }
      const forms = V.sentenceForms(state, g.lead, d.feed);
      const week = d.feed.filter((e) => e.kind === 'event' && (H.num(e.time) ?? 0) >= asOf - WEEK && !H.isTradeEvent(e, apps)).length; // plain trades never count
      const keep = idx.slice(0, PAGE_SIZE).map((i) => sorted[i]);
      const older = [...new Set(idx.slice(PAGE_SIZE).map((i) => pageOf.get(i)))].sort((x, y) => x - y);
      await put(`app/${g.lead}.json`, { ...meta, app: g.lead, stats: { events: d.events, mints: d.mints, people: d.people, week },
        forms, top, older, total: idx.length, plan: planFor(idx.slice(0, PAGE_SIZE).map((i) => folded[i])), events: keep, media: mediaFor(keep) });
      appFiles++;
    }

    // per wallet (every wallet with events, and every Intake payer: its orders travel with it), grouped
    // by the first two hex characters after 0x: data/wallet/{xx}.json is an object keyed by the full
    // lowercase address, 256 files instead of one per wallet. A group that would pass GROUP_MAX bytes
    // keeps fewer of its largest wallets' newest events: the rest are read from the history pages
    // listed in that wallet's "older" (never page 0, the home file, so "show older" reads page files only).
    const ordersBy = new Map();
    for (const o of ordersSnap.orders || []) { const w = lc(o?.payer); if (!ADDR.test(w)) continue; if (!ordersBy.has(w)) ordersBy.set(w, []); ordersBy.get(w).push(o); }
    for (const w of ordersBy.keys()) if (!byWho.has(w)) byWho.set(w, []);
    // what each wallet collected (every mint to it, whoever sent it: site/collected.mjs) and the UTC days it was
    // active, from all its events, not only the ones its entry keeps: the profile's "collected" tab and summary strip
    const mintsTo = new Map();
    folded.forEach((e, i) => { const to = C.mintTo(e); if (to) { if (!mintsTo.has(to)) mintsTo.set(to, []); mintsTo.get(to).push(i); } });
    for (const w of mintsTo.keys()) if (!byWho.has(w)) byWho.set(w, []);
    const dayEvs = new Map(); // transaction -> the app events in it that name a day (a door)
    // ... or that carry the wish a token was made with (the text its tile shows)
    for (const e of folded) if (e?.args?.day != null || C.wishOf(e)) { const t = lc(e.tx); if (!dayEvs.has(t)) dayEvs.set(t, []); dayEvs.get(t).push(e); }
    const colMemo = new Map(); const actMemo = new Map();
    const collectedFor = (w) => {
      if (colMemo.has(w)) return colMemo.get(w);
      // the mints to it, and the mints appcaster attributes to it (its own events: it minted them, whoever received)
      const evs = [...new Set([...(mintsTo.get(w) || []), ...(byWho.get(w) || []).filter((i) => C.mintTo(folded[i]))])].map((i) => folded[i]);
      // the door a token opened is named by the app's own event in the same transaction
      const near = [...new Set(evs.map((e) => lc(e.tx)))].flatMap((t) => dayEvs.get(t) || []);
      const list = C.collectedOf([...evs, ...near], w);
      const r = { list, media: mediaFor(list.map((x) => ({ contract: x.c, app: x.app, tokenId: x.id }))) };
      colMemo.set(w, r);
      return r;
    };
    const activityFor = (w, idx) => {
      if (actMemo.has(w)) return actMemo.get(w);
      const ts = [...idx, ...(mintsTo.get(w) || [])].map((i) => H.num(folded[i].time)).filter((t) => t != null);
      const days = [...new Set(ts.map(C.dayOf))].sort((x, y) => x - y);
      const r = { first: ts.length ? Math.min(...ts) : null, days };
      actMemo.set(w, r);
      return r;
    };
    const walletEntry = (w, idx, n) => {
      const keep = idx.slice(0, n).map((i) => sorted[i]);
      const older = [...new Set(idx.slice(n).map((i) => pageOf.get(i)))].sort((x, y) => x - y);
      const col = collectedFor(w);
      return { ...meta, wallet: w, stats: statsOf.get(w), older, total: idx.length, orders: ordersBy.get(w) || [], events: keep,
        media: { ...col.media, ...mediaFor(keep) }, collected: col.list, activity: activityFor(w, idx) };
    };
    const statsOf = new Map();
    const groups = new Map();
    for (const [w, idx] of byWho) {
      const pd = V.profileData({ ...state, events: idx.map((i) => folded[i]) }, w);
      statsOf.set(w, { events: pd.did.length, mints: pd.did.filter(H.isMint).length, groups: pd.groups.map((x) => ({ app: x.app, made: x.made, count: x.count })) });
      const g = w.slice(2, 4);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ w, idx, n: Math.min(PAGE_SIZE, idx.length), floor: idx.filter((i) => pageOf.get(i) === 0).length });
    }
    const groupBytes = (list) => Buffer.byteLength(JSON.stringify(Object.fromEntries(list.map((x) => [x.w, walletEntry(x.w, x.idx, x.n)]))));
    const trimmed = [];
    // all 256 groups exist (an empty one is {}), so a profile's group file never 404s
    for (let k = 0; k < 256; k++) { const g = k.toString(16).padStart(2, '0'); if (!groups.has(g)) groups.set(g, []); }
    for (const [g, list] of [...groups].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      list.sort((x, y) => (x.w < y.w ? -1 : 1));
      let bytes = groupBytes(list);
      while (bytes > groupMax) {
        // the wallet with the most events still kept gives up its oldest kept ones, 25 at a time
        const big = list.filter((x) => x.n > x.floor).sort((x, y) => y.n - x.n)[0];
        if (!big) throw new Error(`split: wallet group ${g} is ${bytes} B and nothing is left to move to history pages`);
        big.n = Math.max(big.floor, big.n - 25);
        bytes = groupBytes(list);
      }
      for (const x of list) if (x.n < Math.min(PAGE_SIZE, x.idx.length)) trimmed.push({ wallet: x.w, kept: x.n, total: x.idx.length });
      await put(`wallet/${g}.json`, Object.fromEntries(list.map((x) => [x.w, walletEntry(x.w, x.idx, x.n)])));
    }
    const walletFiles = groups.size; const wallets = byWho.size;

    // transaction -> history page, in 256 small files by the hash's first byte, so a link to an
    // older transaction (#/app/…?tx=…) reads one of them and then the one page that holds it
    const txShards = {};
    sorted.forEach((e, i) => {
      const t = lc(e.tx); if (!/^0x[0-9a-f]{64}$/.test(t)) return;
      const sh = t.slice(2, 4); (txShards[sh] ||= {})[t.slice(4, 16)] = pageOf.get(i);
    });
    for (const [sh, m] of Object.entries(txShards)) await put(`tx/${sh}.json`, { ...meta, tx: m });

    // event-only ABIs
    const evAbis = {};
    for (const [k, v] of Object.entries(abis)) {
      const ev = Array.isArray(v) ? v.filter((x) => x && x.type === 'event') : v;
      evAbis[k] = ev;
      if (Array.isArray(ev) && ev.length) await put(`abi/${lc(k)}.json`, ev);
    }
    const big = Object.entries(sizes).sort((x, y) => y[1] - x[1]).slice(0, 6);
    return { events: sorted.length, pages, appFiles, walletFiles, wallets, trimmed, walletMax: Math.max(0, ...Object.entries(sizes).filter(([k]) => k.startsWith('wallet/')).map(([, v]) => v)), home: sizes['home.json'], people: sizes['people.json'],
      catalogue: sizes['catalogue.json'], largest: big,
      total: Object.values(sizes).reduce((a, b) => a + b, 0) };
  } finally { globalThis.fetch = realFetch; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const r = await split(i > 0 ? { out: path.resolve(process.argv[i + 1]) } : {});
  console.log(JSON.stringify(r, null, 1));
}

/**
 * Sites and other swarm work, worked out at build time (site/sites.json):
 *   data/sites.json       every site not linked to an app: name, url, maker, first and last publish, versions, small screenshot
 *   data/swarm-feed.json  the feed rows: a first publish, updates batched per site per day, swarm pictures and reports
 *                         batched per orderer, kind and day (newest 200 rows)
 * Apps linked to a site get its url (when they had none) and its small screenshot (when they had none) in the catalogue.
 */
export function swarmData(src, apps, media, extra = {}) {
  const thumbs = src.thumbs || {};
  const icons = extra.icons || {}; const shots = extra.shots || {}; const titles = extra.titles || new Map(); const delivered = extra.delivered || new Set(); const alias = extra.alias || {};
  const leads = new Map();
  for (const [a, x] of Object.entries(apps)) if (x?.launchNumber != null && !leads.has(String(x.launchNumber))) leads.set(String(x.launchNumber), a);
  const appHosts = new Set();
  for (const [n, l] of Object.entries(src.appSites || {})) {
    appHosts.add(l.host);
    const a = leads.get(String(n)); if (!a) continue;
    if (!apps[a].siteUrl && /^https:\/\//.test(l.url)) apps[a].siteUrl = l.url;
    // the list's small screenshot, or the screenshot of the live site taken at build time (l.thumb)
    const th = (l.shot ? thumbs[l.shot] : null) || l.thumb || null;
    if (!media[`preview:${a}`] && th) media[`preview:${a}`] = { src: th };
  }
  for (const [a, x] of Object.entries(apps)) {
    let host = null; try { host = new URL(x.siteUrl).host.toLowerCase(); } catch { /* no site */ }
    if (!host) continue;
    appHosts.add(host);
    // an app with a site and no screenshot of its own (Sidenotes): the screenshot of its site taken at build time (scripts/site-icons.mjs)
    if (!media[`preview:${a}`] && !x.previewUrl && shots[host]) media[`preview:${a}`] = { src: shots[host], text: x.name || null };
  }
  const day = (t) => Math.floor((t || 0) / 86400);
  const sites = (src.sites || []).filter((s) => !appHosts.has(s.host)).map((s) => {
    const vs = [...(s.versions || [])].filter((v) => v.at != null).sort((a, b) => a.at - b.at);
    const n = Math.max(vs.length, (s.updates || 0) + 1);
    // first: the first publication when every version was read; otherwise the oldest version read
    // a long sentence in the explorer's name column (a job's status line) is not a name: the host's label is
    const name = extra.names?.[s.host] ? extra.names[s.host] : !s.name || s.name.length > 48 || /^the export|;/.test(s.name) ? s.host.split('.')[0].replace(/-what-people-make-and-m$/, '') : s.name;
    // versions: [job, time, small screenshot or 0, job title or 0] (titles of jobs read from the explorer)
    return { host: s.host, url: s.url, name, maker: s.maker, by: vs[0]?.by || null, first: vs[0]?.at ?? s.at, last: Math.max(s.at ?? 0, ...vs.map((v) => v.at)),
      n, walked: vs.length >= n, versions: vs.map((v) => [v.job, v.at, v.shot && thumbs[v.shot] ? thumbs[v.shot] : 0, titles.get(v.job)?.slice(0, 120) || 0]),
      thumb: (s.shot ? thumbs[s.shot] || null : null) || shots[s.host] || null, shot: s.shot || null, icon: icons[s.host] || null, ...(s.was?.length ? { was: s.was } : {}) };
  }).sort((a, b) => (b.last ?? 0) - (a.last ?? 0));
  markHidden(sites);
  const rows = [];
  for (const s of sites) {
    const base = { host: s.host, name: s.name, url: s.url, ...(s.icon ? { icon: s.icon } : {}), ...(s.hide ? { hide: 1 } : {}) };
    const vs = s.versions;
    // the first publication only when the version list reaches it
    const first = s.walked ? vs[0] : null;
    if (first) rows.push({ ...base, id: `new:${s.host}`, k: 'new', t: first[1], maker: s.by || s.maker, thumb: first[2] || (vs.length === 1 ? s.thumb : null) || shots[s.host] || null, job: first[0], n: 1 });
    const byDay = new Map();
    for (const v of first ? vs.slice(1) : vs) { const d = day(v[1]); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(v); }
    const lastDay = day(s.last);
    for (const [d, ds] of byDay) {
      const v = ds[ds.length - 1];
      rows.push({ ...base, id: `upd:${s.host}:${d}`, k: 'upd', t: v[1], n: ds.length, jt: ds.map((x) => x[3]).filter(Boolean), thumb: v[2] || (d === lastDay ? s.thumb : null) || shots[s.host] || null, job: v[0] });
    }
    // versions the lists did not reach: the newest update's day is known, its count is not (n: 0)
    if (!s.walked && !byDay.has(lastDay)) rows.push({ ...base, id: `upd:${s.host}:${lastDay}`, k: 'upd', t: s.last, n: 0, thumb: s.thumb });
  }
  // a site that belongs to an app: its versions are the app's updates, one row per app and day
  const siteApps = {}; const appDays = new Map();
  for (const s of src.linked || []) {
    const a0 = leads.get(String(s.launch)); if (!a0) continue;
    const app = extra.lead ? extra.lead(a0) : a0;
    for (const h of [s.host, ...(s.was || [])]) { siteApps[h] = app; appHosts.add(h); }
    for (const v of s.versions || []) {
      if (v.at == null) continue;
      const id = `upd:app:${app}:${day(v.at)}`;
      const r = appDays.get(id) || { id, app, host: s.host, name: extra.names?.[s.host] || s.host.split('.')[0], url: s.url, k: 'upd', t: 0, n: 0, jt: [], ...(icons[s.host] ? { icon: icons[s.host] } : {}) };
      r.n++; r.jt.push(...[titles.get(v.job)?.slice(0, 120)].filter(Boolean));
      if (v.at >= r.t) { r.t = v.at; r.job = v.job; r.thumb = (v.shot && thumbs[v.shot]) || (s.shot && thumbs[s.shot]) || shots[s.host] || r.thumb || null; }
      appDays.set(id, r);
    }
  }
  rows.push(...appDays.values());
  const work = new Map();
  for (const w of src.work || []) {
    // a job whose result was delivered to an app already has its "the swarm painted…" row
    if (w.job && delivered.has(w.job)) continue;
    const k = `${w.orderer}|${w.kind}|${day(w.at)}`;
    if (!work.has(k)) work.set(k, { id: `work:${k}`, k: w.kind === 'picture' ? 'pic' : 'report', t: w.at, n: 0, orderer: w.orderer, title: w.title, job: w.job, thumb: w.pic ? thumbs[w.pic] || null : null,
      // the same picture as a token's: its tokenURI image address (read at build time, matched by the file's sha256)
      ...(w.pic && typeof alias[w.pic] === 'string' ? { img: alias[w.pic] } : {}) });
    work.get(k).n++;
  }
  rows.push(...work.values());
  rows.sort((a, b) => (b.t ?? 0) - (a.t ?? 0));
  // the newest rows travel in swarm-feed.json; older ones in pages of 300 (data/swarm/{n}.json), read on "show older"
  const pages = [];
  for (let i = FEED_ROWS; i < rows.length; i += PAGE_SIZE) pages.push(rows.slice(i, i + PAGE_SIZE));
  return {
    list: { readAt: src.readAt, buildBlock: src.buildBlock, counts: src.counts, kinds: src.kinds, sites },
    feed: { readAt: src.readAt, buildBlock: src.buildBlock, appHosts: [...appHosts], known: sites.map((s) => [s.host, s.name, s.n || 1, s.last ?? null, s.maker ? lc(s.maker) : null]), siteApps, was: Object.fromEntries(sites.flatMap((s) => (s.was || []).map((o) => [o, s.host]))), rows: rows.slice(0, FEED_ROWS), pages: pages.length, total: rows.length },
    pages,
  };
}
const FEED_ROWS = 200;

/**
 * data/owners.json, read with the notes: the thing a site, a swarm job or a swarm delivery sits under, from every
 * app, site version and job the build knows, so a thread never depends on which feed rows a visitor has loaded.
 *   sites { host: app address, or the host that replaced it }
 *   jobs  { job id: [site host or app address, title] }
 *   tx    { delivery transaction: job id }
 */
export function ownersData({ src = {}, apps = {}, siteApps = {}, jobsBy = {}, titles = new Map(), deliveries = {}, events = [], leadOf = (_, a) => a, cut = (t) => t }) {
  const sites = {}; const jobs = {};
  const own = (id, to, title = null) => {
    const k = lc(id); if (!/^[0-9a-f-]{36}$/.test(k) || !to || jobs[k]) return;
    const t = cut(title || titles.get(id) || '', 60);
    jobs[k] = t ? [to, t] : [to];
  };
  const byLaunch = new Map();
  for (const [a, x] of Object.entries(apps)) {
    const lead = lc(leadOf(apps, a)); const n = x?.launchNumber != null ? String(x.launchNumber) : null;
    if (n && !byLaunch.has(n)) byLaunch.set(n, lead);
    try { const h = new URL(x.siteUrl).host.toLowerCase(); if (!sites[h]) sites[h] = lead; } catch { /* no site */ }
  }
  for (const [n, l] of Object.entries(src.appSites || {})) if (l?.host && byLaunch.has(n) && !sites[l.host]) sites[l.host] = byLaunch.get(n);
  for (const [h, a] of Object.entries(siteApps)) if (!sites[h]) sites[h] = lc(a);
  for (const s of [...(src.linked || []), ...(src.sites || [])]) {
    for (const old of s.was || []) if (old !== s.host && !sites[old]) sites[old] = s.host;
    for (const id of [s.job, ...(s.versions || []).map((v) => v.job)]) own(id, s.host);
  }
  for (const l of Object.values(src.appSites || {})) if (l?.host) own(l.job, l.host);
  // the jobs an app's contract ordered, then the jobs of the project that launched it
  for (const w of src.work || []) if (apps[lc(w.orderer)]) own(w.job, lc(leadOf(apps, lc(w.orderer))), w.title);
  for (const [w, list] of Object.entries(jobsBy)) if (apps[w]) for (const j of Array.isArray(list) ? list : []) own(j?.id, lc(leadOf(apps, w)), j?.title);
  for (const e of events) if (deliveries[lc(e?.tx)]) own(deliveries[lc(e.tx)], lc(leadOf(apps, lc(e.app))));
  for (const [n, p] of Object.entries(src.projects || {})) if (byLaunch.has(n)) for (const id of [p?.[0], ...(p?.[1] || []).map((v) => v?.[0])]) own(id, byLaunch.get(n));
  return { sites, jobs, tx: deliveries };
}

/**
 * Sites hidden by default on the apps page and in the "new sites" box (behind "show all"):
 * one version and a label or address with "test" or "preview" or a random id (fr-e09dc114), and older
 * copies when several sites share a label (the one with the most versions stays, then the newest).
 */
export { RANDOM_ID, hideReason, markHidden } from '../site/site-hide.mjs';

/** [width, height] of every cached picture under site/ (sharp reads the header only). */
async function mediaDims(media, site) {
  const out = new Map();
  let sharp = null;
  try { sharp = (await import('sharp')).default; } catch { return out; }
  const srcs = new Set(Object.values(media || {}).map((m) => m && m.src).filter((x) => typeof x === 'string' && /^media\/[\w./-]+$/.test(x)));
  await Promise.all([...srcs].map(async (src) => {
    try { const m = await sharp(path.join(site, src)).metadata(); if (m.width && m.height) out.set(src, [m.width, m.height]); } catch { /* not a local picture */ }
  }));
  return out;
}
/** { wallet: [first-publication times] } for hosted sites linked to no app (the builders' site counts). */
export function siteMakersOf(src) {
  const appHosts = new Set(Object.values(src.appSites || {}).map((l) => l.host));
  const out = {};
  for (const s of src.sites || []) {
    if (appHosts.has(s.host)) continue;
    const vs = [...(s.versions || [])].filter((v) => v.at != null).sort((a, b) => a.at - b.at);
    const who = String(vs[0]?.by || s.maker || '').toLowerCase();
    if (!ADDR.test(who)) continue;
    (out[who] ||= []).push(vs[0]?.at ?? s.at ?? null);
  }
  return out;
}
