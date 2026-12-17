// One thing that happened = one feed item.
// Events of one transaction are grouped; the item shows one written sentence (the person in
// bold), the minted pictures under it, and two quiet links. Events with no written sentence
// are one small grey line, and runs of them from one app fold into "{n} more from {app}".
// Chain text goes in as text nodes only.

import {
  h, link, img, openWait, appName, walletLabel, shortAddr, safeUrl, txUrl, isAddress, isMint, mintId,
  num, timeText, previewOf, previewSize, mintPicture, canonImg, ZERO, appIcon, swarmMark, swarmRequest, jobUrl, avatarMark, resultPic,
} from './home.mjs';
import { clampText, mintImageSrc, hideIfSlow } from './mint-picture.mjs';
import { avatar, launchTitle, pictureCandidates } from './names.mjs';
import { CONTRACTS } from './contracts.mjs';
import { CODE, SENDERS, realActor, srcOf } from './actors.mjs';
import { txsWords } from './live-apps.mjs';
import TABLES from './feed-tables.json' with { type: 'json' };

const lc = (a) => String(a ?? '').toLowerCase();

/** A known contract that is not an app: a token (IMD), router, pool, lender (scripts/contracts.mjs). */
export function isKnownContract(a) { return CONTRACTS.has(lc(a)); }

/**
 * A wallet a person can be: an address that is not the zero address, not a listed app contract
 * and not a known token or protocol contract. Smart wallets (Safe, ERC-4337, EIP-7702) stay wallets.
 */
export function isWallet(apps, a) {
  const s = lc(a);
  return isAddress(s) && s !== ZERO && !(apps && apps[s]) && !CONTRACTS.has(s) && !CODE.has(s);
}

function argPart(v, apps) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x) => argPart(x, apps)).map((p) => (typeof p === 'string' ? p : p.wallet ? shortAddr(p.wallet) : p.name)).join(', ');
  if (typeof v === 'object') return '';
  const s = String(v);
  if (isAddress(s)) {
    const a = lc(s);
    if (a === ZERO) return 'nobody';
    if (apps && apps[a]) return { app: a, name: appName(apps, a) };
    if (CONTRACTS.has(a)) return shortAddr(a); // a contract is never shown as a person
    return { wallet: a };
  }
  return s;
}

/**
 * A template filled into parts: strings and {wallet} objects. null when a field is missing.
 * {person} is the event's recorded person; the app itself (or the zero address) is never a person.
 */
// The media the feed is drawn with (fillList sets it): a token's own name can carry its printed number.
let FEED_MEDIA = null;
export function setFeedMedia(m) { FEED_MEDIA = m && typeof m === 'object' ? m : null; }
/** The issue number printed on the issue's token ("The IMD Daily | Issue #49 | …" for issue id 48): only from that
 * token's own name (cached media, read live, or site/feed-tables.json built by scripts/issue-names.mjs from every
 * issue the snapshot names). Nothing is inferred from a neighbouring issue: an issue whose name is not known yet
 * is read live (setIssueReader) and, until then or when its name prints no number, the row shows the event's
 * issue id. An app with no issue tokens of its own that names an issue (a paper route delivering The IMD Daily)
 * uses the issue tokens of the app that prints issue numbers, so every row says one number. */
