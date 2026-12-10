// Who really acted, swarm deliveries read live, and one app per launch.
// - CODE: addresses an event named as its actor that have code (helper contracts such as multicall3).
//   SENDERS: transaction -> the wallet that sent it. Both come from site/senders.json (build time,
//   scripts/senders.mjs) and are extended live (live.mjs reads code and senders for new events).
// - LIVE_SWARM: Intake Completed logs read live after the snapshot (tx -> request id).
// - Launch fold: every contract of one launch (and launches with the same name) is one app, led by
//   its main contract. Events keep their own contract in `contract`; `app` becomes the lead.
import { CONTRACTS } from './contracts.mjs';

const lc = (a) => String(a ?? '').toLowerCase();
export const CODE = new Set();
export const SENDERS = new Map();
export const LIVE_SWARM = { completed: new Map(), requests: new Map() };
/** Result pictures of swarm deliveries read live (live.mjs): tx -> {src, name}. */
export const LIVE_RESULTS = new Map();
export function addResults(data) {
  for (const [t, r] of Object.entries(data || {})) {
    if (!/^0x[0-9a-f]{64}$/.test(lc(t)) || !r || typeof r.src !== 'string' || !/^https:\/\//.test(r.src)) continue;
    const dim = (v) => (Number.isSafeInteger(v) && v > 0 && v < 10000 ? v : null);
    LIVE_RESULTS.set(lc(t), { src: r.src, name: typeof r.name === 'string' ? r.name.slice(0, 40) : 'result',
      w: dim(r.w), h: dim(r.h), job: typeof r.job === 'string' && /^[0-9a-f-]{36}$/.test(r.job) ? r.job : null,
      img: typeof r.img === 'string' && /^ipfs:\/\//.test(r.img) ? r.img : null });
  }
}

export function addSenders(data) {
  if (!data || typeof data !== 'object') return;
  for (const a of Array.isArray(data.contracts) ? data.contracts : []) if (/^0x[0-9a-f]{40}$/.test(lc(a))) CODE.add(lc(a));
  for (const [t, f] of Object.entries(data.senders || {})) if (/^0x[0-9a-f]{40}$/.test(lc(f))) SENDERS.set(lc(t), lc(f));
}
export function addSwarm(data) {
  for (const [t, r] of Object.entries(data?.completed || {})) LIVE_SWARM.completed.set(lc(t), lc(r));
  for (const [r, t] of Object.entries(data?.requests || {})) LIVE_SWARM.requests.set(lc(r), lc(t));
}
/** The wallet that sent `tx` when `addr` is a contract that acted inside it; else addr. */
export function realActor(addr, tx) {
  const a = lc(addr);
  if (!CODE.has(a)) return a;
  return SENDERS.get(lc(tx)) || a;
}
export const hasCode = (a) => CODE.has(lc(a));

/**
 * The address an event names as its actor: the leading field of its written sentence
 * ("{deliverer} delivered issue…" -> args.deliverer), else its recorded person.
 */
export function actorAddr(ev, apps) {
  const tpl = apps?.[srcOf(ev)]?.templates?.[ev?.event];
  const m = typeof tpl === 'string' ? /^\{([A-Za-z0-9_]+)\}/.exec(tpl) : null;
  const v = m && m[1] !== 'person' && m[1] !== 'app' ? ev?.args?.[m[1]] : null;
  return typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v) ? lc(v) : lc(ev?.person);
}
/**
 * Events with their actor replaced by the transaction's sender when the actor has code, so the row
 * counts on the sender's profile. apps (with templates) lets a sentence's own actor field decide.
 */
export function withSenders(events, apps = null) {
  return events.map((e) => {
    if (!e) return e;
    const p = actorAddr(e, apps);
    if (!(CODE.has(p) || CONTRACTS.has(p)) || (apps && apps[p])) return e;
    const s = SENDERS.get(lc(e.tx));
    return s ? { ...e, person: s, via: p } : e;
  });
}

const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const foldCache = new WeakMap();
/**
 * contract -> lead, for apps (an object of contract -> app). groups: launchGroups(apps) output,
 * title(g) the display title of a group. Groups with the same title fold into the newest one.
 */
export function foldMap(apps, groupsFn, title) {
  let m = foldCache.get(apps);
  if (m) return m;
  const groups = typeof groupsFn === 'function' ? groupsFn() : groupsFn;
  const byTitle = new Map();
  // "Hamster Hour Token" folds into "Hamster Hour"; the lead is the newest launch without "token" in its name
  for (const g of groups) {
    const s = squash(title(g));
    const k = s.replace(/token$/, '') || s || g.key;
    const n = g.launchNumber ?? -1;
    const tok = /token$/.test(s) ? 1 : 0;
    const cur = byTitle.get(k);
    if (!cur) byTitle.set(k, { lead: g.lead, n, tok, groups: [g] });
    else { cur.groups.push(g); if (tok < cur.tok || (tok === cur.tok && n > cur.n)) { cur.n = n; cur.tok = tok; cur.lead = g.lead; } }
  }
  m = { lead: new Map(), contracts: new Map(), launches: new Map() };
  for (const f of byTitle.values()) {
    const all = [f.lead];
    for (const g of f.groups) for (const c of g.contracts) if (!all.includes(c)) all.push(c);
    for (const c of all) m.lead.set(c, f.lead);
    m.contracts.set(f.lead, all);
    m.launches.set(f.lead, f.groups.map((g) => g.launchNumber).filter((x) => x != null).sort((a, b) => b - a));
  }
  foldCache.set(apps, m);
  return m;
}
/** Events with `app` set to the folded app's lead and `contract` keeping the emitting contract. */
export function foldEvents(events, fm) {
  return events.map((e) => {
    const a = lc(e?.app);
    const lead = fm.lead.get(a);
    return e && lead && lead !== a ? { ...e, app: lead, contract: e.contract || a } : e;
  });
}
/** The contract that emitted an event (for its templates, its mints and their pictures). */
export const srcOf = (e) => lc(e?.contract || e?.app);
