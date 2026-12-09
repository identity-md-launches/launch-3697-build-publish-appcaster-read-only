// One thing that happened = one feed item.
// Events of one transaction are grouped; the item shows one written sentence (the person in
// bold), the minted pictures under it, and two quiet links. Events with no written sentence
// are one small grey line, and runs of them from one app fold into "{n} more from {app}".
// Chain text goes in as text nodes only.

import {
  h, link, img, appName, walletLabel, shortAddr, safeUrl, txUrl, isAddress, isMint, mintId,
  num, timeText, previewOf, nameTile, mintPicture, canonImg, ZERO, appIcon, swarmMark, swarmRequest, jobUrl, avatarMark, resultPic,
} from './home.mjs';
import { clampText } from './mint-picture.mjs';
import { avatar, launchTitle } from './names.mjs';
import { CONTRACTS } from './contracts.mjs';
import { CODE, SENDERS, realActor, srcOf } from './actors.mjs';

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
/** The issue number printed on the issue's token ("The IMD Daily | Issue #49 | …" for issue id 48),
 * or null when no cached token of that id names one: the event's issue id is used then. */
export function printedIssue(issueId, media = FEED_MEDIA) {
  const id = String(issueId);
  if (!media || !/^\d+$/.test(id)) return null;
  for (const [k, m] of Object.entries(media)) {
    if (!k.startsWith('mint:') || !k.endsWith(`:${id}`) || !m || typeof m.text !== 'string') continue;
    const n = /\bIssue\s*(?:#|no\.?)\s*(\d+)/i.exec(m.text.split('\n')[0]);
    if (n) return n[1];
  }
  return null;
}
export function templateParts(tpl, ev, apps) {
  if (typeof tpl !== 'string' || !tpl) return null;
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
    else if (k === 'issueId' && ev.args && ev.args.issueId != null && printedIssue(ev.args.issueId) != null) v = printedIssue(ev.args.issueId);
    else if (ev.args && Object.prototype.hasOwnProperty.call(ev.args, k)) {
      v = argPart(ev.args[k], apps);
      // the sentence's actor (its leading field) is a helper contract (multicall3, a router): the
      // wallet that sent the transaction acted (site/senders.json, read live for new events)
      const raw = lc(ev.args[k]);
      if (m.index === 0 && isAddress(raw) && !(apps && apps[raw]) && (CODE.has(raw) || CONTRACTS.has(raw))) {
        const s = SENDERS.get(lc(ev.tx));
        if (s) v = { wallet: s };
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
    const key = TX_RE.test(tx) ? tx : `solo:${out.length}`;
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
      if (vals.length > 1) parts = [...parts.slice(0, at + 1), ` and ${vals.length - 1} more`, ...parts.slice(at + 1)];
    }
    for (const p of parts) if (p && typeof p === 'object' && p.wallet) named.add(p.wallet);
  }
  if (!parts && mints.length) {
    const ids = [...new Set(mints.map((e) => mintId(e)).filter((x) => x != null))];
    const appPart = { app: lc(mints[0].app), name: appName(apps, lc(mints[0].app)) };
    const nums = ids.length ? ` ${ids.slice(0, 5).map((x) => `#${x}`).join(', ')}${ids.length > 5 ? ` and ${ids.length - 5} more` : ''}` : '';
    actor = recipients[0] ?? null;
    parts = actor ? [{ wallet: actor }, ' minted ', appPart, nums] : [appPart, ` minted${nums || ' a token'}`];
  }
  g.others = recipients.filter((a) => a !== actor && !named.has(a)).length;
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
  const text = g.parts.map((p) => (typeof p === 'string' ? p : p.wallet === g.actor ? '\u0000' : p.wallet ? `w:${p.wallet}` : `a:${p.app}`)).join('');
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
  const shown = actors.slice(0, max);
  const more = actors.length - shown.length;
  const out = [];
  shown.forEach((a, i) => {
    if (i > 0) out.push(i === shown.length - 1 && !more ? ' and ' : ', ');
    out.push({ wallet: a });
  });
  if (more > 0) out.push(` and ${more} more`);
  return out;
}
export function mergePeople(groups, apps, media) {
  const out = [];
  for (const g of groups || []) {
    const prev = out[out.length - 1];
    // a folded picture item (foldPictures runs first) keeps its own lines
    if (g?.folded || prev?.folded) { out.push(g); continue; }
    const key = sentenceKey(g, apps);
    const prevKey = prev ? (prev.merged ? prev.key : sentenceKey(prev, apps)) : null;
    const picA = prev ? pictureKey(prev.merged ? prev.rows[0] : prev, media) : null;
    const picB = key ? pictureKey(g, media) : null;
    if (key && prevKey === key && picA != null && picA === picB) {
      const m = prev.merged ? prev : {
        ...prev, merged: true, key, rows: [prev], actors: [prev.actor],
        events: [...prev.events], sources: [...prev.sources], base: prev.parts,
      };
      m.rows.push(g);
      if (!m.actors.includes(g.actor)) m.actors.push(g.actor);
      m.events.push(...g.events); m.sources.push(...g.sources);
      out[out.length - 1] = m;
      continue;
    }
    out.push(g);
  }
  for (const m of out) {
    if (!m?.merged) continue;
    if (m.actors.length < 2) { // one person doing it again: keep the rows apart
      const i = out.indexOf(m);
      out.splice(i, 1, ...m.rows);
      continue;
    }
    const at = m.base.findIndex((p) => p && typeof p === 'object' && p.wallet === m.actor);
    m.parts = [...m.base.slice(0, at), ...namesParts(m.actors), ...m.base.slice(at + 1)];
  }
  return out;
}

/**
 * One picture, one item: transaction items of the same app that show the same picture (the same
 * cached picture of their mints, or the same swarm result picture) fold into one {folded:true}
 * item at the place of the newest. It shows the picture once, full width, and under it each
 * original sentence as a small line with its time and transaction link; a swarm line goes first.
 * Profile pages do not call this.
 */
export function foldPictures(groups, media) {
  const out = []; const byKey = new Map();
  for (const g of groups || []) {
    const k = foldKey(g, media);
    if (!k) { out.push(g); continue; }
    const f = byKey.get(k);
    if (!f) { byKey.set(k, g); out.push(g); continue; }
    const i = out.indexOf(f);
    const lines = f.folded ? f.lines : [f];
    const m = f.folded ? f : { ...f, folded: true, lines, events: [...(f.events || [])], sources: [...(f.sources || [])] };
    m.lines.push(g); m.events.push(...(g.events || [])); m.sources.push(...(g.sources || []));
    out[i] = m; byKey.set(k, m);
  }
  for (const m of out) if (m?.folded) m.lines.sort((x, y) => (x.who === 'swarm' ? 0 : 1) - (y.who === 'swarm' ? 0 : 1) || (num(y.time) ?? 0) - (num(x.time) ?? 0));
  return out;
}
function foldKey(g, media) {
  if (!g || g.kind !== 'tx' || !g.said || g.merged) return null;
  const pic = pictureKey(g, media);
  const r = g.who === 'swarm' && !(g.mints || []).length ? canonImg(resultPic(g.tx)?.src) : null;
  const k = pic || r;
  return k ? `${g.app}|${k}` : null;
}

export function groupKey(g) {
  if (!g) return null;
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

function sentence(doc, parts, names, cls = 'sentence', view = null, apps = null) {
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
  const bits = [
    showApp ? appNameMark(doc, apps, it.app, name) : null,
    h(doc, 'span', { 'data-time': num(it.time), title: it.block != null ? `block ${it.block}` : 'block unknown' }, timeText(it.time, now)),
    swarm ? null : extra || null,
  ].filter(Boolean);
  const p = h(doc, 'p', { class: 'sub' });
  bits.forEach((b, i) => { if (i) p.appendChild(doc.createTextNode(' · ')); p.appendChild(typeof b === 'string' ? doc.createTextNode(b) : b); });
  return p;
}

/** A label with a full form (1280) and a short form (390), so the footer row never wraps. */
function twoWay(doc, long, short) {
  return [h(doc, 'span', { class: 'lab-long' }, long), h(doc, 'span', { class: 'lab-short', 'aria-hidden': 'true' }, short)];
}
/** The item's footer row: open {app} · transaction · request transaction (swarm) · extra controls. */
function quietLinks(doc, site, name, tx, request = null, ...extra) {
  const t = txUrl(tx);
  const r = request ? jobUrl(request) : null;
  if (!site && !t && !r && !extra.some(Boolean)) return null;
  return h(doc, 'p', { class: 'quiet' },
    site ? (() => { const a = link(doc, site, '', 'q', true); a.replaceChildren?.(...twoWay(doc, `open ${name}`, 'open site')); a.setAttribute('aria-label', `open ${name}`); return a; })() : null,
    t ? link(doc, t, 'transaction', 'q', true) : null,
    r ? (() => {
      // "request" where three full labels do not fit (320 wide); the name stays "request transaction"
      const a = link(doc, r, '', 'q', true);
      a.replaceChildren?.(h(doc, 'span', { class: 'lab-req-long' }, 'request transaction'), h(doc, 'span', { class: 'lab-req-short', 'aria-hidden': 'true' }, 'request'));
      a.setAttribute('aria-label', 'request transaction');
      return a;
    })() : null, ...extra);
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
export function groupItem(doc, it, apps, media, names, now, ctx = {}) {
  const view = ctx.view || null;
  const name = appName(apps, it.app);
  const site = safeUrl(apps?.[it.app]?.siteUrl);
  if (it.kind === 'swarmrow') return swarmRowItem(doc, it, names, now);
  if (it.kind === 'launch') {
    const title = launchTitle(apps, it.app, it.launchNumber);
    const src = previewOf(it.app, apps?.[it.app], media);
    // events the deployment transaction logged, kept inside this one item
    const act = it.activity || null;
    return h(doc, 'li', { class: 'item launch', 'data-key': groupKey(it) },
      h(doc, 'div', { class: 'row' },
        h(doc, 'div', { class: 'body' },
          h(doc, 'p', { class: 'sentence' }, 'new app: ', appNameMark(doc, apps, it.app, title, 'who')),
          subLine(doc, { ...it, parts: [{ app: it.app }], who: 'launch' }, name, now, Array.isArray(it.contracts) && it.contracts.length > 1 ? `${it.contracts.length} contracts` : null, view, apps),
          act ? sentence(doc, act.parts, names, 'rawline launch-activity', view, apps) : null)),
      src ? h(doc, 'figure', { class: 'pic shot-pic' }, img(doc, src, `screenshot of ${title}`)) : null,
      act ? mintPics(doc, act, apps, media, ctx) : null,
      quietLinks(doc, site, title, it.tx));
  }
  if (!it.said) {
    return h(doc, 'li', { class: 'item raw', 'data-key': groupKey(it), 'data-app': it.app },
      h(doc, 'p', { class: 'rawline' }, ...Array.from(sentence(doc, it.parts, names, 'sentence', view, apps).childNodes), ' · ',
        h(doc, 'span', { 'data-time': num(it.time) }, timeText(it.time, now))));
  }
  if (it.merged) return mergedItem(doc, it, apps, media, names, now, ctx, name, site);
  if (it.folded) return foldedItem(doc, it, apps, media, names, now, ctx, name, site);
  const wish = /wish/i.test(String(it.events?.map((e) => e.event).join(' '))) || /made a wish/.test(partsText(it.parts, null));
  const w = wish ? splitWish(it.parts) : null;
  return h(doc, 'li', { class: `item who-${it.who || 'person'}${w ? ' wish' : ''}`, 'data-key': groupKey(it), 'data-tx': lc(it.tx) },
    h(doc, 'div', { class: 'row' },
      h(doc, 'div', { class: 'body' },
        // a wish keeps "on {app}" even on the app's own page: "pegzeus.eth made a wish on changeme"
        sentence(doc, w ? w.parts : it.parts, names, 'sentence', w && view ? { ...view, app: null } : view, apps),
        subLine(doc, it, name, now, it.others ? `also minted for ${it.others} more ${it.others === 1 ? 'wallet' : 'wallets'}` : null, view, apps))),
    w ? clampText(doc, 'p', 'wish-card', w.text) : null,
    // a wish's receipt card repeats the wish: only a real picture of it is shown
    mintPics(doc, it, apps, media, w ? { ...ctx, picturesOnly: true } : ctx) || resultFigure(doc, it, name),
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
  return h(doc, 'div', { class: 'pics' },
    h(doc, 'figure', { class: 'pic result-pic' }, img(doc, r.src, `${r.name} the swarm made for ${name}`)));
}

/** A merged item: avatars side by side, the names in one sentence, the picture once, the newest time,
 * and a disclosure that opens the separate rows, each with its transaction link. */
function mergedItem(doc, it, apps, media, names, now, ctx, name, site) {
  const n = it.rows.length;
  const rows = h(doc, 'ol', { class: 'merged-rows', hidden: '' },
    ...it.rows.map((r) => h(doc, 'li', { class: 'merged-row' },
      h(doc, 'p', { class: 'sub' }, walletName(doc, r.actor, names), ' · ',
        h(doc, 'span', { 'data-time': num(r.time) }, timeText(r.time, now)),
        txUrl(r.tx) ? ' · ' : null, txUrl(r.tx) ? link(doc, txUrl(r.tx), 'transaction', 'q', true) : null))));
  const label = `show the ${n} separate transactions`;
  const btn = h(doc, 'button', { type: 'button', class: 'fold more-mints merged-toggle', 'aria-expanded': 'false', 'aria-label': label }, ...twoWay(doc, label, `${n} separate`));
  btn.addEventListener?.('click', () => {
    const open = btn.getAttribute('aria-expanded') === 'true';
    if (open) rows.setAttribute('hidden', ''); else rows.removeAttribute('hidden');
    btn.setAttribute('aria-expanded', String(!open));
    const now = open ? label : `hide the ${n} separate transactions`;
    btn.replaceChildren?.(...twoWay(doc, now, open ? `${n} separate` : 'hide'));
    btn.setAttribute('aria-label', now);
  });
  return h(doc, 'li', { class: `item merged who-${it.who || 'person'}`, 'data-key': groupKey(it), 'data-tx': lc(it.tx) },
    h(doc, 'div', { class: 'row' },
      h(doc, 'div', { class: 'body' },
        sentence(doc, it.parts, names, 'sentence', ctx.view || null, apps),
        subLine(doc, it, name, now, `${it.actors.length} wallets`, ctx.view || null, apps))),
    mintPics(doc, it, apps, media, ctx) || resultFigure(doc, it, name),
    quietLinks(doc, site, name, it.tx, it.who === 'swarm' ? it.request : null, btn),
    rows);
}

/** A folded item: the picture once, full width, then each original sentence as a small line
 * with its time and transaction link (the swarm's line first). */
function foldedItem(doc, it, apps, media, names, now, ctx, name, site) {
  const pic = mintPics(doc, { ...it, mints: (it.mints || []).slice(0, 1) }, apps, media, ctx)
    || resultFigure(doc, it.lines.find((l) => l.who === 'swarm') || it, name);
  const view = ctx.view || null;
  const lines = h(doc, 'ol', { class: 'fold-lines' }, ...it.lines.map((l) => {
    const p = sentence(doc, l.parts, names, 'fold-line', view, apps);
    p.appendChild(doc.createTextNode(' · '));
    p.appendChild(h(doc, 'span', { 'data-time': num(l.time), class: 'when' }, timeText(l.time, now)));
    const t = txUrl(l.tx);
    if (t) { p.appendChild(doc.createTextNode(' · ')); p.appendChild(link(doc, t, 'transaction', 'q', true)); }
    return h(doc, 'li', { class: `fold-li who-${l.who || 'person'}` }, p);
  }));
  return h(doc, 'li', { class: `item folded who-${it.lines[0]?.who || 'person'}`, 'data-key': groupKey(it), 'data-tx': lc(it.tx) },
    pic ? h(doc, 'div', { class: 'fold-pic' }, pic) : null,
    lines,
    quietLinks(doc, site, name, null));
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
export function swarmRowText(r, now) {
  const day = r.n > 1 ? dayWords(r.t, now) : '';
  if (r.k === 'new') return { lead: r.maker || null, text: `${r.maker ? ' ' : 'someone '}published a new site: ${r.name}` };
  // n: 0 = the day of the update is known, the number of updates that day is not
  if (r.k === 'upd') return { lead: null, text: `${r.name} was updated${r.n > 1 ? ` ${r.n} times` : ''}${dayWords(r.t, now)}` };
  if (r.k === 'pic') return { lead: null, text: `the swarm made ${plural(r.n, 'picture')} for `, who: r.orderer, tail: day };
  return { lead: null, text: `the swarm wrote ${plural(r.n, 'report')} for `, who: r.orderer, tail: r.n > 1 ? day : `: ${String(r.title || '').slice(0, 80)}` };
}
export function swarmRowItem(doc, r, names, now) {
  const t = swarmRowText(r, num(now) ?? undefined);
  const p = h(doc, 'p', { class: 'sentence' });
  const mk = swarmMark(doc, 'mark');
  // every site and work row carries the imd mark; a named maker's avatar follows it
  if (t.lead) { if (mk) p.appendChild(mk); p.appendChild(walletName(doc, t.lead, names)); }
  else if (mk && !/^the swarm/.test(t.text)) p.appendChild(mk);
  if (/^the swarm/.test(t.text)) {
    p.appendChild(mk ? h(doc, 'span', { class: 'nm swarm-nm' }, mk, h(doc, 'span', null, 'the swarm')) : doc.createTextNode('the swarm'));
    p.appendChild(doc.createTextNode(t.text.slice('the swarm'.length)));
  } else p.appendChild(doc.createTextNode(t.lead ? t.text : ` ${t.text}`.replace(/^ /, '')));
  if (t.who) p.appendChild(walletName(doc, t.who, names));
  if (t.tail) p.appendChild(doc.createTextNode(t.tail));
  const site = r.host ? `#/site/${r.host}` : null;
  const pic = r.thumb ? h(doc, 'figure', { class: 'pic shot-pic' }, img(doc, r.thumb, r.host ? `screenshot of ${r.name}` : 'picture the swarm made')) : null;
  return h(doc, 'li', { class: `item ${r.host ? 'site-row' : 'work-row'}`, 'data-key': `swarmrow:${r.id}` },
    h(doc, 'div', { class: 'row' }, h(doc, 'div', { class: 'body' }, p,
      h(doc, 'p', { class: 'sub' }, h(doc, 'span', { 'data-time': num(r.t) }, timeText(r.t, now))))),
    pic ? (site ? h(doc, 'a', { href: site, class: 'shot-link', 'aria-label': `${r.name}, site page` }, pic) : pic) : null,
    h(doc, 'p', { class: 'quiet' },
      site ? link(doc, site, 'site page', 'q') : null,
      r.url ? link(doc, r.url, 'open site', 'q', true) : null,
      r.job ? link(doc, `https://explorer.imd.fun/jobs/${r.job}`, 'explorer job', 'q', true) : null));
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
export function rowSig(node, out = []) {
  for (const k of Array.from(node?.childNodes || [])) {
    if (k == null) continue;
    if (k.tagName === undefined) { out.push(`"${k.data ?? k.textContent ?? ''}`); continue; }
    if (/^figure$/i.test(k.tagName)) { out.push('<figure>'); continue; }
    const attrs = k.attributes ? Array.from(k.attributes).map((a) => [a.name, a.value]) : Object.entries(k.attrs || {});
    out.push(`<${k.tagName}.${k.className || ''}${attrs.filter(([n]) => n !== 'class').map(([n, v]) => ` ${n}=${v}`).join('')}>`);
    if (k.getAttribute?.('data-time') == null && k.getAttribute?.('data-wallet') == null) rowSig(k, out);
    out.push('>');
  }
  return out.join('');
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