const ISSUE_RE = /\bIssue\s*(?:#|no\.?)\s*(\d+)/i;
const ISSUE_CACHE = new WeakMap();
function issueTable(media) {
  if (media && ISSUE_CACHE.has(media)) return ISSUE_CACHE.get(media);
  const t = {};
  for (const [a, m] of Object.entries(TABLES?.issues || {})) t[a] = { ...m };
  if (media) for (const [k, m] of Object.entries(media)) {
    const mm = /^mint:(0x[0-9a-f]{40}):(\d+)$/.exec(k);
    const n = mm && m && typeof m.text === 'string' ? ISSUE_RE.exec(m.text.split('\n')[0])?.[1] : null;
    if (n) (t[mm[1]] ||= {})[mm[2]] = Number(n);
  }
  if (media) ISSUE_CACHE.set(media, t);
  return t;
}
/** The issue number a token's own name prints, or null. */
export function issueFromName(text) {
  const n = typeof text === 'string' ? ISSUE_RE.exec(text.split('\n')[0])?.[1] : null;
  return n ? Number(n) : null;
}
// (app, issue id) -> asked: an issue whose name is not in the table is read once, live (home.mjs start)
let ISSUE_READER = null; const ISSUE_ASKED = new Set();
export function setIssueReader(fn) { ISSUE_READER = typeof fn === 'function' ? fn : null; }
/** Forget a media object's cached table (a token name was read live into it). */
export function issueMediaChanged(media) { if (media) ISSUE_CACHE.delete(media); }
function issueOwner(t, app) {
  const own = app ? t[lc(app)] : null;
  if (own && Object.keys(own).length) return [lc(app), own];
  const best = Object.entries(t).sort((x, y) => Object.keys(y[1]).length - Object.keys(x[1]).length)[0];
  return best || [null, null];
}
/** A minted picture's label: an issue token says the number its own name prints ("IMD Daily issue #48"), any other token its id. */
export function mintLabel(apps, ev, id, media = FEED_MEDIA) {
  const name = appName(apps, lc(ev?.app));
  const own = issueTable(media && typeof media === 'object' ? media : null)[lc(srcOf(ev))];
  const n = own && /^\d+$/.test(String(id)) ? own[String(id)] : null;
  if (n != null) return `${name} issue #${n}`;
  // an issue token whose own name is not read yet: no number until it is (the token id is not the printed one)
  return own && Object.keys(own).length && /^\d+$/.test(String(id)) ? `${name} issue` : `${name} #${id}`;
}
/** True while an issue's printed number is still being read: the app prints issue numbers, this one's name is not known. */
export function issuePending(issueId, media = FEED_MEDIA, app = null) {
  if (!/^\d+$/.test(String(issueId ?? ''))) return false;
  const [, own] = issueOwner(issueTable(media && typeof media === 'object' ? media : null), app);
  return Boolean(own) && own[String(issueId)] == null;
}
export function printedIssue(issueId, media = FEED_MEDIA, app = null) {
  const id = String(issueId);
  if (!/^\d+$/.test(id)) return null;
  const t = issueTable(media && typeof media === 'object' ? media : null);
  const [owner, own] = issueOwner(t, app);
  if (!own) return null;
  if (own[id] != null) return String(own[id]);
  const k = `${owner}:${id}`;
  if (ISSUE_READER && !ISSUE_ASKED.has(k)) { ISSUE_ASKED.add(k); try { ISSUE_READER(owner, id); } catch { /* the row keeps the issue id */ } }
  return null;
}
// multicall3: the helper contract most deliveries go through, known before any read
const HELPERS = new Set(['0xca11bde05977b3631167028862be2a173976ca11']);
export function templateParts(tpl, ev, apps) {
  if (typeof tpl !== 'string' || !tpl) return null;
  // an issue whose printed number is not read yet is named without one ("published an issue"), never by its id
  if (/\{issueId\}/.test(tpl) && ev?.args?.issueId != null && printedIssue(ev.args.issueId, FEED_MEDIA, ev.contract || ev.app) == null
    && issuePending(ev.args.issueId, FEED_MEDIA, ev.contract || ev.app)) tpl = tpl.replace(/\bissue #?\{issueId\}/g, 'an issue').replace(/\{issueId\}/g, 'an issue');
  const parts = []; let missing = false; let last = 0;
  const re = /\{([A-Za-z0-9_]+)\}/g; let m;
  while ((m = re.exec(tpl))) {
    if (m.index > last) parts.push(tpl.slice(last, m.index));
    last = re.lastIndex;
    const k = m[1];
    let v;
    if (k === 'person') v = argPart(ev.person || ev.app, apps);
    else if (k === 'app') v = { app: lc(ev.app), name: appName(apps, lc(ev.app)) };
    else if ((k === 'id' || k === 'tokenId') && ev.tokenId != null) v = String(ev.tokenId);
    else if (k === 'issueId' && ev.args && ev.args.issueId != null && printedIssue(ev.args.issueId, FEED_MEDIA, ev.contract || ev.app) != null) v = printedIssue(ev.args.issueId, FEED_MEDIA, ev.contract || ev.app);
    else if (ev.args && Object.prototype.hasOwnProperty.call(ev.args, k)) {
      v = argPart(ev.args[k], apps);
      // the sentence's actor (its leading field) is a helper contract (multicall3, a router): the
      // wallet that sent the transaction acted (site/senders.json, read live for new events)
      const raw = lc(ev.args[k]);
      if (m.index === 0 && isAddress(raw) && !(apps && apps[raw]) && (CODE.has(raw) || CONTRACTS.has(raw) || HELPERS.has(raw) || lc(ev.via) === raw)) {
        const s = SENDERS.get(lc(ev.tx)) || (lc(ev.via) === raw ? lc(ev.person) : null);
        v = s && s !== raw ? { wallet: s } : 'someone'; // a contract is never named as the one who acted
      }
    } else { missing = true; v = ''; }
    parts.push(v);
  }
  if (last < tpl.length) parts.push(tpl.slice(last));
  return missing ? null : parts;
}

export const partsText = (parts, names) => parts.map((p) => (typeof p === 'string' ? p : p.wallet ? walletLabel(p.wallet, names) : String(p.name ?? ''))).join('');

/** The written sentence of an event (not a mint), as parts, or null. */
export function writtenParts(ev, apps) {
  if (isMint(ev)) return null;
  return templateParts(apps?.[srcOf(ev)]?.templates?.[ev.event], ev, apps);
}

const mintTo = (ev) => lc(ev?.args?.to);

const TX_RE = /^0x[0-9a-f]{64}$/;

/**
 * Group feed items by transaction. Events of one transaction (any app) become one {kind:'tx'}
 * item. A launch keeps its "new app" item; events logged by the deployment transaction itself
 * go into that launch item (launch.events, launch.activity) instead of a second item.
 * Input is newest first, as buildFeed returns it. Every group lists its source items in
 * `sources`, so a position in the ungrouped list can be found again (legacyStart).
 */
export function groupFeed(items, apps) {
  const out = []; const byTx = new Map();
  for (const it of items || []) {
    if (!it || it.kind !== 'launch') continue;
    const tx = lc(it.tx);
    if (TX_RE.test(tx) && !byTx.has(tx)) byTx.set(tx, { ...it, events: [], sources: [it] });
  }
  for (const it of items || []) {
    if (!it) continue;
    if (it.kind === 'launch') {
      const L = byTx.get(lc(it.tx));
      if (L && L.sources[0] === it) out.push(L);
      else out.push({ ...it, sources: [it] });
      continue;
    }
    if (it.kind !== 'event') { out.push(it); continue; }
    const tx = lc(it.tx);
    // an event a built plan covers joins the transaction group the plan names (plan.tx), drawn as built;
    // only events read after the build (and a launch's own deployment transaction) group by their hash
    const ek = evKey(it);
    const planned = PLANNED.has(ek) && !(byTx.get(tx)?.kind === 'launch');
    const key = planned ? (PLAN_TX.has(ek) ? `plan:${PLAN_TX.get(ek)}` : `planev:${ek}`) : TX_RE.test(tx) ? tx : `solo:${out.length}`;
    let g = byTx.get(key);
    if (!g) {
      g = { kind: 'tx', tx: it.tx, block: it.block, time: it.time, logIndex: it.logIndex, events: [], sources: [] };
      byTx.set(key, g); out.push(g);
    }
    g.events.push(it); g.sources.push(it);
  }
  for (const g of out) {
    if (g && g.kind === 'tx') describeGroup(g, apps);
    else if (g && g.kind === 'launch' && g.events?.length) g.activity = describeGroup({ kind: 'tx', tx: g.tx, events: g.events }, apps);
  }
  return out;
}

/**
 * Where a legacy "?page=N" link (50 ungrouped rows a page) started: the index of the group
 * holding the first row of that old page. 0 for page 1. Out-of-range pages clamp to the last.
 */
export const LEGACY_PAGE = 50;
export function legacyStart(items, groups, pageNo) {
  const p = Number(pageNo);
  const list = items || [];
  if (!Number.isSafeInteger(p) || p <= 1 || !list.length) return 0;
  const pages = Math.max(1, Math.ceil(list.length / LEGACY_PAGE));
  const row = list[(Math.min(p, pages) - 1) * LEGACY_PAGE];
  const i = (groups || []).findIndex((g) => g === row || (g?.sources || []).includes(row));
  return i < 0 ? 0 : i;
}

/** "{wallet} got issue #54 of IMD Daily from Paper Route": a token another app minted to this wallet (the mint's
 * operator is a known app other than the token's), with the number the issue's own name prints; else null. */
export function gotParts(apps, mint, wallet) {
  const op = lc(mint?.args?.operator); const id = mintId(mint);
  const via = op && op !== lc(mint.app) && op !== srcOf(mint) && apps?.[op] ? op : null;
  if (!via || !wallet || id == null) return null;
  const m = / issue #(\d+)$/.exec(mintLabel(apps, mint, id));
  const pending = !m && / issue$/.test(mintLabel(apps, mint, id));
  return [{ wallet }, ` got ${m ? `issue #${m[1]}` : pending ? 'an issue' : `#${id}`} of `, { app: lc(mint.app), name: appName(apps, lc(mint.app)) }, ' from ', { app: via, name: appName(apps, via) }];
}
/** On a profile, a row in which another app delivered a token to this wallet reads from the wallet's side, even when the
 * transaction also wrote the sender's sentence ("0x225f…4d1d delivered issue 54"); the general feed keeps that sentence. */
export function profileParts(it, apps, view) {
  const w = lc(view?.wallet);
  if (!w || !it || it.kind !== 'tx') return null;
  const m = (it.mints || []).find((e) => lc(mintTo(e)) === w && gotParts(apps, e, w));
  return m ? gotParts(apps, m, w) : null;
}
/** Fill in a group's sentence, mints, app and actor. */
export function describeGroup(g, apps) {
  const evs = [...g.events].sort((x, y) => (num(x.logIndex) ?? 0) - (num(y.logIndex) ?? 0));
  // A mint is listed once, for the wallet that received it.
  const seen = new Set(); const mints = [];
  for (const e of evs) {
    if (!isMint(e)) continue;
    const k = `${srcOf(e)}:${mintId(e) ?? ''}:${mintTo(e)}`;
    if (seen.has(k)) continue;
    seen.add(k); mints.push(e);
  }
  let written = null;
  // the first written sentence; one whose actor is the wallet that sent the transaction (a delivery
  // made through multicall3) comes first, since that is what the sender did
  const sender = SENDERS.get(lc(g.tx));
  for (const e of evs) {
    const p = writtenParts(e, apps);
    if (!p) continue;
    if (!written) written = { ev: e, parts: p };
    if (sender && p[0] && typeof p[0] === 'object' && p[0].wallet === sender) { written = { ev: e, parts: p }; break; }
  }
  g.mints = mints;
  g.app = lc(written?.ev.app ?? mints[0]?.app ?? evs[0].app);
  let parts = written?.parts ?? null;
  let actor = parts ? (parts.find((p) => typeof p === 'object')?.wallet ?? null) : null;
  // a helper contract (multicall3, a router) is never the one who acted: the transaction's sender is
  if (parts && actor && CODE.has(actor)) {
    const s = realActor(actor, g.tx);
    if (s !== actor) { const was = actor; parts = parts.map((p) => (p && typeof p === 'object' && p.wallet === was ? { wallet: s } : p)); actor = s; }
  }
  const recipients = [...new Set(mints.map(mintTo).filter((a) => isWallet(apps, a)))];
  // the same written event several times in one transaction (one delivery to four subscribers):
  // one sentence, the first recipient named, "and N more"
  const named = new Set();
  if (parts && written) {
    const same = evs.filter((e) => e.event === written.ev.event && srcOf(e) === srcOf(written.ev));
    const at = parts.map((p, i) => (p && typeof p === 'object' && p.wallet && i > 0 ? i : -1)).filter((i) => i >= 0).pop();
    if (same.length > 1 && at != null) {
      const vals = [];
      for (const e of same) {
        const w = templateParts(apps?.[srcOf(e)]?.templates?.[e.event], e, apps)?.[at]?.wallet;
        if (w && !vals.includes(w)) vals.push(w);
      }
      vals.forEach((w) => named.add(w));
      if (vals.length > 1) { parts = [...parts.slice(0, at + 1), ' ', { more: vals.length - 1, name: `and ${vals.length - 1} more` }, ...parts.slice(at + 1)]; g.alsoTo = vals; }
    }
    for (const p of parts) if (p && typeof p === 'object' && p.wallet) named.add(p.wallet);
  }
  if (!parts && mints.length) {
    const ids = [...new Set(mints.map((e) => mintId(e)).filter((x) => x != null))];
    const appPart = { app: lc(mints[0].app), name: appName(apps, lc(mints[0].app)) };
    const nums = ids.length ? ` ${ids.slice(0, 5).map((x) => `#${x}`).join(', ')}${ids.length > 5 ? ` and ${ids.length - 5} more` : ''}` : '';
    actor = recipients[0] ?? null;
    parts = actor ? [{ wallet: actor }, ' minted ', appPart, nums] : [appPart, ` minted${nums || ' a token'}`];
    // a copy another app delivered (Paper Route minting an IMD Daily issue to a subscriber): "got issue #54 of IMD Daily from Paper Route"
    if (actor && ids.length) parts = gotParts(apps, mints[0], actor) || parts;
  }
  const also = recipients.filter((a) => a !== actor && !named.has(a));
  g.others = also.length; g.alsoFor = also;
  // Who did it, from the transaction (never from the app's name): the swarm when the Intake
  // contract completed a job in it; a person when a wallet acted; else the app by its own rules.
  g.request = swarmRequest(g.tx);
  g.who = g.request ? 'swarm' : actor && isWallet(apps, actor) ? 'person' : 'app';
  if (parts) { g.said = true; g.parts = parts; g.actor = actor; return g; }
  // No written sentence: one plain grey line, never the raw event name. The app itself is never a person.
  const app = appName(apps, g.app);
  const who = evs.map((e) => lc(e.person)).find((a) => isWallet(apps, a)) ?? null;
  g.said = false; g.actor = who;
  if (g.who !== 'swarm') g.who = who ? 'person' : 'app';
  const appPart = { app: g.app, name: app };
  g.settings = evs.every((e) => isSetting(e.event));
  g.parts = g.settings ? [appPart, ' changed a setting'] : who ? [{ wallet: who }, ' used ', appPart] : [appPart, ' recorded an update'];
  return g;
}

/**
 * When several people did the same thing, show it once. Consecutive transaction items with the
 * same app, the same written sentence (the person aside) and the same picture or object become
 * one {merged:true} item: rows (the separate items, newest first), actors (distinct wallets, in
 * that order), the sentence with the names joined, the newest item's pictures, time and tx.
 * Only items whose person is a wallet merge, and only when both show the same full set of
 * cached pictures (pictureKey); an item whose pictures are not all known never merges.
 * Profile pages do not call this: nothing is merged across people there.
 */
export const NAMES_SHOWN = 3;
/** Settings and admin events: "{app} changed a setting". */
export const SETTING_RE = /(?:Set|Setting|Settings|Configured|Config|Updated|Changed|Paused|Unpaused|Pause|Enabled|Disabled|Upgraded|Initialized|Ownership\w*|Role\w*|Admin\w*|Allowlist\w*|Whitelist\w*)$|^(?:Ownership|Role|Admin|Pause|Unpause)/;
export const isSetting = (name) => SETTING_RE.test(String(name || ''));
function sentenceKey(g, apps) {
  if (!g || g.kind !== 'tx' || !g.said || !g.actor || !isWallet(apps, g.actor) || g.others) return null;
  if (!g.parts.some((p) => p && typeof p === 'object' && p.wallet === g.actor)) return null;
  const text = g.parts.map((p) => (typeof p === 'string' ? p : p.wallet === g.actor ? '\u0000' : p.wallet ? `w:${p.wallet}` : p.more ? `m:${p.more}` : `a:${p.app}`)).join('');
  return `${g.app}|${(g.mints || []).length ? 'pic' : ''}|${text}`;
}
/**
 * The full set of pictures a transaction item shows, as one key: '' when it mints nothing,
 * the sorted distinct cached picture files otherwise, and null (unknown) when any of its mints
 * has no cached picture yet. Two items merge only when their keys are known and equal, so a
 * picture that differs after the first mint is never hidden behind another transaction's.
 */
export function pictureKey(g, media) {
  const mints = g?.mints || [];
  if (!mints.length) return '';
  const srcs = new Set();
  for (const e of mints) {
    const m = media?.[`mint:${srcOf(e)}:${mintId(e)}`];
    if (!(m && typeof m === 'object' && typeof m.src === 'string' && m.src)) return null;
    srcs.add(canonImg(m.img || m.src)); // the image address read from the tokenURI when known
  }
  return [...srcs].sort().join('|');
}
export function namesParts(actors, max = NAMES_SHOWN) {
  // up to three people are all named; with more, the two newest and "and N more" ("{a}, {b} and 3 more")
  const shown = actors.length <= max ? actors : actors.slice(0, 2);
  const more = actors.length - shown.length;
  const out = [];
  shown.forEach((a, i) => {
    if (i > 0) out.push(i === shown.length - 1 && !more ? ' and ' : ', ');
    out.push({ wallet: a });
  });
  if (more > 0) out.push(' ', { more, name: `and ${more} more` });
  return out;
}
/**
 * One row per kind of thing (point 2 of the fix pass). Input: transaction groups, newest first.
 * - The swarm making something is always its own row.
 * - People doing the same thing to the same object fold into one row: same app, same action
 *   (the sentence with the person and any quoted words left out, so the door, issue or token is
 *   part of it), within 24 hours of the newest. The row sits at its newest event.
 * - One person repeating an identical sentence on the same app within an hour: one row ending "×3".
 * Nothing here depends on pictures, so a picture that loads later never regroups the feed.
 */
export const DAY = 86400;
export const HOUR = 3600;
const QUOTE_RE = /“[^”]*”/g;
const actorText = (g) => g.parts.map((p) => (typeof p === 'string' ? p : p.wallet === g.actor ? '\u0000' : p.wallet ? `w:${p.wallet}` : p.more ? `m:${p.more}` : `a:${p.app}`)).join('');
export function actionKey(g, apps) {
  if (!g || g.kind !== 'tx' || !g.said || g.who === 'swarm' || !g.actor || !isWallet(apps, g.actor) || g.others) return null;
  if (!g.parts.some((p) => p && typeof p === 'object' && p.wallet === g.actor)) return null;
  return `${g.app}|${actorText(g).replace(QUOTE_RE, '\u0001')}`;
}
export const quotesOf = (parts) => [...(parts || []).filter((p) => typeof p === 'string').join('').matchAll(QUOTE_RE)].map((m) => m[0]);
export function mergePeople(groups, apps) {
  const list = groups || [];
  const clusters = new Map(); const member = new Map(); // index -> cluster
  list.forEach((g, i) => {
    const k = actionKey(g, apps);
    if (!k) return;
    let c = clusters.get(k);
    if (!c || (num(list[c.idx[0]].time) ?? 0) - (num(g.time) ?? 0) > DAY) { c = { idx: [] }; clusters.set(k, c); }
    c.idx.push(i); member.set(i, c);
  });
  // units: index lists shown as one row at their first (newest) index
  const head = new Map(); const skip = new Set();
  for (const c of new Set(member.values())) {
    const actors = [...new Set(c.idx.map((i) => list[i].actor))];
    const units = [];
    if (actors.length >= 2) units.push(c.idx);
    else {
      let run = null;
      for (const i of c.idx) {
        const same = run && actorText(list[i]) === actorText(list[run[0]]) && (num(list[run[0]].time) ?? 0) - (num(list[i].time) ?? 0) <= HOUR;
        if (same) run.push(i); else { if (run) units.push(run); run = [i]; }
      }
      if (run) units.push(run);
    }
    for (const u of units) { if (u.length < 2) continue; head.set(u[0], u); for (const i of u.slice(1)) skip.add(i); }
  }
  const out = [];
  list.forEach((g, i) => {
    if (skip.has(i)) return;
    const u = head.get(i);
    out.push(u ? peopleRow(u.map((j) => list[j])) : g);
  });
  return out;
}
/** The row for several groups doing the same thing (newest first): names joined, or one name and "×N". */
function peopleRow(rows) {
  const g = rows[0];
  const actors = [...new Set(rows.map((r) => r.actor))];
  const m = { ...g, merged: true, rows, actors, events: rows.flatMap((r) => r.events || []), sources: rows.flatMap((r) => r.sources || []), base: g.parts };
  if (actors.length < 2) { m.repeat = rows.length; return m; }
  const at = g.parts.findIndex((p) => p && typeof p === 'object' && p.wallet === g.actor);
  const quotes = [...new Set(rows.flatMap((r) => quotesOf(r.parts)))];
  // adjacent text fragments as one ("gave the word “" + "hoodie" + "” to door "), so a quote is one string
  let rest = [];
  for (const p of g.parts.slice(at + 1)) {
    if (typeof p === 'string' && typeof rest[rest.length - 1] === 'string') rest[rest.length - 1] += p; else rest.push(p);
  }
  if (quotes.length) {
    // "gave the word “x” to door 9 of {app}" -> "gave words to door 9 of {app}: “x”, “y”, “z”"
    rest = rest.map((p) => (typeof p === 'string' ? p.replace(/\bthe word “[^”]*”/g, 'words').replace(/\s*“[^”]*”/g, '') : p));
    const shown = quotes.slice(0, 6);
    rest.push(`: ${shown.join(', ')}${quotes.length > shown.length ? ` and ${quotes.length - shown.length} more` : ''}`);
  }
  m.parts = [...g.parts.slice(0, at), ...namesParts(actors), ...rest];
  return m;
}
/** Kept for callers of the earlier fold: the picture fold is undone, groups pass through. */

/**
 * A picture is shown large once: on the row of whoever made it (the swarm's row, else the oldest
 * row in the loaded feed that shows it, the mint that created it). Any other row about the same
 * picture shows it as a 64px thumbnail. If the maker's row is not on the page, the newest row on the
 * page about it shows it large. Sets it.picMode = 'big' | 'thumb' on the page's rows.
 * The same picture = the same image address (the token's tokenURI image read at build time, m.img).
 */
export function picKeyOf(g, media) {
  // a swarm work row ("the swarm made a picture for {app}", one job) names its picture by the token image address it matches
  if (g && g.kind === 'swarmrow') return g.k === 'pic' && g.n === 1 && typeof g.img === 'string' && g.img ? canonImg(g.img) : null;
  if (!g || g.kind !== 'tx') return null;
  if (g.who === 'swarm' && !(g.mints || []).length) { const r = resultPic(g.tx); return canonImg(r?.img || r?.src) || null; }
  const e = (g.mints || []).find((x) => mintId(x) != null);
  if (!e) return null;
  const m = media?.[`mint:${srcOf(e)}:${mintId(e)}`];
  // scripts/token-images.mjs gives every token of one image address the same cached file, and a painted
  // door the swarm's delivered result file, so the cached file names the picture for the mint and the swarm row alike
  // the image address the tokenURI names (m.img), so a cached .webp and the live address are one picture
  return m && typeof m === 'object' && (typeof m.img === 'string' && m.img ? canonImg(m.img) : typeof m.src === 'string' && m.src ? canonImg(m.src) : null) || null;
}
/**
 * Whether a row really draws its picture when it is given the large one: a site or swarm work row with its picture, a
 * row with a minted token, or a swarm delivery whose result picture is known. Only such a row is given it large.
 */
export function drawsPicture(g) {
  if (!g) return false;
  if (g.kind === 'swarmrow') return Boolean(g.thumb);
  if (g.kind !== 'tx' || !g.said) return false;
  if ((g.mints || []).some((x) => mintId(x) != null)) return true;
  return g.who === 'swarm' && Boolean(resultPic(g.tx));
}
/**
 * memo (optional, one per list kept for the visit): which row owns each picture large, by picture key -> row key
 * (groupKey), so a row's picture mode is the same on the first draw and every later draw (a filter, "show more" or a
 * live read redraws the list). The owner is chosen from `all`, the unfiltered feed, once: the swarm's row if it draws
 * the picture; if the swarm's row draws none, the newest row about it; else the oldest row that draws it. On an
 * unfiltered page that does not reach that row yet, the newest row on the page that draws it is chosen instead.
 * Every filtered or paginated view carries the same owner: it is large there, every other row about it is a thumbnail.
 * The owner is chosen again only if it is gone from the feed or no longer draws that picture.
 */
export function placePictures(page, all, media, memo = null, { filtered = false } = {}) {
  const keys = new Map();
  const key = (g) => { if (!keys.has(g)) keys.set(g, picKeyOf(g, media)); return keys.get(g); };
  const swarm = (g) => g.who === 'swarm' || g.kind === 'swarmrow';
  const base = all || page || [];
  const byKey = new Map(); for (const g of base) { const gk = groupKey(g); if (!byKey.has(gk)) byKey.set(gk, g); }
  const maker = new Map(); const newest = new Map();
  const silent = new Set(); // pictures whose swarm row draws none: the newest row about it keeps it large
  for (const g of base) {
    const k = key(g); if (!k) continue;
    if (!drawsPicture(g)) { if (swarm(g)) silent.add(k); continue; }
    if (!newest.has(k)) newest.set(k, g);
    const c = maker.get(k);
    // the swarm's row wins; otherwise the oldest row that shows it (the feed is newest first)
    if (!c || !swarm(c)) maker.set(k, g);
  }
  const onPage = new Map((page || []).map((g) => [groupKey(g), g]));
  const owner = new Map(); // picture -> owner row key
  for (const g of page || []) {
    const k = key(g); if (!k || owner.has(k)) continue;
    const was = memo?.get(k);
    const wasRow = was != null ? byKey.get(was) || onPage.get(was) : null;
    if (wasRow && key(wasRow) === k && drawsPicture(wasRow)) { owner.set(k, was); continue; }
    const c = maker.get(k);
    let pick = !c ? null : silent.has(k) && !swarm(c) ? newest.get(k) : c;
    // an unfiltered page that does not reach the chosen row yet: the newest row on it that draws the picture
    if (pick && !onPage.has(groupKey(pick)) && !filtered) pick = (page || []).find((x) => key(x) === k && drawsPicture(x)) || pick;
    if (!pick) continue;
    owner.set(k, groupKey(pick));
    memo?.set(k, groupKey(pick));
  }
  for (const g of page || []) { const k = key(g); g.picMode = !k ? null : owner.get(k) === groupKey(g) && drawsPicture(g) ? 'big' : 'thumb'; }
  return page;
}

export function groupKey(g) {
  if (!g) return null;
  if (g.kind === 'upkeep' || g.kind === 'hold' || g.kind === 'note') return g.key;
  if (g.merged) return `merged:${lc(g.tx)}:${g.rows.length}`;
  if (g.kind === 'swarmrow') return `swarmrow:${g.id}`;
  if (g.folded) return `folded:${lc(g.tx)}:${g.lines.length}`;
  if (g.kind === 'launch') return `launch:${lc(g.app)}`;
  return `tx:${lc(g.tx)}:${g.events?.[0]?.logIndex ?? ''}`;
}

// ---------- DOM ----------

/** A wallet's name (ENS checked both ways) or short address, linked to its profile. */
export function walletLink(doc, addr, names, cls = 'who') {
  const a = h(doc, 'a', { href: `#/profile/${lc(addr)}`, class: cls, 'data-wallet': lc(addr) }, walletLabel(addr, names));
  return a;
}

/** A name with its 20px mark directly before it, kept on one line. */
export function walletName(doc, addr, names, cls = 'who') {
  return h(doc, 'span', { class: 'nm' }, avatarMark(doc, addr), walletLink(doc, addr, names, cls));
}
export function appNameMark(doc, apps, addr, name, cls = 'app-link') {
  return h(doc, 'span', { class: 'nm' }, appIcon(doc, apps, addr), link(doc, `#/app/${lc(addr)}`, String(name ?? ''), cls));
}

/**
 * Leave out what the page already says. view: {wallet?: the profile's address, app?: the app page's
 * (or profile group's) address}. A leading person who is the page's wallet is dropped
 * ("made a wish on changeme"); the page's own app is dropped with the word that led to it
 * ("pegzeus.eth made a wish"), unless the app is the subject of the sentence.
 */
export function omitParts(parts, view) {
  if (!view || (!view.wallet && !view.app)) return parts;
  let out = [...parts];
  if (view.wallet && out[0] && typeof out[0] === 'object' && out[0].wallet === lc(view.wallet) && out.length > 1) {
    out = out.slice(1);
    if (typeof out[0] === 'string') out[0] = out[0].replace(/^[\s:]+/, '');
  }
  // "… for {this wallet}", "… to {this wallet}": the page is this wallet's
  if (view.wallet) {
    for (let i = out.length - 1; i > 0; i--) {
      const p = out[i];
      if (!p || typeof p !== 'object' || p.wallet !== lc(view.wallet) || typeof out[i - 1] !== 'string' || !/\b(?:for|to)\s*$/.test(out[i - 1])) continue;
      if (out[i + 1] === ' ' && out[i + 2]?.more) continue; // "to {a} and 3 more" keeps its name
      out[i - 1] = out[i - 1].replace(/\s*\b(?:for|to)\s*$/, '');
      out.splice(i, 1);
    }
    out = out.filter((p) => p !== '');
  }
  if (view.app) {
    for (let i = out.length - 1; i > 0; i--) {
      const p = out[i];
      if (!p || typeof p !== 'object' || p.wallet || lc(p.app) !== lc(view.app)) continue;
      const next = typeof out[i + 1] === 'string' ? out[i + 1] : '';
      const prev = typeof out[i - 1] === 'string' ? out[i - 1] : null;
      if (prev != null) {
        // "through the {app} pool" -> "through the pool"; "a wish on {app}" -> "a wish"
        out[i - 1] = /\bthe\s*$/i.test(prev) && /^\s+[a-z]/.test(next) && !/^\s+and\b/.test(next)
          ? prev.replace(/\s+$/, '') // "through the {app} pool" -> "through the pool"
          : prev.replace(/\s*(?:\b(?:on|in|of|at|from|to|for|with|through|into|by)\b(?:\s+the)?)?\s*$/i, ''); // "a wish on {app}" -> "a wish"
      }
      out.splice(i, 1);
    }
    out = out.filter((p) => p !== '');
  }
  return out.length ? out : parts;
}

function sentence(doc, parts, names, cls = 'sentence', view = null, apps = null, opener = null) {
  const p = h(doc, 'p', { class: cls });
  for (const part of omitParts(parts, view)) {
    if (typeof part === 'string') {
      if (Array.from(part).length > 280) p.appendChild(clampText(doc, 'span', 'long', part));
      else {
        // imd's own favicon, 20px, directly before "the swarm"
        const bits = part.split(/(the swarm)/);
        for (const b of bits) {
          if (b === 'the swarm') { const mk = swarmMark(doc, 'mark'); p.appendChild(mk ? h(doc, 'span', { class: 'nm swarm-nm' }, mk, h(doc, 'span', null, b)) : doc.createTextNode(b)); }
          else if (b) p.appendChild(doc.createTextNode(b));
        }
      }
    } else if (part.wallet) p.appendChild(walletName(doc, part.wallet, names));
    else if (part.more) p.appendChild(opener ? opener(part.name) : doc.createTextNode(part.name));
    else p.appendChild(appNameMark(doc, apps, part.app, part.name));
  }
  return p;
}
const mentionsApp = (parts, app) => (parts || []).some((p) => p && typeof p === 'object' && !p.wallet && lc(p.app) === lc(app));


// The line under a sentence: the kind tag, the app (only when neither the sentence nor the page
// names it), the time and, for swarm work, the job the app ordered.
function subLine(doc, it, name, now, extra, view = null, apps = null) {
  // a swarm row's line is only the time
  const swarm = it.who === 'swarm';
  const showApp = !swarm && !(view && lc(view.app) === lc(it.app)) && !mentionsApp(it.parts, it.app);
  // no time read: the time is left out (never "time unknown")
  const bits = [
    showApp ? appNameMark(doc, apps, it.app, name) : null,
    num(it.time) != null ? h(doc, 'span', { 'data-time': num(it.time), title: it.block != null ? `block ${it.block}` : 'block unknown' }, timeText(it.time, now)) : null,
    swarm ? null : extra || null,
    it.eachBtn || null,
  ].filter(Boolean);
  const p = h(doc, 'p', { class: 'sub' });
  bits.forEach((b, i) => { if (i) p.appendChild(doc.createTextNode(' · ')); p.appendChild(typeof b === 'string' ? doc.createTextNode(b) : b); });
  return p;
}

const HIDE_SITE = Symbol('the page is this app'); // an app's own page already has its "open site" button
/**
 * "and 3 more" as a button that opens `list` (the same list "show each" opens). The words stay; aria-expanded says which.
 */
function listOpener(doc, list, cls = 'and-more') {
  return (words) => {
    const b = h(doc, 'button', { type: 'button', class: cls, 'aria-expanded': 'false' }, words);
    b.addEventListener?.('click', () => {
      const open = b.getAttribute('aria-expanded') === 'true';
      if (open) list.setAttribute('hidden', ''); else list.removeAttribute('hidden');
      b.setAttribute('aria-expanded', String(!open));
      globalThis.appcaster?.namesSoon?.();
    });
    return b;
  };
}
/** The other wallets of one transaction (copies delivered, tokens minted for them), one line each. */
function walletLines(doc, it, wallets, apps, names, now) {
  return h(doc, 'ol', { class: 'each-lines', hidden: '' }, ...wallets.map((w) => {
    const m = (it.mints || []).find((e) => mintTo(e) === w);
    return eachLine(doc, { actor: w, app: it.app, tx: it.tx, time: it.time, parts: [{ wallet: w }, m && mintId(m) != null ? ` ${mintLabel(apps, m, mintId(m))}` : ''] }, names, now, apps);
  }));
}
/** A label with a full form (1280) and a short form (390), so the footer row never wraps. */
function twoWay(doc, long, short) {
  return [h(doc, 'span', { class: 'lab-long' }, long), h(doc, 'span', { class: 'lab-short', 'aria-hidden': 'true' }, short)];
}
// ---------- the bar under every row ----------
const SVG = 'http://www.w3.org/2000/svg';
const ICON_PATHS = {
  // a speech bubble and a heart, drawn here (no icon library); stroke only, filled when pressed
  talk: 'M4 5h16v11H11l-4 4v-4H4z',
  like: 'M12 20l-7.5-7.3a4.6 4.6 0 0 1 6.5-6.5l1 1 1-1a4.6 4.6 0 0 1 6.5 6.5z',
};
/** An inline 18 px icon from this file's paths: no fill, stroke 1.8, square caps, mitred joins (filled with ink when liked). */
export function actIcon(doc, kind) {
  if (typeof doc.createElementNS !== 'function') return h(doc, 'span', { class: `ico ico-${kind}`, 'aria-hidden': 'true' });
  const svg = doc.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '18', height: '18', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'square', 'stroke-linejoin': 'miter', 'aria-hidden': 'true', focusable: 'false', class: `ico ico-${kind}` })) svg.setAttribute(k, v);
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', ICON_PATHS[kind]);
  svg.appendChild(path);
  return svg;
}
/** A bubble or heart button: the icon, then its count when above zero. */
export function actButtonOf(doc, kind, n, attrs = {}) {
  const words = kind === 'talk' ? (n ? `${n} ${n === 1 ? 'note' : 'notes'}` : 'notes') : (n ? `${n} ${n === 1 ? 'like' : 'likes'}` : 'like');
  const b = h(doc, 'button', { type: 'button', class: `act act-${kind}`, 'aria-label': attrs['aria-label'] || words, ...attrs }, actIcon(doc, kind),
    n > 0 ? h(doc, 'span', { class: 'act-n' }, String(n)) : null);
  return b;
}
/**
 * The bar under a row, the same on every row: bubble, heart (and "all 4 notes on {thing}") on the left; a quiet
 * "tx ↗", then an outlined "app ↗" (or "site ↗") on the right. Until the notes are read the bubble and heart are
 * drawn without counts, so the row keeps its height.
 */
