// Hide lists, the review's findings: a panel the visitor opens uses the newest answers; the footer warning follows every
// read; a reply at any depth under a hidden note stays out; lists are read again after ten minutes; without the script
// every note shows; a pin mismatch is written into the README. Offline. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { overlayWritten } from '../site/home.mjs';
import { pinnedScript, sha256 } from '../scripts/hidelists.mjs';
import {
  addNotes, builtAnswers, settleLater, noteGroups, threadCount, notesBy, notesPanel, threadLine, markFresh, openPanel, panelCount,
  closePanel, refreshLists, hideListsState, _hl, SIDENOTES, ZERO_ID,
} from '../site/notes.mjs';

const ROOT = new URL('../', import.meta.url);
const SRC = readFileSync(new URL('site/hidelists.js', ROOT));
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
_hl.wait = 0;

test('a build whose lists could not be read says so in the footer, and every later read keeps it in step', async () => {
  globalThis.hidelists = api({}, true);
  const a = note(1, ZERO_ID, 'a first note', 100);
  builtAnswers({ read: false, ids: {} }, [a]);
  assert.equal(foot.textContent, ' · hide lists could not be read');
  addNotes([a]);
  await wait();
  assert.equal(hideListsState(), 'unreadable');
  assert.equal(foot.textContent, ' · hide lists could not be read');
  assert.equal(threadCount(S), 1); // data-fallback="show"
});

test('a reply 51 levels below a hidden note is not shown, nor counted, anywhere', async () => {
  const chain = [note(1000, ZERO_ID, 'fixture root', 200, `0x${'8'.repeat(40)}`)];
  for (let i = 1; i <= 51; i++) chain.push(note(1000 + i, chain[i - 1].id, `fixture reply depth ${i}`, 200 + i, `0x${'8'.repeat(40)}`));
  globalThis.hidelists = api({ [chain[0].id]: 'spam' }); // the build's list and the visit's read agree
  builtAnswers({ read: true, ids: { [chain[0].id]: 'spam' } }, chain);
  addNotes(chain);
  await wait();
  const ids = new Set(chain.map((x) => x.id));
  assert.equal(noteGroups().filter((g) => ids.has(g.note.id)).length, 0);
  assert.equal(notesBy(chain[0].author).rows.length, 0);
  assert.equal(threadCount(S), 1); // only "a first note"
  // a chain that loops ends instead of running on
  const x = { ...note(2000, hex(2001), 'loop a', 300), target: 'imd:job:loop' }; const y = { ...note(2001, hex(2000), 'loop b', 301), target: 'imd:job:loop' };
  builtAnswers({ read: true, ids: {} }, [x, y]); addNotes([x, y]); await wait();
  assert.equal(threadCount(S), 1); // neither is in the app's thread, and the walk up their parents ends
});

test('a panel the visitor opens or switches is drawn with the newest answers; other rows stay as drawn', async () => {
  const late = note(3000, ZERO_ID, 'writing from appcaster', 400);
  builtAnswers({ read: true, ids: {} }, [late]); addNotes([late]); await wait();
  drawRow(late.id); // on screen in the feed's notes filter
  _hl.later.set(late.id, { action: 'hide', reason: 'spam' }); // the background read hides it now
  settleLater();
  assert.equal(threadCount(S), 2, 'the row on screen keeps its answer');
  assert.ok(noteGroups().some((g) => g.note.id === late.id), 'the feed row stays');
  // the visitor opens the app's notes tab: it and its "notes · N" use the newest answers
  openPanel(S);
  assert.equal(panelCount(S), 1);
  const t = textOf(notesPanel(doc, S, 'just the app'));
  assert.match(t, /everything · 1/); assert.doesNotMatch(t, /writing from appcaster/); assert.match(t, /2 notes hidden: spam/); // with the chain's root
  // an answer that arrives after it was opened waits for the next explicit draw of that panel
  const a = note(1, ZERO_ID, '', 0);
  _hl.later.set(a.id, { action: 'hide', reason: 'spam' });
  assert.match(textOf(notesPanel(doc, S, 'just the app')), /a first note/);
  markFresh(`panel:${S}`); // "just the app", a reply toggle, a thread opened: the panel is drawn again
  assert.doesNotMatch(textOf(notesPanel(doc, S, 'just the app')), /a first note/);
  assert.match(textOf(notesPanel(doc, S, 'just the app')), /3 notes hidden: spam/);
  _hl.later.delete(a.id);
  // a panel not opened again keeps what it showed; the page change applies every answer
  closePanel(S);
  assert.match(textOf(notesPanel(doc, S, 'just the app')), /writing from appcaster/);
  settleLater(true);
  assert.equal(threadCount(S), 1);
  assert.equal(textOf(threadLine(doc, S)), '2 notes hidden: spam');
  page.children = [];
});

