// The search box in the top bar. Typing an app name lists matching apps as you type.
// A wallet address, or an ENS name (resolved forwards, read-only), opens that profile.
// Results and messages are text nodes only.

import { appName, isAddress, launchGroups, ZERO, appIcon } from './home.mjs';
import { launchTitle } from './names.mjs';

const lc = (a) => String(a ?? '').toLowerCase();
export const MAX_MATCHES = 8;

/** Apps whose written name (or launch title) contains the query: [{addr, name}], best first. */
export function matchApps(apps, query, max = MAX_MATCHES) {
  const q = lc(query).trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const seen = new Set(); const out = [];
  const squash = (s) => lc(s).replace(/[^a-z0-9]/g, '');
  const qs = squash(q);
  const add = (addr, name, rank) => {
    if (seen.has(addr) || !name) return;
    const n = lc(name);
    const hit = n.startsWith(q) ? 0 : n.includes(q) ? 1 : qs && squash(name).includes(qs) ? 2 : -1;
    if (hit < 0) return;
    seen.add(addr); out.push({ addr, name, score: hit * 10 + rank });
  };
  for (const g of launchGroups(apps)) {
    add(g.lead, launchTitle(apps, g.lead, g.launchNumber), apps[g.lead]?.siteUrl ? 0 : 1);
    for (const c of g.contracts) add(c, appName(apps, c), 2);
  }
  return out.sort((x, y) => x.score - y.score || (x.name < y.name ? -1 : 1)).slice(0, max);
}

export function setupSearch(win, getState, { loadEns = () => import('./ens.mjs') } = {}) {
  const doc = win.document;
  const form = doc?.getElementById?.('search');
  const input = doc?.getElementById?.('q');
  const list = doc?.getElementById?.('search-results');
  const note = doc?.getElementById?.('search-note');
  if (!form || !input || !list || !note) return;
  // Every search gets a number. A lookup answers only if no newer search started meanwhile:
  // a slow ENS answer for an older query is dropped, never shown and never navigated to.
  let seq = 0;
  const current = () => seq;
  win.addEventListener?.('hashchange', () => { seq++; });
  const say = (t) => { note.textContent = t || ''; note.hidden = !t; };
  const close = () => { list.replaceChildren(); list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const show = () => {
    const q = input.value.trim();
    say('');
    if (!q || isAddress(q) || /\.eth$/i.test(q)) { close(); return; }
    const found = matchApps(getState()?.apps || {}, q);
    list.replaceChildren(...found.map((m) => {
      const a = doc.createElement('a');
      a.href = `#/app/${m.addr}`; a.className = 'match nm';
      // the app's 20px icon before its name (decorative: the name is the link's text)
      const st = getState() || {};
      let mark = null;
      try { mark = appIcon(doc, st.apps || {}, m.addr); } catch { mark = null; }
      if (mark) { mark.setAttribute?.('aria-hidden', 'true'); a.appendChild(mark); }
      const t = doc.createElement('span'); t.textContent = m.name; a.appendChild(t);
      const li = doc.createElement('li'); li.appendChild(a); return li;
    }));
    list.hidden = !found.length;
    input.setAttribute('aria-expanded', String(Boolean(found.length)));
    if (!found.length) say(/^\S+\.\S+$/u.test(q) ? 'submit to look up this ENS name' : `no app called "${q}"`);
  };
  input.addEventListener('input', () => { seq++; show(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && !list.hidden) { e.preventDefault(); list.querySelector('a')?.focus(); }
    if (e.key === 'Escape') { seq++; input.value = ''; close(); say(''); } // dismissing a search drops its pending lookup
  });
  list.addEventListener('keydown', (e) => {
    const links = Array.from(list.querySelectorAll('a'));
    const i = links.indexOf(doc.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); links[Math.min(links.length - 1, i + 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) input.focus(); else links[i - 1].focus(); }
    if (e.key === 'Escape') { close(); input.focus(); }
  });
  list.addEventListener('click', (e) => { if (e.target?.closest?.('a')) { close(); input.value = ''; } });
  doc.addEventListener('click', (e) => { if (!form.contains(e.target)) close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    const mine = ++seq;
    if (!q) return;
    const go = (addr) => {
      if (mine !== current()) return; // a newer search started: drop this answer
      const apps = getState()?.apps || {};
      say(''); close(); input.value = '';
      // a listed app contract opens its app page; any other address its profile
      win.location.hash = apps[lc(addr)] ? `#/app/${lc(addr)}` : `#/profile/${lc(addr)}`;
    };
    if (isAddress(q)) {
      if (lc(q) === ZERO) { close(); say('that is the zero address: it stands for "nobody", not a wallet'); return; }
      go(q); return;
    }
    const lookUp = async () => {
      say(`looking up ${q}…`);
      let r;
      try {
        const mod = await loadEns();
        r = await mod.lookupName(q);
      } catch { if (mine === current()) say(`could not look up ${q} right now · try again`); return; }
      if (mine !== current()) return; // stale: the visitor searched for something else meanwhile
      if (r.status === 'invalid') say(`"${q}" is not a valid ens name`);
      else if (r.status === 'none') say(`no wallet found for ${r.name}`);
      else go(r.address);
    };
    if (/\.eth$/i.test(q)) { await lookUp(); return; }
    const found = matchApps(getState()?.apps || {}, q, 1);
    if (found.length) { close(); input.value = ''; win.location.hash = `#/app/${found[0].addr}`; }
    else if (/^\S+\.\S+$/u.test(q)) await lookUp(); // other ens names, e.g. a dns name
    else say(`nothing found for "${q}"`);
  });
}