export function rowBarOf(doc, { tx = null, site = null, siteWord = 'app', extra = [] } = {}) {
  const t = txUrl(tx);
  const talk = actButtonOf(doc, 'talk', 0, { 'aria-disabled': 'true', 'data-slot': 'talk' });
  const like = actButtonOf(doc, 'like', 0, { 'aria-disabled': 'true', 'data-slot': 'like' });
  const out = site ? link(doc, site, `${siteWord} ↗`, 'out-btn', true) : null;
  if (out) { out.setAttribute('aria-label', `open the ${siteWord}'s own site`); out.setAttribute('data-out', siteWord); }
  const txa = t ? link(doc, t, 'tx ↗', 'q tx-link', true) : null;
  if (txa) txa.setAttribute('aria-label', 'transaction on etherscan');
  return h(doc, 'div', { class: 'bar' }, talk, like, h(doc, 'span', { class: 'bar-gap' }), ...extra.filter(Boolean), txa, out);
}
/** The item's bar: its transaction, the app's site, and a swarm row's request transaction. */
function quietLinks(doc, site, name, tx, request = null, ...extra) {
  if (extra[0] === HIDE_SITE) extra.shift();
  const r = request ? jobUrl(request) : null;
  const req = r ? (() => {
    // "request" where three full labels do not fit (320 wide); the name stays "request transaction"
    const a = link(doc, r, '', 'q', true);
    a.replaceChildren?.(h(doc, 'span', { class: 'lab-req-long' }, 'request ↗'), h(doc, 'span', { class: 'lab-req-short', 'aria-hidden': 'true' }, 'req ↗'));
    a.setAttribute('aria-label', 'request transaction');
    return a;
  })() : null;
  return rowBarOf(doc, { tx, site, siteWord: 'app', extra: [req, ...extra] });
}
/**
 * A wish: the sentence up to the wish ("pegzeus.eth made a wish on changeme"), then the wish's own
 * text, once, on the light blue card. The text after the sentence's last name or app (its string
 * fragments joined) splits at its first colon, so a colon inside the wish stays in the wish.
 */
