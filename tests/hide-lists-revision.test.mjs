// Hide lists, the fifth review: a feed filter change applies settled answers; a failed refresh of the checker shows notes
// and says so; checking new notes does not postpone the refresh; an open reply thread has its own line. Offline.
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten } from '../site/home.mjs';
import {
  addNotes, builtAnswers, settleLater, noteGroups, threadCount, notesBy, notesPanel, threadLine, markFresh, openPanel, panelCount,
  closePanel, refreshLists, hideListsState, install, _hl, SIDENOTES, ZERO_ID,
} from '../site/notes.mjs';

const ROOT = new URL('../', import.meta.url);
const R = (f) => JSON.parse(readFileSync(new URL(`site/${f}`, ROOT)));
globalThis.appcaster = { state: { apps: overlayWritten(R('apps.json'), R('written.json')), media: {}, names: {}, swarmRows: [], events: [] } };
const S = `eip155:1:${SIDENOTES}`;

// ---------- a small DOM ----------
function node(tag) {
  const el = {
    tagName: tag.toUpperCase(), attrs: {}, children: [], parentNode: null, className: '', textContent: '', style: {}, listeners: {},
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    hasAttribute(k) { return k in this.attrs; }, removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c, ref) { c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; },
    replaceChild(nu, old) { const i = this.children.indexOf(old); if (i >= 0) { nu.parentNode = this; this.children[i] = nu; } return old; },
    remove() { this.parentNode?.removeChild(this); }, replaceChildren(...k) { this.children = []; for (const c of k) this.appendChild(c); },
    addEventListener(k, f) { (this.listeners[k] ||= []).push(f); }, contains: () => false,
    classList: { add(c) { el.className = `${el.className} ${c}`.trim(); }, remove() {}, contains(c) { return el.className.split(/\s+/).includes(c); }, toggle() {} },
    querySelectorAll(sel) {
      const ms = String(sel).split(',').map((x) => /^\[([a-z-]+)(?:\^?="([^"]*)")?\]$/.exec(x.trim())).filter(Boolean); const out = [];
      const walk = (n) => { for (const c of n.children || []) { if (c.attrs && ms.some((m) => (m[2] == null ? m[1] in c.attrs : c.attrs[m[1]] === m[2]))) out.push(c); walk(c); } };
      walk(this); return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  return el;
}
const doc = { createElement: node, createElementNS: (_, t) => node(t), createTextNode: (t) => ({ text: String(t), children: [] }), getElementById: () => null };
const textOf = (n) => (n.text != null ? n.text : (n.children || []).map(textOf).join(''));

// the page: a footer status, a head for a script tag, and the rows drawn
const page = node('main'); const head = node('head'); const foot = node('span');
globalThis.document = Object.assign(page, { head, createElement: node, getElementById: (x) => (x === 'hl-state' ? foot : null) });
const drawRow = (id) => { const li = node('li'); li.setAttribute('data-key', `note:${id}`); page.appendChild(li); return li; };

// a stand-in for the pinned script: answers from `hides`, and "lists skipped" while `skipped`
function api(hides, skipped = false) {
  return { check: async (ref) => (hides[ref.split('/').pop()] ? { action: 'hide', reason: hides[ref.split('/').pop()] } : { action: 'show', reason: '' }), line: (as) => [as.length ? `${as.length} ${as.length === 1 ? 'note' : 'notes'} hidden: spam` : '', skipped ? 'lists skipped: a, b' : ''].filter(Boolean).join('; ') };
}
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const hex = (n) => `0x${n.toString(16).padStart(64, '0')}`;
const note = (n, parent, text, block, author = `0x${'7'.repeat(40)}`) => ({ id: hex(n), author, parent, kind: 0, target: S, text, block, logIndex: 0, tx: hex(n + 9000), time: 1_765_800_000 });
import { NOTES } from '../site/feed.mjs';
_hl.wait = 0;
const fire = (el, ev) => { for (const f of el.listeners[ev] || []) f({ preventDefault() {}, key: '' }); };
const find = (el, pick) => { if (pick(el)) return el; for (const c of el.children || []) { const f = find(c, pick); if (f) return f; } return null; };

// the page's window: the feed at "#/", fetch that reads nothing (the build's notes come from the fixture below)
const win = { location: { hash: '#/' }, document: globalThis.document, fetch: async () => ({ ok: false, json: async () => null }), addEventListener() {} };
globalThis.fetch = win.fetch;
const realInterval = globalThis.setInterval; globalThis.setInterval = () => 0; // no polling in a test
install(win, { built: 'none' });
globalThis.setInterval = realInterval;

// fixture: a visible note, "writing from appcaster" (a list hides it later), a hidden top-level note
const shown = note(10, ZERO_ID, 'a visible note', 100);
const writing = note(11, ZERO_ID, 'writing from appcaster', 101);
const trial = note(12, ZERO_ID, 'trial test note', 102);
const hides = { [trial.id]: 'spam' };

test('the first read sets the lists\' age; asking the same checker about new notes does not make them younger', async () => {
  globalThis.hidelists = api(hides);
  builtAnswers({ read: true, ids: { [trial.id]: 'spam' } }, [shown, writing, trial]);
  addNotes([shown, writing, trial]);
  await wait();
  assert.ok(_hl.readAt > 0);
  const first = Date.now() - 9 * 60 * 1000; _hl.readAt = first; // virtual minute nine
  const late = note(13, ZERO_ID, 'about Swarmvent Calendar', 103);
  builtAnswers({ read: true, ids: {} }, [late]); addNotes([late]);
  await wait();
  assert.ok(noteGroups().some((g) => g.note.id === late.id), 'the new note was checked and shows');
  assert.equal(_hl.readAt, first, 'the new note did not postpone the refresh');
  _hl.readAt = Date.now() - 11 * 60 * 1000; // minute eleven
  const p = refreshLists();
  assert.ok(p, 'the lists are read again');
  globalThis.hidelists = api(hides);
  fire(head.children.at(-1), 'load'); await p; await wait();
  assert.ok(Date.now() - _hl.readAt < 5000, 'a new instance\'s first read sets the age again');
});

test('an explicit feed filter change applies a newly settled hide; rows on screen kept it until then', async () => {
  const li = drawRow(writing.id); // the default feed shows it
  _hl.later.set(writing.id, { action: 'hide', reason: 'spam' }); // the background read hides it now
  settleLater();
  assert.ok(noteGroups().some((g) => g.note.id === writing.id), 'the row on screen stays');
  win.location.hash = '#/?filter=notes'; NOTES.leave();
  page.removeChild(li); // the notes filter draws its list
  const ids = noteGroups().map((g) => g.note.id);
  assert.ok(!ids.includes(writing.id) && !ids.includes(trial.id) && ids.includes(shown.id), 'two hidden notes are left out');
  win.location.hash = '#/?filter=onchain'; NOTES.leave();
  win.location.hash = '#/?filter=notes'; NOTES.leave();
  assert.ok(!noteGroups().some((g) => g.note.id === writing.id), 'notes → onchain → notes keeps it out');
  win.location.hash = '#/';
});

test('a refresh whose copy of the checker cannot load: lists unreadable, footer warns, notes show from the next explicit draw', async () => {
  assert.equal(hideListsState(), 'read'); assert.equal(foot.textContent, '');
  const before = panelCount(S);
  _hl.readAt = Date.now() - 11 * 60 * 1000;
  const p = refreshLists(); assert.ok(p);
  fire(head.children.at(-1), 'error'); await p;
  assert.equal(hideListsState(), 'unreadable');
  assert.equal(foot.textContent, ' · hide lists could not be read');
  assert.ok(_hl.readAt > Date.now() - _hl.keep, 'the automatic retry stays (in a minute)');
  openPanel(S); // the visitor opens the Sidenotes notes tab
  assert.equal(panelCount(S), before + 2, 'trial and "writing from appcaster" count again');
  const t = textOf(notesPanel(doc, S, 'just the app'));
  assert.match(t, /trial test note/); assert.match(t, /writing from appcaster/); assert.doesNotMatch(t, /hidden/);
  // a note that arrives meanwhile shows (data-fallback="show"), even one the old answers would hide
  const nu = note(14, ZERO_ID, 'posted while unreadable', 104);
  hides[nu.id] = 'spam';
  builtAnswers({ read: true, ids: {} }, [nu]); addNotes([nu]); await wait();
  assert.ok(noteGroups().some((g) => g.note.id === nu.id));
  // the retry reads the lists: hides apply again on the next page
  _hl.readAt = Date.now() - 11 * 60 * 1000;
  const q = refreshLists(); globalThis.hidelists = api({ ...hides, [writing.id]: 'spam' });
  fire(head.children.at(-1), 'load'); await q; await wait();
  assert.equal(hideListsState(), 'read'); assert.equal(foot.textContent, '');
  settleLater(true); closePanel(S);
  assert.equal(panelCount(S), before, 'trial, writing and the new note are hidden again');
});

test('an open reply thread in a notes tab has the line for its own hidden replies, between its replies and its box', () => {
  const T = 'imd:job:reply-line';
  const parent = { ...note(20, ZERO_ID, 'parent note', 200), target: T };
  const ok = { ...note(21, parent.id, 'a kept reply', 201), target: T };
  const bad = { ...note(22, parent.id, 'a spam reply', 202), target: T };
  builtAnswers({ read: true, ids: { [bad.id]: 'spam' } }, [parent, ok, bad]); addNotes([parent, ok, bad]);
  const panel = notesPanel(doc, T, 'just the job');
  const bubble = find(panel, (e) => e.getAttribute?.('data-focus') === `note:${parent.id}:reply`);
  assert.ok(bubble, 'the parent has a reply bubble');
  fire(bubble, 'click');
  const item = find(panel, (e) => e.getAttribute?.('data-note') === parent.id);
  const kids = item.children;
  const rep = kids.findIndex((c) => c.className === 'note-replies');
  const line = kids.findIndex((c) => /hl-line/.test(c.className || ''));
  assert.ok(rep >= 0 && line === rep + 1, 'the line follows the replies');
  assert.equal(textOf(kids[line]), '1 note hidden: spam');
  assert.ok(kids[line].hasAttribute('data-tail'), 'it closes with the reply thread');
  assert.match(textOf(kids[rep]), /a kept reply/); assert.doesNotMatch(textOf(panel), /a spam reply/);
});
