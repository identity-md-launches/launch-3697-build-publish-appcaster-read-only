// One thing that happened = one feed item.
// Events of one transaction are grouped; the item shows one written sentence (the person in
// bold), the minted pictures under it, and two quiet links. Events with no written sentence
// are one small grey line, and runs of them from one app fold into "{n} more from {app}".
// Chain text goes in as text nodes only.

import {
  h, link, img, appName, walletLabel, shortAddr, safeUrl, txUrl, isAddress, isMint, mintId,
  num, timeText, previewOf, nameTile, mintPicture, ZERO,
} from './home.mjs';
import { clampText } from './mint-picture.mjs';
import { avatar, launchTitle } from './names.mjs';

const lc = (a) => String(a ?? '').toLowerCase();

/** A wallet a person can be: an address that is neither the zero address nor a listed app contract. */
export function isWallet(apps, a) {
  const s = lc(a);
  return isAddress(s) && s !== ZERO && !(apps && apps[s]);
}

function argPart(v, apps) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x) => argPart(x, apps)).map((p) => (typeof p === 'string' ? p : shortAddr(p.wallet))).join(', ');
  if (typeof v === 'object') return '';
  const s = String(v);
  if (isAddress(s)) {
    const a = lc(s);
    if (a === ZERO) return 'nobody';
    if (apps && apps[a]) return appName(apps, a);
    return { wallet: a };
  }
  return s;
}

/**
 * A template filled into parts: strings and {wallet} objects. null when a field is missing.
 * {person} is the event's recorded person; the app itself (or the zero address) is never a person.
 */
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
    else if (k === 'app') v = appName(apps, lc(ev.app));
    else if ((k === 'id' || k === 'tokenId') && ev.tokenId != null) v = String(ev.tokenId);
    else if (ev.args && Object.prototype.hasOwnProperty.call(ev.args, k)) v = argPart(ev.args[k], apps);
    else { missing = true; v = ''; }
    parts.push(v);
  }
  if (last < tpl.length) parts.push(tpl.slice(last));
  return missing ? null : parts;
}

export const partsText = (parts, names) => parts.map((p) => (typeof p === 'string' ? p : walletLabel(p.wallet, names))).join('');

/** The written sentence of an event (not a mint), as parts, or null. */
export function writtenParts(ev, apps) {
  if (isMint(ev)) return null;
  return templateParts(apps?.[lc(ev.app)]?.templates?.[ev.event], ev, apps);
}

const mintTo = (ev) => lc(ev?.args?.to);

/**
 * Group feed items by transaction. Launch items stay as they are; events of one transaction
 * (any app) become one {kind:'tx'} item. Input is newest first, as buildFeed returns it.
 */
export function groupFeed(items, apps) {
  const out = []; const byTx = new Map();
  for (const it of items || []) {
    if (!it || it.kind !== 'event') { out.push(it); continue; }
    const tx = lc(it.tx);
    const key = /^0x[0-9a-f]{64}$/.test(tx) ? tx : `solo:${out.length}`;
    let g = byTx.get(key);
    if (!g) {
      g = { kind: 'tx', tx: it.tx, block: it.block, time: it.time, logIndex: it.logIndex, events: [] };
      byTx.set(key, g); out.push(g);
    }
    g.events.push(it);
  }
  for (const g of out) if (g && g.kind === 'tx') describeGroup(g, apps);
  return out;
}