export function splitWish(parts) {
  const last = parts.map((p, i) => (typeof p === 'string' ? -1 : i)).filter((i) => i >= 0).pop();
  if (last == null) return null;
  const tail = parts.slice(last + 1).map((x) => String(x)).join('');
  const m = /^([^:]*?):\s*([\s\S]*\S[\s\S]*)$/.exec(tail);
  if (!m) return null;
  return { parts: [...parts.slice(0, last + 1), m[1]].filter((x) => x !== ''), text: m[2].trim() };
}

/** One feed item (a launch or a transaction group). ctx: {loader?, onMedia?, eager?}. */
/** Sidenotes hooks, filled by notes.mjs install() (loaded later with import()): row draws a note row, bar adds
 * "3 notes" / "add a note" to a row's bottom line, groups gives the note rows, panel an app's or site's notes tab. */
export const NOTES = { ready: false, row: null, bar: null, groups: () => [], panel: null, count: () => 0, sig: () => '', empty: () => 'reading notes…' };
/** Notes, replies, likes and hides count for their author as on the Sidenotes page, with a Sidenotes chip. */
export function withNotePeople(rows, since = null) {
  if (!NOTES.ready || !NOTES.people) return rows;
  const out = rows.map((r) => ({ ...r, apps: new Map(r.apps instanceof Map ? r.apps : r.apps || []) }));
  const at = new Map(out.map((r) => [r.addr, r]));
  for (const n of NOTES.people(since)) {
    const r = at.get(n.addr);
    if (r) { r.count += n.count; r.apps.set(NOTES.sidenotes, (r.apps.get(NOTES.sidenotes) || 0) + n.count); }
    else { const x = { addr: n.addr, count: n.count, mints: 0, apps: new Map([[NOTES.sidenotes, n.count]]), last: null }; out.push(x); at.set(n.addr, x); }
  }
  return Object.assign(out.sort((x, y) => (y.count - x.count) || (x.addr < y.addr ? -1 : 1)), { checking: rows.checking || 0 });
}
/** One feed item, with its notes control at the right of its bottom line. */
export function groupItem(doc, it, apps, media, names, now, ctx = {}) {
  if (it?.kind === 'note') return NOTES.row ? NOTES.row(doc, it, apps, names, now, ctx) : h(doc, 'li', { class: 'item', 'data-key': it.key });
  const li = groupItem0(doc, it, apps, media, names, now, ctx);
  if (NOTES.bar && li && it && it.kind !== 'hold') { try { NOTES.bar(doc, li, it, apps); } catch { /* the row stands without notes */ } }
  return li;
}
function groupItem0(doc, it, apps, media, names, now, ctx = {}) {
  const view = ctx.view || null;
  const name = appName(apps, it.app);
  const site = safeUrl(apps?.[it.app]?.siteUrl);
  if (it.kind === 'hold') return openWait(doc, it);
  if (it.kind === 'swarmrow') return swarmRowItem(doc, it, names, now, apps);
  // an app's own upkeep, folded per app per day: one line, then the same bar as every row about an app
  // (its one transaction's "tx ↗" when the fold holds one, the app's own site at the right)
  // the same skeleton as every row: sentence, a time line (the fold's day: "today"), the bar
  if (it.kind === 'upkeep') return h(doc, 'li', { class: 'item upkeep-line', 'data-key': groupKey(it), 'data-app': it.app },
    h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' },
      h(doc, 'p', { class: 'sentence' }, appNameMark(doc, apps, it.app, name, 'app-link'), ` · ${it.n} upkeep ${it.n === 1 ? 'transaction' : 'transactions'}${dayWords(it.time, now)}`),
      num(it.time) != null ? h(doc, 'p', { class: 'sub' }, h(doc, 'span', { class: 'when' }, dayWords(it.time, now).replace(/^ (?:on )?/, ''))) : null)),
    quietLinks(doc, site, name, it.n === 1 ? it.tx : null));
  if (it.kind === 'launch') {
    const title = launchTitle(apps, it.app, it.launchNumber);
    const src = previewOf(it.app, apps?.[it.app], media);
    // the corner button opens the original screenshot (the catalogue's previewUrl), not the cached copy shown here
    const shot = src ? img(doc, src, `screenshot of ${title}`) : null;
    const whole = safeUrl(apps?.[it.app]?.previewUrl);
    if (shot && whole && whole !== src) shot.setAttribute('data-full', whole);
    // events the deployment transaction logged, kept inside this one item
    const act = it.activity || null;
    return h(doc, 'li', { class: 'item launch', 'data-key': groupKey(it) },
      h(doc, 'div', { class: 'row' },
        h(doc, 'div', { class: 'body' },
          h(doc, 'p', { class: 'sentence' }, 'new app: ', appNameMark(doc, apps, it.app, title, 'who')),
          subLine(doc, { ...it, parts: [{ app: it.app }], who: 'launch' }, name, now, Array.isArray(it.contracts) && it.contracts.length > 1 ? `${it.contracts.length} contracts` : null, view, apps),
          act ? sentence(doc, act.parts, names, 'rawline launch-activity', view, apps) : null)),
      shot ? sizedFigure(doc, 'pic shot-pic', shot, ...previewSize(it.app, apps?.[it.app], media)) : null,
      act ? mintPics(doc, act, apps, media, ctx) : null,
      quietLinks(doc, site, title, it.tx));
  }
  if (!it.said) {
    // an app's activity with no sentence template ("Flash Loan Arbitrage changed a setting"): the same sentence,
    // time line and bar as every row
    return h(doc, 'li', { class: `item plain who-${it.who || 'app'}`, 'data-key': groupKey(it), 'data-app': it.app, 'data-tx': lc(it.tx) },
      h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, sentence(doc, it.parts, names, 'sentence', view, apps), subLine(doc, it, name, now, null, view, apps))),
      quietLinks(doc, site, name, it.tx));
  }
  if (it.merged) return mergedItem(doc, it, apps, media, names, now, ctx, name, site);
  // a later row about a picture shown large elsewhere: a 64px thumbnail right of the sentence
  const thumb = it.picMode === 'thumb' ? thumbOf(doc, it, apps, media, name) : null;
  const wish = /wish/i.test(String(it.events?.map((e) => e.event).join(' '))) || /made a wish/.test(partsText(it.parts, null));
  const w = wish ? splitWish(it.parts) : null;
  const got = w ? null : profileParts(it, apps, view);
  // "…to {a} and 3 more" and "also minted for 2 more wallets": the words open the list of those wallets
  const others = it.alsoTo?.length > 1 ? it.alsoTo : it.others ? it.alsoFor || [] : [];
  const list = others.length ? walletLines(doc, it, others, apps, names, now) : null;
  const opener = list ? listOpener(doc, list) : null;
  const also = it.others ? (() => { const s = h(doc, 'span', null, 'also minted for '); const words = `${it.others} more ${it.others === 1 ? 'wallet' : 'wallets'}`; s.appendChild(opener ? opener(words) : doc.createTextNode(words)); return s; })() : null;
  return h(doc, 'li', { class: `item who-${it.who || 'person'}${w ? ' wish' : ''}${thumb ? ' has-thumb' : ''}`, 'data-key': groupKey(it), 'data-tx': lc(it.tx) },
    h(doc, 'div', { class: 'row' },
      h(doc, 'div', { class: 'body' },
        // a wish keeps "on {app}" even on the app's own page: "pegzeus.eth made a wish on changeme"
        // a token another app delivered to this profile's wallet names its app even on that app's page
        sentence(doc, w ? w.parts : got || it.parts, names, 'sentence', got ? { ...view, app: null } : w && view ? { ...view, app: null } : view, apps, got ? null : it.alsoTo ? opener : null),
        subLine(doc, it, name, now, also, view, apps)),
      thumb),
    w ? clampText(doc, 'p', 'wish-card', w.text) : null,
    // a wish's receipt card repeats the wish: only a real picture of it is shown
    thumb ? null : (mintPics(doc, it, apps, media, w ? { ...ctx, picturesOnly: true } : ctx) || resultFigure(doc, it, name)),
    // the opened list of wallets is the row's body too: above the bar, as in mergedItem
    list,
    quietLinks(doc, site, name, it.tx, it.who === 'swarm' ? it.request : null));
}