test('lists are read again by a fresh copy of the pinned script once the ten-minute keep has passed', async () => {
  const b = note(4000, ZERO_ID, 'listed after the first read', 500);
  builtAnswers({ read: true, ids: {} }, [b]); addNotes([b]); await wait();
  assert.ok(noteGroups().some((g) => g.note.id === b.id));
  assert.equal(refreshLists(), null, 'not before ten minutes');
  _hl.readAt = Date.now() - 11 * 60 * 1000;
  const tag = node('script'); tag.setAttribute('src', './hidelists.js'); tag.setAttribute('data-lists', 'x,y'); tag.setAttribute('data-show', 'all'); tag.setAttribute('data-fallback', 'show');
  page.querySelector = (sel) => (sel === 'script[src="./hidelists.js"]' ? tag : null);
  const p = refreshLists();
  assert.ok(p);
  const s = head.children.at(-1);
  assert.equal(s.src, './hidelists.js'); assert.equal(s.getAttribute('data-lists'), 'x,y');
  globalThis.hidelists = api({ [hex(1000)]: 'spam', [hex(3000)]: 'spam', [b.id]: 'spam' }); // the fresh instance, as the new tag would set it
  for (const f of s.listeners.load) f();
  await p;
  assert.equal(head.children.length, 0, 'the extra tag goes once read');
  settleLater(); // not on screen: it goes at once
  assert.ok(!noteGroups().some((g) => g.note.id === b.id));
  assert.equal(hideListsState(), 'read'); assert.equal(foot.textContent, '');
});

test('without the script every note shows, also one the build hid, and the footer says the lists could not be read', async () => {
  delete globalThis.hidelists;
  const trial = note(5000, ZERO_ID, 'the trial note', 600);
  builtAnswers({ read: true, ids: { [trial.id]: 'spam' } }, [trial]);
  addNotes([trial]);
  assert.ok(noteGroups().some((g) => g.note.id === trial.id));
  assert.equal(threadCount(S), 2); // "a first note" and the trial note
  assert.equal(textOf(threadLine(doc, S)), '3 notes hidden: spam'); // the three a list hid while it could be read; not the trial note
  assert.equal(foot.textContent, ' · hide lists could not be read');
});

test('a downloaded script that is not the pinned file is named in the README, and the build stops', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'hl-pin-'));
  mkdirSync(path.join(root, 'site'));
  writeFileSync(path.join(root, 'README.md'), 'x. The file fetched for this build matched the pin. y\n');
  const other = Buffer.from(SRC); other[100] ^= 1;
  await assert.rejects(pinnedScript({ root, get: async () => ({ ok: true, arrayBuffer: async () => other }) }), /not the pinned/);
  const md = readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.ok(md.includes(`did not match the pin: it had sha-256 ${sha256(other)} (34,290 bytes)`));
  await pinnedScript({ root, get: async () => ({ ok: true, arrayBuffer: async () => SRC }) });
  assert.ok(readFileSync(path.join(root, 'README.md'), 'utf8').includes('The file fetched for this build matched the pin.'));
});