/** Fill in a group's sentence, mints, app and actor. */
export function describeGroup(g, apps) {
  const evs = [...g.events].sort((x, y) => (num(x.logIndex) ?? 0) - (num(y.logIndex) ?? 0));
  // A mint is listed once, for the wallet that received it.
  const seen = new Set(); const mints = [];
  for (const e of evs) {
    if (!isMint(e)) continue;
    const k = `${lc(e.app)}:${mintId(e) ?? ''}:${mintTo(e)}`;
    if (seen.has(k)) continue;
    seen.add(k); mints.push(e);
  }
  let written = null;
  for (const e of evs) { const p = writtenParts(e, apps); if (p) { written = { ev: e, parts: p }; break; } }
  g.mints = mints;
  g.app = lc(written?.ev.app ?? mints[0]?.app ?? evs[0].app);
  let parts = written?.parts ?? null;
  let actor = parts ? (parts.find((p) => typeof p === 'object')?.wallet ?? null) : null;
  const recipients = [...new Set(mints.map(mintTo).filter((a) => isWallet(apps, a)))];
  if (!parts && mints.length) {
    const ids = [...new Set(mints.map((e) => mintId(e)).filter((x) => x != null))];
    const app = appName(apps, lc(mints[0].app));
    const what = ids.length ? `${app} ${ids.slice(0, 5).map((x) => `#${x}`).join(', ')}${ids.length > 5 ? ` and ${ids.length - 5} more` : ''}` : app;
    actor = recipients[0] ?? null;
    parts = actor ? [{ wallet: actor }, ` minted ${what}`] : [`${app}: minted ${what.slice(app.length + 1) || 'a token'}`];
  }
  g.others = recipients.filter((a) => a !== actor).length;
  if (parts) { g.said = true; g.parts = parts; g.actor = actor; return g; }
  // No written sentence: one grey line. The app itself is never a person.
  const app = appName(apps, g.app);
  const names = [...new Set(evs.map((e) => String(e.event || 'event')))];
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
  const who = evs.map((e) => lc(e.person)).find((a) => isWallet(apps, a)) ?? null;
  g.said = false; g.actor = who;
  g.parts = who ? [{ wallet: who }, `: ${shown} in ${app}`] : [`${app}: ${shown}`];
  return g;
}

export function groupKey(g) {
  if (!g) return null;
  if (g.kind === 'launch') return `launch:${lc(g.app)}`;
  return `tx:${lc(g.tx)}:${g.events?.[0]?.logIndex ?? ''}`;
}

// ---------- DOM ----------

/** A wallet's name (ENS checked both ways) or short address, linked to its profile. */
export function walletLink(doc, addr, names, cls = 'who') {
  const a = h(doc, 'a', { href: `#/profile/${lc(addr)}`, class: cls, 'data-wallet': lc(addr) }, walletLabel(addr, names));
  return a;
}

function sentence(doc, parts, names, cls = 'sentence') {
  const p = h(doc, 'p', { class: cls });
  for (const part of parts) {
    if (typeof part === 'string') {
      if (Array.from(part).length > 280) p.appendChild(clampText(doc, 'span', 'long', part));
      else p.appendChild(doc.createTextNode(part));
    } else p.appendChild(walletLink(doc, part.wallet, names));
  }
  return p;
}

function appTile(doc, name) {
  return h(doc, 'span', { class: 'avatar app-avatar', 'aria-hidden': 'true' }, Array.from(name || '?')[0] || '?');
}

function subLine(doc, it, name, now, extra) {
  return h(doc, 'p', { class: 'sub' },
    link(doc, `#/app/${it.app}`, name, 'app-link'), ' · ',
    h(doc, 'span', { 'data-time': num(it.time), title: it.block != null ? `block ${it.block}` : 'block unknown' }, timeText(it.time, now)),
    extra ? ` · ${extra}` : null);
}

function quietLinks(doc, site, name, tx) {
  const t = txUrl(tx);
  if (!site && !t) return null;
  return h(doc, 'p', { class: 'quiet' },
    site ? link(doc, site, `open ${name}`, 'q', true) : null,
    t ? link(doc, t, 'transaction', 'q', true) : null);
}