/**
 * The picture a swarm job made (a painted door, a poster), under the swarm sentence: read from
 * the job's result (scripts/results.mjs). Only when the row shows no minted picture already,
 * so the same work is not shown twice; null when the result holds no image.
 */
export function resultFigure(doc, it, name) {
  if (it?.who !== 'swarm') return null;
  const r = resultPic(it.tx);
  if (!r) return null;
  const im = img(doc, r.src, `${r.name} the swarm made for ${name}`);
  // the corner button opens the original file (the job's own ipfs picture, through the same gateway as a mint's), not the cached preview
  const whole = r.img ? mintImageSrc(pictureCandidates(r.img)[0] || '') : null;
  if (whole && whole !== r.src) im.setAttribute('data-full', whole);
  return h(doc, 'div', { class: 'pics' }, sizedFigure(doc, 'pic result-pic', im, r.w, r.h));
}
/** A figure whose picture's space is reserved from its stored width and height before it loads. */
export function sizedFigure(doc, cls, im, w, hgt) {
  const ok = Number.isSafeInteger(w) && Number.isSafeInteger(hgt) && w > 0 && hgt > 0;
  if (ok) { im.setAttribute('width', String(w)); im.setAttribute('height', String(hgt)); }
  // no stored size (a live picture whose size could not be read): a square frame is held while it loads
  const fig = h(doc, 'figure', { class: ok ? cls : `${cls} unsized` }, im);
  // through the CSSOM: the page's CSP (style-src 'self') refuses a style attribute
  // shown whole; a picture taller than twice its width is cut at twice the width (from its top)
  if (ok && fig.style) fig.style.aspectRatio = hgt > 2 * w ? '1 / 2' : `${w} / ${hgt}`;
  if (ok && hgt > 2 * w) fig.classList?.add('tall');
  // the same five seconds as a minted picture: shown by then, or the empty frame goes away (and comes
  // back when the picture does arrive); a picture that fails goes away at once
  if (typeof im.addEventListener === 'function' && typeof fig.classList?.add === 'function') {
    fig.classList.add('waiting');
    im.addEventListener('load', () => { fig.classList.remove('waiting'); if (fig.slowTimer) { clearTimeout(fig.slowTimer); fig.slowTimer = null; } fig.slow = false; fig.removeAttribute('hidden'); });
    im.addEventListener('error', () => { fig.classList.remove('waiting'); fig.setAttribute('hidden', ''); fig.slow = true; });
    const IO = globalThis.IntersectionObserver;
    if (typeof IO !== 'function') hideIfSlow(fig);
    else {
      try {
        const io = new IO((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); if (/\bwaiting\b/.test(fig.className)) hideIfSlow(fig); } });
        io.observe(fig);
      } catch { hideIfSlow(fig); }
    }
  }
  return fig;
}

/** A picture as a 64px square thumbnail (a cached mint picture, or the swarm's result), or null. */
export function thumbOf(doc, it, apps, media, name) {
  let src = null; let alt = '';
  const e = (it.mints || []).find((x) => mintId(x) != null);
  if (e) { const m = media?.[`mint:${srcOf(e)}:${mintId(e)}`]; if (m && typeof m.src === 'string' && m.src) { src = m.src; alt = mintLabel(apps, e, mintId(e), media); } }
  if (!src && it.who === 'swarm') { const r = resultPic(it.tx); if (r) { src = r.src; alt = `${r.name} the swarm made for ${name}`; } }
  const s = src ? mintImageSrc(src) : null;
  if (!s) return null;
  const im = img(doc, s, alt);
  im.setAttribute('width', '64'); im.setAttribute('height', '64'); im.setAttribute('loading', 'lazy'); im.setAttribute('decoding', 'async');
  return h(doc, 'figure', { class: 'pic-thumb' }, im);
}

/** One line under "show each": person, what they did, the time on the right; the whole line links to its transaction. */
export function eachLine(doc, r, names, now, apps) {
  const what = omitParts(r.parts, { wallet: r.actor, app: r.app });
  const text = (what === r.parts ? r.parts.slice(1) : what).map((p) => (typeof p === 'string' ? p : p.wallet ? walletLabel(p.wallet, names) : String(p.name ?? ''))).join('').trim();
  const t = txUrl(r.tx);
  const kids = [
    h(doc, 'span', { class: 'each-who nm' }, avatarMark(doc, r.actor), h(doc, 'span', { class: 'each-name', 'data-wallet': lc(r.actor) }, walletLabel(r.actor, names))),
    h(doc, 'span', { class: 'each-what' }, text),
    h(doc, 'span', { class: 'each-time', 'data-time': num(r.time) }, timeText(r.time, now)),
  ];
  return h(doc, 'li', { class: 'each-li' }, t
    ? h(doc, 'a', { href: t, class: 'each-line', target: '_blank', rel: 'noopener noreferrer' }, ...kids)
    : h(doc, 'div', { class: 'each-line' }, ...kids));
}

/** Several people doing the same thing to the same object, or one person repeating it within an hour ("×3"):
 * one normal row, and "show each" opens its lines, newest first. */
function mergedItem(doc, it, apps, media, names, now, ctx, name, site) {
  const view = ctx.view || null;
  const rows = [...it.rows].sort((a, b) => (num(b.time) ?? 0) - (num(a.time) ?? 0));
  const list = h(doc, 'ol', { class: 'each-lines', hidden: '' }, ...rows.map((r) => eachLine(doc, r, names, now, apps)));
  const btn = h(doc, 'button', { type: 'button', class: 'fold more-mints each-toggle', 'aria-expanded': 'false' }, 'show each');
  btn.addEventListener?.('click', () => {
    const open = btn.getAttribute('aria-expanded') === 'true';
    if (open) list.setAttribute('hidden', ''); else list.removeAttribute('hidden');
    btn.setAttribute('aria-expanded', String(!open));
    btn.textContent = open ? 'show each' : 'hide';
  });
  const thumb = it.picMode === 'thumb' ? thumbOf(doc, it, apps, media, name) : null;
  const named = (it.parts || []).some((p) => p && p.more); // "{a}, {b} and 2 more": those words open the list, no "show each"
  const sent = sentence(doc, it.parts, names, 'sentence', view, apps, listOpener(doc, list));
  if (it.repeat) sent.appendChild(h(doc, 'span', { class: 'times' }, ` ×${it.repeat}`));
  return h(doc, 'li', { class: `item merged who-${it.who || 'person'}${thumb ? ' has-thumb' : ''}`, 'data-key': groupKey(it), 'data-tx': lc(it.tx) },
    h(doc, 'div', { class: 'row' },
      h(doc, 'div', { class: 'body' }, sent, subLine(doc, { ...it, eachBtn: named ? null : btn }, name, now, null, view, apps)),
      thumb),
    thumb ? null : mintPics(doc, { ...it, mints: (it.mints || []).slice(0, 1) }, apps, media, ctx),
    // the disclosed transactions are the row's body: above the bar, under the time line and any picture
    list,
    quietLinks(doc, site, name, null, null));
}

/** A site or other swarm work row (data/swarm-feed.json): the swarm look, one sentence, one picture. */
const plural = (n, one, many = `${one}s`) => (n === 1 ? `a ${one}` : `${n} ${many}`);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** " today" for the visitor's current UTC day, " on December 5" for an earlier one. */
export function dayWords(t, now = Date.now() / 1000) {
  if (num(t) == null) return '';
  if (Math.floor(t / 86400) === Math.floor(now / 86400)) return ' today';
  const d = new Date(t * 1000);
  return ` on ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
/** A job title as plain text: web addresses left out, its first sentence, cut at the last whole word within `max` characters. */
export function cutTitle(t, max = 32) {
  let s = String(t ?? '').replace(/(?:https?:\/\/|www\.)\S*/gi, ' ').replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:imd\.(?:site|fun)|eth\.limo)\b\S*/gi, ' ')
    .replace(/\s+/g, ' ').replace(/\s+([.,:;])/g, '$1').trim();
  if (!s || s === '0') return '';
  const stop = s.search(/\.(?:\s|$)/);
  if (stop > 0) s = s.slice(0, stop);
  s = s.replace(/[\s:;,–—-]+$/, '');
  const c = Array.from(s);
  if (c.length > max) {
    const head = c.slice(0, max).join('');
    const word = /\s/.test(c[max]) ? head : head.replace(/\s+\S*$/, '');
    // no whole first word fits (a long contract name or an address): no title rather than part of a word
    if (word === head && !/\s/.test(c[max])) return '';
    s = `${word.replace(/[\s:;,–—-]+$/, '')}…`;
  }
  return /[\p{L}\p{N}]/u.test(s) ? s : '';
}
/** An update row's title: the job title's first sentence when it is under 40 characters and needs no cut, else ''. */
export function updTitle(t) {
  const s = cutTitle(t, 39);
  return !s || s.endsWith('…') || Array.from(s).length >= 40 || !readsAlone(s) ? '' : s;
}
// A stored title can be a fragment ("Build a playful", "Change the page title to"): one that ends on a word that needs
// another after it (an article, a preposition, a conjunction, "as follows", an adjective after "a"/"the") or opens with
// markdown is dropped rather than shown half-said.
const OPEN_END = /\b(?:a|an|the|to|of|for|with|without|and|or|but|on|in|into|onto|at|by|from|as|about|than|this|that|these|those|my|our|your|its|their|is|are|was|be|say|says|follows|following|new|some|every|each|very|more|most)$/i;
const ADJ_END = /\b(?:a|an|the)\s+\S+(?:ful|ous|ive|able|ible|ic|ical|less|ish|y)$/i;
export function readsAlone(s) {
  const t = String(s || '').trim();
  return Boolean(t) && !/^[#>*\-]/.test(t) && !OPEN_END.test(t) && !ADJ_END.test(t);
}
export function swarmRowText(r, now) {
  // a live-found app's activity: "{who} · ornament hung · {app}" (×3), or "{app} · 4 transactions today"
  if (r.k === 'act') return { lead: r.who, text: ` · ${r.what} · `, tail: r.n > 1 ? ` ×${r.n}` : '' };
  if (r.k === 'txs') return { lead: null, text: txsWords(r.n, r.t, num(now) ?? undefined) };
  const day = r.n > 1 ? dayWords(r.t, now) : '';
  if (r.k === 'new') return { lead: r.maker || null, text: r.maker ? ' published a new site: ' : 'a new site was published: ' };
  // n: 0 = the day of the update is known, the number of updates that day is not
  if (r.k === 'upd') {
    // what changed: the titles of that day's jobs (as the site page lists them), each its first sentence, cut at a whole word within 32 characters
    // one title per job (two jobs with the same title are two updates); the remainder counts that day's jobs
    // the job title only when it is under 40 characters and whole (its first sentence, nothing cut), and only for one job
    const ts = (Array.isArray(r.jt) ? r.jt : []).map((t) => updTitle(t)).filter(Boolean);
    const what = ts.length === 1 && !(Number(r.n) > 1) ? `: ${ts[0]}` : '';
    return { lead: null, text: ` was updated${r.n > 1 ? ` ${r.n} times` : ''}${what}` };
  }
  if (r.k === 'pic') return { lead: null, text: `the swarm made ${plural(r.n, 'picture')} for `, who: r.orderer, tail: day };
  return { lead: null, text: `the swarm wrote ${plural(r.n, 'report')} for `, who: r.orderer, tail: r.n > 1 ? day : `: ${String(r.title || '').slice(0, 80)}` };
}
/** A site's own favicon (20px) or a letter tile, a 6px gap, then its name in mono bold, linked to its page. */
export function siteName(doc, r) {
  const label = String(r.name || r.host || 'site');
  // a site found live: imd's own screenshot (api.imd.fun/artifacts/{previewHash}); else its favicon, else a letter tile
  const shot = r.live && !r.app && /^https:\/\/api\.imd\.fun\/artifacts\/[0-9a-f]{64}$/.test(String(r.thumb || '')) ? r.thumb : null;
  const mark = shot ? h(doc, 'img', { class: 'site-ico site-shot-ico', src: shot, alt: '', width: '20', height: '20', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' })
    : r.icon
    ? h(doc, 'img', { class: 'site-ico', src: r.icon, alt: '', width: '20', height: '20', loading: 'lazy', decoding: 'async' })
    : h(doc, 'span', { class: 'site-ico letter', 'aria-hidden': 'true', 'data-l': (Array.from(label.trim())[0] || '?').toUpperCase() });
  return h(doc, 'span', { class: 'nm site-nm' }, mark, r.host ? h(doc, 'a', { href: `#/site/${r.host}`, class: 'site-name' }, label) : h(doc, 'span', { class: 'site-name' }, label));
}
const SHOT_W = '320'; const SHOT_H = '200';
/**
 * A site row is housekeeping: an update is a sentence and its time with a 64 px screenshot on the right; only a first
 * publication keeps the large screenshot (one line with the name when there is none). Swarm work rows
 * ("the swarm made a picture for {app}") keep the imd mark; a site row never carries it.
 */