/** One feed item (a launch or a transaction group). ctx: {loader?, onMedia?, eager?}. */
export function groupItem(doc, it, apps, media, names, now, ctx = {}) {
  const name = appName(apps, it.app);
  const site = safeUrl(apps?.[it.app]?.siteUrl);
  if (it.kind === 'launch') {
    const title = launchTitle(apps, it.app, it.launchNumber);
    const src = previewOf(it.app, apps?.[it.app], media);
    return h(doc, 'li', { class: 'item launch', 'data-key': groupKey(it) },
      h(doc, 'div', { class: 'row' }, appTile(doc, title),
        h(doc, 'div', { class: 'body' },
          h(doc, 'p', { class: 'sentence' }, 'new app: ', link(doc, `#/app/${it.app}`, title, 'who')),
          subLine(doc, it, name, now, Array.isArray(it.contracts) && it.contracts.length > 1 ? `${it.contracts.length} contracts` : null))),
      src ? h(doc, 'figure', { class: 'pic shot-pic' }, img(doc, src, `screenshot of ${title}`)) : null,
      quietLinks(doc, site, title, it.tx));
  }
  if (!it.said) {
    return h(doc, 'li', { class: 'item raw', 'data-key': groupKey(it), 'data-app': it.app },
      h(doc, 'p', { class: 'rawline' }, ...Array.from(sentence(doc, it.parts, names).childNodes), ' · ',
        h(doc, 'span', { 'data-time': num(it.time) }, timeText(it.time, now))));
  }
  const pics = [];
  const seenPic = new Set();
  for (const e of it.mints || []) {
    const k = `${lc(e.app)}:${mintId(e)}`;
    if (mintId(e) == null || seenPic.has(k) || pics.length >= 4) continue;
    seenPic.add(k);
    pics.push(mintPicture(doc, e, apps, media, { ...ctx, eager: ctx.eager && pics.length === 0 }));
  }
  const wish = /wish/i.test(String(it.events?.map((e) => e.event).join(' '))) || /made a wish/.test(partsText(it.parts, null));
  return h(doc, 'li', { class: `item${wish ? ' wish' : ''}`, 'data-key': groupKey(it) },
    h(doc, 'div', { class: 'row' },
      it.actor ? avatar(doc, it.actor) : appTile(doc, name),
      h(doc, 'div', { class: 'body' },
        sentence(doc, it.parts, names),
        subLine(doc, it, name, now, it.others ? `also minted for ${it.others} more ${it.others === 1 ? 'wallet' : 'wallets'}` : null))),
    pics.length ? h(doc, 'div', { class: 'pics' }, ...pics) : null,
    quietLinks(doc, site, name, it.tx));
}

/**
 * Feed items into `ol`. Runs of grey lines from one app show the first line and a
 * "{n} more from {app}" button that opens the rest.
 */
export function fillList(doc, ol, list, apps, media, names, now, opts = {}) {
  let mints = 0;
  const eagerMints = opts.eagerMints ?? 2;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it.kind === 'tx' && !it.said) {
      let j = i + 1;
      while (j < list.length && list[j].kind === 'tx' && !list[j].said && list[j].app === it.app) j++;
      ol.appendChild(groupItem(doc, it, apps, media, names, now));
      const rest = list.slice(i + 1, j);
      if (rest.length) {
        const hidden = rest.map((r) => { const li = groupItem(doc, r, apps, media, names, now); li.setAttribute('hidden', ''); return li; });
        const btn = h(doc, 'button', { type: 'button', class: 'fold', 'aria-expanded': 'false' }, `${rest.length} more from ${appName(apps, it.app)}`);
        const holder = h(doc, 'li', { class: 'item fold-row', 'data-key': `fold:${groupKey(rest[0])}` }, btn);
        btn.addEventListener?.('click', () => {
          for (const li of hidden) li.removeAttribute('hidden');
          holder.remove?.();
          hidden[0]?.querySelector?.('a, button')?.focus?.();
        });
        ol.appendChild(holder);
        for (const li of hidden) ol.appendChild(li);
      }
      i = j - 1;
      continue;
    }
    const nft = it.kind === 'tx' && (it.mints || []).length > 0;
    ol.appendChild(groupItem(doc, it, apps, media, names, now, { loader: opts.mintLoader, onMedia: opts.onMedia, eager: nft && mints < eagerMints }));
    if (nft) mints++;
  }
  return ol;
}

/** A "show 50 more" button that calls more() and removes itself. */
export function moreButton(doc, left, step, more) {
  if (left <= 0) return null;
  const b = h(doc, 'button', { type: 'button', class: 'show-more' }, `show ${Math.min(step, left)} more`);
  b.addEventListener?.('click', () => more());
  return h(doc, 'div', { class: 'more-row' }, b);
}