export function swarmRowItem(doc, r, names, now, apps = null) {
  const t = swarmRowText(r, num(now) ?? undefined);
  if (r.k === 'act' || r.k === 'txs') return liveActItem(doc, r, t, names, now, apps);
  const when = num(r.t) != null ? h(doc, 'span', { class: 'when', 'data-time': num(r.t) }, timeText(r.t, now)) : doc.createTextNode('');
  if (r.host || r.app) {
    // a site that belongs to an app reads as the app's: its name, its mark, its page
    const app = r.app && apps?.[lc(r.app)] ? lc(r.app) : null;
    const who = () => (app ? appNameMark(doc, apps, app, launchTitle(apps, app, num(apps[app].launchNumber)), 'app-link') : siteName(doc, r));
    const to = app ? `#/app/${app}` : `#/site/${r.host}`;
    const big = r.k === 'new' && r.thumb;
    const p = h(doc, 'p', { class: 'sentence' });
    if (r.k === 'new') {
      if (t.lead) p.appendChild(walletName(doc, t.lead, names));
      p.appendChild(doc.createTextNode(t.text));
      p.appendChild(who());
    } else { p.appendChild(who()); p.appendChild(doc.createTextNode(t.text)); }
    if (!big) {
      // the same skeleton as every row: the sentence, the time on its own line under it, then the bar from the
      // card's left content edge; the screenshot is a 64 px square right of the sentence block (as a door row's picture)
      // through the shared picture helper: lazy, empty alt, and the same 150 ms fade as a door row's thumbnail
      const ti = r.thumb ? img(doc, r.thumb, '') : null;
      if (ti) { ti.setAttribute('width', '64'); ti.setAttribute('height', '64'); }
      const th = ti ? h(doc, 'a', { href: to, class: 'pic-thumb site-thumb', tabindex: '-1', 'aria-hidden': 'true' }, ti) : null;
      return h(doc, 'li', { class: `item site-row site-line${r.k === 'upd' ? ' upd' : ''}${th ? ' has-thumb' : ''}`, 'data-key': `swarmrow:${r.id}` },
        h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, p, num(r.t) != null ? h(doc, 'p', { class: 'sub' }, when) : null), th),
        rowBarOf(doc, { site: safeUrl(r.url), siteWord: 'site', extra: [r.job ? link(doc, `https://explorer.imd.fun/jobs/${r.job}`, 'job ↗', 'q', true) : null] }));
    }
    const im = img(doc, r.thumb, `screenshot of ${r.name}`); im.setAttribute('width', SHOT_W); im.setAttribute('height', SHOT_H);
    if (/^[0-9a-f]{64}$/.test(r.shot || '')) im.setAttribute('data-full', `https://api.imd.fun/artifacts/${r.shot}`);
    return h(doc, 'li', { class: 'item site-row', 'data-key': `swarmrow:${r.id}` },
      h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, p, h(doc, 'p', { class: 'sub' }, when))),
      h(doc, 'figure', { class: 'pic shot-pic' }, im),
      rowBarOf(doc, { site: safeUrl(r.url), siteWord: 'site', extra: [r.job ? link(doc, `https://explorer.imd.fun/jobs/${r.job}`, 'job ↗', 'q', true) : null] }));
  }
  const p = h(doc, 'p', { class: 'sentence' });
  const mk = swarmMark(doc, 'mark');
  p.appendChild(mk ? h(doc, 'span', { class: 'nm swarm-nm' }, mk, h(doc, 'span', null, 'the swarm')) : doc.createTextNode('the swarm'));
  p.appendChild(doc.createTextNode(t.text.slice('the swarm'.length)));
  // the target is an app when the address is an app's contract: its name and mark, never 0xa6c8…8376
  const o = lc(t.who);
  if (o && apps && apps[o]) p.appendChild(appNameMark(doc, apps, o, appName(apps, o)));
  else if (o) p.appendChild(walletName(doc, o, names));
  if (t.tail) p.appendChild(doc.createTextNode(t.tail));
  let pic = null; let th = null;
  if (r.thumb && r.picMode === 'thumb') {
    // the picture is shown large on another row on the page (its maker's): a 64px thumbnail right of the sentence
    const im = img(doc, r.thumb, 'picture the swarm made');
    im.setAttribute('width', '64'); im.setAttribute('height', '64'); im.setAttribute('loading', 'lazy'); im.setAttribute('decoding', 'async');
    th = h(doc, 'figure', { class: 'pic-thumb' }, im);
  } else if (r.thumb) {
    const im = img(doc, r.thumb, 'picture the swarm made');
    // the corner button opens the job's original file through the same gateway as resultFigure(), not the cached preview
    const whole = r.img ? mintImageSrc(pictureCandidates(r.img)[0] || '') : null;
    if (whole && whole !== r.thumb) im.setAttribute('data-full', whole);
    pic = sizedFigure(doc, 'pic shot-pic work-pic', im, r.w, r.h);
  }
  return h(doc, 'li', { class: `item work-row who-swarm${th ? ' has-thumb' : ''}`, 'data-key': `swarmrow:${r.id}` },
    h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, p, h(doc, 'p', { class: 'sub' }, when)), th),
    pic,
    rowBarOf(doc, { site: o && apps?.[o] ? safeUrl(apps[o].siteUrl) : null, siteWord: 'app', extra: [r.job ? link(doc, `https://explorer.imd.fun/jobs/${r.job}`, 'job ↗', 'q', true) : null] }));
}

/**
 * A live-found app's activity row: plain text from the event's own name, the sender's name (ens) or short address,
 * the app's name and mark; "tx ↗" (the newest transaction of the fold) and "app ↗" (its page here). The quiet
 * per-day row of an app with no event format has no bar.
 */
export function liveActItem(doc, r, t, names, now, apps) {
  const app = lc(r.la);
  const name = apps?.[app] ? launchTitle(apps, app, num(apps[app].launchNumber)) : shortAddr(app);
  const mark = apps?.[app] ? appNameMark(doc, apps, app, name, 'app-link') : h(doc, 'a', { href: `#/app/${app}`, class: 'app-link' }, name);
  const when = num(r.t) != null ? h(doc, 'p', { class: 'sub' }, h(doc, 'span', { class: 'when', 'data-time': num(r.t) }, timeText(r.t, now))) : null;
  if (r.k === 'txs') {
    return h(doc, 'li', { class: 'item upkeep-line live-act quiet-act', 'data-key': `swarmrow:${r.id}`, 'data-app': app },
      h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, h(doc, 'p', { class: 'sentence' }, mark, t.text), when)));
  }
  const p = h(doc, 'p', { class: 'sentence' }, walletName(doc, t.lead, names), t.text, mark, t.tail || null);
  const to = link(doc, `#/app/${app}`, 'app ↗', 'out-btn');
  to.setAttribute('aria-label', `${name} on appcaster`);
  return h(doc, 'li', { class: 'item live-act', 'data-key': `swarmrow:${r.id}`, 'data-app': app },
    h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, p, when)),
    rowBarOf(doc, { tx: r.tx, extra: [to] }));
}

export const PICS_SHOWN = 4;

/**
 * The minted pictures of a group, one per token: the first PICS_SHOWN, then a text disclosure
 * "show {n} more mints" that builds the rest (lazily loaded) inside the same item.
 * Returns one node (the pics div, or a wrapper holding it and the disclosure), or null.
 */
function mintPics(doc, it, apps, media, ctx) {
  const uniq = []; const seen = new Set();
  for (const e of it.mints || []) {
    const k = `${lc(e.app)}:${mintId(e)}`;
    if (mintId(e) == null || seen.has(k)) continue;
    seen.add(k); uniq.push(e);
  }
  if (!uniq.length) return null;
  const figs = uniq.slice(0, PICS_SHOWN).map((e, i) => mintPicture(doc, e, apps, media, { ...ctx, eager: ctx.eager && i === 0 })).filter(Boolean);
  if (!figs.length) return null;
  const pics = h(doc, 'div', { class: 'pics' }, ...figs);
  const rest = uniq.slice(PICS_SHOWN);
  if (!rest.length) return pics;
  const wrap = h(doc, 'div', { class: 'mint-group' }, pics);
  const extra = h(doc, 'div', { class: 'pics more-pics', hidden: '' });
  const more = `show ${rest.length} more ${rest.length === 1 ? 'mint' : 'mints'}`;
  const btn = h(doc, 'button', { type: 'button', class: 'fold more-mints', 'aria-expanded': 'false' }, more);
  let built = false;
  btn.addEventListener?.('click', () => {
    const open = btn.getAttribute('aria-expanded') === 'true';
    if (!open && !built) {
      built = true;
      for (const e of rest) extra.appendChild(mintPicture(doc, e, apps, media, { ...ctx, eager: false }));
    }
    if (open) extra.setAttribute('hidden', ''); else extra.removeAttribute('hidden');
    btn.setAttribute('aria-expanded', String(!open));
    btn.textContent = open ? more : `hide ${rest.length} more ${rest.length === 1 ? 'mint' : 'mints'}`;
  });
  wrap.appendChild(extra);
  wrap.appendChild(h(doc, 'p', { class: 'quiet more-mints-row' }, btn));
  return wrap;
}

/**
 * Feed items into `ol`. Runs of grey lines from one app show the first line and a
 * "{n} more from {app}" button that opens the rest.
 */
export function fillList(doc, ol, list, apps, media, names, now, opts = {}) {
  setFeedMedia(media);
  let mints = 0;
  const eagerMints = opts.eagerMints ?? 2;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it.kind === 'tx' && !it.said) {
      let j = i + 1;
      while (j < list.length && list[j].kind === 'tx' && !list[j].said && list[j].app === it.app) j++;
      ol.appendChild(groupItem(doc, it, apps, media, names, now, { view: opts.view }));
      const rest = list.slice(i + 1, j);
      if (rest.length) {
        const hidden = rest.map((r) => { const li = groupItem(doc, r, apps, media, names, now, { view: opts.view }); li.setAttribute('hidden', ''); return li; });
        const label = `${rest.length} more from ${appName(apps, it.app)}`;
        const btn = h(doc, 'button', { type: 'button', class: 'fold', 'aria-expanded': 'false' }, label);
        const holder = h(doc, 'li', { class: 'item fold-row', 'data-key': `fold:${groupKey(rest[0])}` }, btn);
        holder.foldRows = hidden; // the run travels with its button (adoptRows)
        for (const li of hidden) li.foldedIn = holder;
        // The button stays mounted (focus stays on it) and toggles the run open and shut.
        btn.addEventListener?.('click', () => {
          const open = btn.getAttribute('aria-expanded') === 'true';
          for (const li of hidden) { if (open) li.setAttribute('hidden', ''); else li.removeAttribute('hidden'); }
          btn.setAttribute('aria-expanded', String(!open));
          btn.textContent = open ? label : `hide ${rest.length} from ${appName(apps, it.app)}`;
        });
        ol.appendChild(holder);
        for (const li of hidden) ol.appendChild(li);
      }
      i = j - 1;
      continue;
    }
    const nft = it.kind === 'tx' && (it.mints || []).length > 0;
    ol.appendChild(groupItem(doc, it, apps, media, names, now, { loader: opts.mintLoader, onMedia: opts.onMedia, eager: nft && mints < eagerMints, view: opts.view }));
    if (nft) mints++;
  }
  // What each row showed when it was built, for adoptRows (a later redraw keeps rows that match)
  const rows = Array.from(ol.childNodes || []).filter((li) => li && li.tagName !== undefined);
  for (const li of rows) li.rowSig = `${li.className || ''}|${rowSig(li)}`;
  for (const li of rows) if (!li.foldedIn) li.unitSig = [li, ...(li.foldRows || [])].map((x) => x.rowSig).join('\n');
  return ol;
}

/**
 * A row's content as text: tags, attributes and text, but not what changes in place after it
 * is built: the inside of a picture (the lazy loader fills it), a wallet's label (ENS names
 * replace the short address in place) and "x ago" (it ages in place).
 */
export function rowSig(node) {
  const out = [];
  rowParts(node, out);
  return out.join('');
}
/** One element's tag, class and other attributes as text (rowSig and views.mjs viewSig). */
export function sigTag(k) {
  let s = `<${k.tagName}.${k.className || ''}`;
  if (k.attributes) { for (const a of k.attributes) if (a.name !== 'class') s += ` ${a.name}=${a.value}`; }
  else for (const [n, v] of Object.entries(k.attrs || {})) if (n !== 'class') s += ` ${n}=${v}`;
  return `${s}>`;
}
// one traversal into one array, joined once by rowSig (a join per level made the signature quadratic)
function rowParts(node, out) {
  for (const k of node?.childNodes || []) {
    if (k == null) continue;
    if (k.tagName === undefined) { out.push(`"${k.data ?? k.textContent ?? ''}`); continue; }
    if (/^figure$/i.test(k.tagName)) { out.push('<figure>'); continue; }
    out.push(sigTag(k));
    if (k.getAttribute?.('data-time') == null && k.getAttribute?.('data-wallet') == null) rowParts(k, out);
    out.push('>');
  }
}

function rowUnits(scope) {
  const map = new Map(); const dup = new Set();
  for (const ol of Array.from(scope?.querySelectorAll?.('ol.items') || [])) {
    for (const li of Array.from(ol.childNodes || [])) {
      if (!li || li.unitSig === undefined) continue; // folded rows travel with their button
      const k = li.getAttribute?.('data-key');
      if (!k) continue;
      if (map.has(k)) dup.add(k);
      map.set(k, li);
    }
  }
  for (const k of dup) map.delete(k);
  return map;
}

/**
 * Before a redrawn feed replaces the drawn one: every new row (or run of folded rows) whose key
 * and built content match a drawn one is swapped for the drawn element, which keeps its loaded
 * pictures, open disclosures and focusable controls. Only rows that changed are new.
 * Returns how many rows were kept.
 */
export function adoptRows(oldScope, newScope) {
  if (!oldScope || !newScope || oldScope === newScope) return 0;
  const olds = rowUnits(oldScope);
  if (!olds.size) return 0;
  let kept = 0;
  for (const [k, li] of rowUnits(newScope)) {
    const o = olds.get(k);
    if (!o || o.unitSig !== li.unitSig) continue;
    const fresh = [li, ...(li.foldRows || [])]; const drawn = [o, ...(o.foldRows || [])];
    const parent = li.parentNode;
    if (fresh.length !== drawn.length || !parent || typeof parent.replaceChild !== 'function') continue;
    fresh.forEach((x, i) => parent.replaceChild(drawn[i], x));
    kept++;
  }
  return kept;
}

/** The merged grouping of a feed as one string (which items show, merged or apart). */
export function groupsSig(groups) { return (groups || []).map(groupKey).join('\n'); }

/** A "show 50 more" button that calls more() and removes itself. */
export function moreButton(doc, left, step, more) {
  if (left <= 0) return null;
  const b = h(doc, 'button', { type: 'button', class: 'show-more' }, `show ${Math.min(step, left)} more`);
  b.addEventListener?.('click', () => more());
  return h(doc, 'div', { class: 'more-row' }, b);
}

/**
 * The grouping worked out at build time (scripts/split.mjs writes `plan` into data/home.json and each
 * data/app/{lead}.json): plan.tx lists the events (indices into the file's events) that share one
 * transaction, plan.rows the rows of point 2 (several people, or one person "×N"): each row the index of
 * one event of each member transaction, newest first. The snapshot's rows are drawn from it as built;
 * only events read after the build are matched against the same rule (reconcile below).
 */
const evKey = (e) => `${lc(e?.tx)}|${num(e?.logIndex) ?? 0}`;
const PLANNED = new Set(); // event keys a built plan covers
const PLAN_ROW = new Map(); // event key -> row id
const PLAN_TX = new Map(); // event key -> transaction group id (plan.tx)
let planN = 0;
export function registerPlan(events, plan) {
  if (!Array.isArray(events) || !plan || !Array.isArray(plan.rows) || !Array.isArray(plan.tx)) return false;
  for (const e of events) PLANNED.add(evKey(e));
  for (const t of plan.tx) {
    if (!Array.isArray(t) || t.length < 2) continue;
    // a transaction another file's plan already named keeps its id (home.json and an app file overlap)
    const had = t.map((i) => events[i] && PLAN_TX.get(evKey(events[i]))).find((x) => x != null);
    const id = had ?? ++planN;
    for (const i of t) if (events[i]) PLAN_TX.set(evKey(events[i]), id);
  }
  for (const u of plan.rows) {
    if (!Array.isArray(u) || u.length < 2) continue;
    const id = ++planN;
    for (const i of u) if (events[i]) PLAN_ROW.set(evKey(events[i]), id);
  }
  return true;
}
export function resetPlans() { PLANNED.clear(); PLAN_ROW.clear(); PLAN_TX.clear(); planN = 0; }
/** Build-time: the plan of a file's events, from the same functions the page draws with. */
export function makePlan(events, groups) {
  const at = new Map((events || []).map((e, i) => [evKey(e), i]));
  const idx = (g) => at.get(evKey((g.sources || [g])[0]));
  const tx = []; const rows = [];
  for (const g of groups || []) {
    for (const r of g.merged ? g.rows : [g]) {
      const s = (r.sources || []).map((x) => at.get(evKey(x))).filter((i) => i != null);
      if (s.length > 1) tx.push(s);
    }
    if (g.merged) { const u = g.rows.map(idx).filter((i) => i != null); if (u.length > 1) rows.push(u); }
  }
  return { v: 1, tx, rows };
}
/**
 * Transaction groups (groupFeed's output, newest first) into the rows of point 2: the built plan for the
 * snapshot's events, the rule of mergePeople for every group the plan does not cover (a newer event joins
 * an existing row only when the app, the action and the object match within 24 hours, or one person's
 * identical sentence within an hour). Without a plan it is mergePeople.
 */
export function groupPlanned(groups, apps) {
  const list = groups || [];
  const covered = (g) => g && g.kind === 'tx' && (g.sources || []).length > 0 && g.sources.every((s) => PLANNED.has(evKey(s)));
  if (!PLANNED.size || !list.some(covered)) return mergePeople(list, apps);
  const units = new Map(); // group -> unit {members: [groups]}
  const byId = new Map();
  for (const g of list) {
    if (!covered(g)) continue;
    const id = PLAN_ROW.get(evKey(g.sources[0]));
    if (id == null) continue;
    if (!byId.has(id)) byId.set(id, { members: [] });
    const u = byId.get(id); u.members.push(g); units.set(g, u);
  }
  // groups the plan does not cover, oldest first, each joining the row it matches
  const rows = []; // [{key, unit}]
  for (const u of byId.values()) rows.push({ key: actionKey(u.members[0], apps), unit: u });
  const loose = [];
  for (const g of list) if (!covered(g) && actionKey(g, apps)) loose.push(g);
  for (const g of [...list].reverse()) if (covered(g) && actionKey(g, apps) && !units.has(g)) rows.push({ key: actionKey(g, apps), unit: null, g });
  for (const g of loose.reverse()) {
    const k = actionKey(g, apps); const t = num(g.time) ?? 0;
    let hit = null;
    for (const r of rows) {
      if (r.key !== k) continue;
      const ms = r.unit ? r.unit.members : [r.g];
      // the row's whole span, oldest to newest member with the new event, stays within the window:
      // 24 hours for several people, one hour for one person's identical sentence
      const ts = [...ms.map((m) => num(m.time) ?? 0), t];
      const span = Math.max(...ts) - Math.min(...ts);
      if (span > DAY) continue;
      const actors = new Set([...ms.map((m) => m.actor), g.actor]);
      if (actors.size < 2 && !(ms.every((m) => actorText(m) === actorText(g)) && span <= HOUR)) continue;
      hit = r; break;
    }
    if (hit) {
      if (!hit.unit) { hit.unit = { members: [hit.g] }; units.set(hit.g, hit.unit); }
      hit.unit.members.push(g); units.set(g, hit.unit);
    } else rows.push({ key: k, unit: null, g });
  }
  const out = []; const done = new Set();
  for (const g of list) {
    const u = units.get(g);
    if (!u || u.members.length < 2) { out.push(g); continue; }
    if (done.has(u)) continue;
    done.add(u);
    out.push(peopleRow([...u.members].sort((a, b) => (num(b.time) ?? 0) - (num(a.time) ?? 0) || list.indexOf(a) - list.indexOf(b))));
  }
  return out;
}
