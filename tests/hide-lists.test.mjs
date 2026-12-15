// Hide lists (https://hidelists.imd.site): the pinned script's hash, and a fixture with one hidden top-level note,
// one hidden reply and one visible note through the feed, a thread, the notes tab, a profile, the counts and the line.
// Offline: the pinned script runs with a fixture list file instead of the network. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { overlayWritten } from '../site/home.mjs';
import { checkPinned, pinnedScript, sandbox, readHidden, PINNED, sha256 } from '../scripts/hidelists.mjs';
import {
  addNotes, builtAnswers, settleLater, noteGroups, threadNotes, threadCount, repliesOf, likesOf, notesBy, notePeople,
  threadLine, notesPanel, threadInPlace, repliesInPlace, hiddenLine, noteRef, _hl, HIDE_LIST, SIDENOTES, ZERO_ID,
} from '../site/notes.mjs';

const ROOT = new URL('../', import.meta.url);
const SRC = readFileSync(new URL('site/hidelists.js', ROOT));
const HTML = readFileSync(new URL('site/index.html', ROOT), 'utf8');

// ---------- a small DOM, enough for the notes drawing ----------
function node(tag) {
  const el = {
    tagName: tag.toUpperCase(), attrs: {}, children: [], parentNode: null, className: '', textContent: '', style: {},
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    hasAttribute(k) { return k in this.attrs; }, removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c, ref) { c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; },
    replaceChild(nu, old) { const i = this.children.indexOf(old); if (i >= 0) { nu.parentNode = this; this.children[i] = nu; } return old; },
    replaceChildren(...k) { this.children = []; for (const c of k) this.appendChild(c); },
    addEventListener() {}, contains: () => false,
    classList: { add(c) { el.className = `${el.className} ${c}`.trim(); }, remove() {}, contains(c) { return el.className.split(/\s+/).includes(c); }, toggle() {} },
    querySelectorAll(sel) {
      const ms = String(sel).split(',').map((x) => /^\[([a-z-]+)(?:="([^"]*)")?\]$/.exec(x.trim())).filter(Boolean); const out = [];
      const walk = (n) => { for (const c of n.children || []) { if (c.attrs && ms.some((m) => (m[2] == null ? m[1] in c.attrs : c.attrs[m[1]] === m[2]))) out.push(c); walk(c); } };
      walk(this); return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  return el;
}
const doc = { createElement: node, createElementNS: (_, t) => node(t), createTextNode: (t) => ({ text: String(t), children: [] }), getElementById: () => null };
const textOf = (n) => (n.text != null ? n.text : (n.children || []).map(textOf).join(''));

// ---------- the fixture ----------
const R = (f) => JSON.parse(readFileSync(new URL(`site/${f}`, ROOT)));
const apps = overlayWritten(R('apps.json'), R('written.json'));
globalThis.appcaster = { state: { apps, media: {}, names: {}, swarmRows: [], events: [] } };
const S = `eip155:1:${SIDENOTES}`;
const w = (c) => `0x${c.repeat(40)}`;
const id = (c) => `0x${c.repeat(64)}`;
const note = (c, author, parent, kind, text, block) => ({ id: id(c), author, parent, kind, target: S, text, block, logIndex: 0, tx: `0x${c.repeat(63)}0`, time: 1_765_800_000 });
const VISIBLE = note('a', w('1'), ZERO_ID, 0, 'a visible note', 26632100);
const HIDDEN = note('b', w('2'), ZERO_ID, 0, 'hidden spam text', 26632101);
const HIDDEN_REPLY = note('c', w('3'), VISIBLE.id, 0, 'hidden reply text', 26632102);
const UNDER_HIDDEN = note('d', w('4'), HIDDEN.id, 0, 'reply to the hidden note', 26632103);
const LIKE_HIDDEN = note('e', w('3'), HIDDEN.id, 1, '', 26632104);
const ALL = [VISIBLE, HIDDEN, HIDDEN_REPLY, UNDER_HIDDEN, LIKE_HIDDEN];

// the pinned script itself, reading a fixture list file (data-lists accepts list file URLs as well as ids)
const LIST_URL = 'https://lists.example/fixture.json';
const list = { hidelists: 1, name: 'fixture', entries: [{ ref: noteRef(HIDDEN.id), action: 'hide', reason: 'spam' }, { ref: noteRef(HIDDEN_REPLY.id), action: 'hide', reason: 'spam' }] };
const asked = [];
const script = sandbox(SRC.toString('utf8'), {
  document: { currentScript: { getAttribute: (k) => ({ 'data-lists': LIST_URL, 'data-show': 'all', 'data-fallback': 'show' })[k] ?? null }, readyState: 'complete', querySelectorAll: () => [], addEventListener() {} },
  fetch: async (u) => { asked.push(String(u)); return { ok: true, status: 200, json: async () => list }; },
});
globalThis.hidelists = script;
_hl.wait = 0;

test('the pinned copy is the pinned file, and any other file stops the build', async () => {
  assert.equal(sha256(SRC), PINNED.sha256);
  assert.equal(SRC.length, 34290);
  assert.equal(PINNED.sha256, '2fadb02b047446ebe428879491d3c6fbd58869b74afd5212a8874b0d48329531');
  assert.doesNotThrow(() => checkPinned(SRC));
  const other = Buffer.from(SRC); other[100] ^= 1;
  assert.throws(() => checkPinned(other), /not the pinned 2fadb02b/);
  // a download with other bytes stops the step and leaves the kept copy as it was
  const root = mkdtempSync(path.join(tmpdir(), 'hl-'));
  writeFileSync(path.join(root, 'site-placeholder'), '');
  await import('node:fs').then((fs) => fs.mkdirSync(path.join(root, 'site')));
  const get = async () => ({ ok: true, arrayBuffer: async () => other });
  await assert.rejects(pinnedScript({ root, get }), /Nothing was built/);
  assert.equal(existsSync(path.join(root, 'site/hidelists.js')), false);
  // the right bytes are kept; when the download fails the kept copy is used only if it is the pinned one
  assert.equal(sha256(await pinnedScript({ root, get: async () => ({ ok: true, arrayBuffer: async () => SRC }) })), PINNED.sha256);
  assert.equal(sha256(await pinnedScript({ root, get: async () => { throw new Error('offline'); } })), PINNED.sha256);
  writeFileSync(path.join(root, 'site/hidelists.js'), other);
  await assert.rejects(pinnedScript({ root, get: async () => { throw new Error('offline'); } }), /not the pinned/);
});

test('the page loads the pinned copy with one tag and no script from another site', () => {
  assert.ok(HTML.includes('<script src="./hidelists.js" data-lists="b9c08bf8-dc01-4140-b2ce-554b816e095a,88b52f3c-9b7d-4310-acd2-7534595882dc" data-show="all" data-fallback="show"></script>'));
  assert.doesNotMatch(HTML, /<script[^>]+src="https?:/);
  assert.match(HTML, /wallet only for posting notes<\/p>\s*<p class="hl-foot">notes filtered by hide lists: general, trial <a class="hl-link" href="https:\/\/hidelists\.imd\.site" target="_blank"/);
});

test('the build reads the lists through the script and keeps the hidden note ids', async () => {
  const fake = { heartbeat: async (x) => (x === 'g' ? { name: 'general', hides: {} } : { name: 'trial', hides: { [noteRef(HIDDEN.id)]: 'spam', 'eip155:1:0x0000000000000000000000000000000000000001/0x01': 'spam' } }) };
  const h = await readHidden(fake, [{ id: 'g', name: 'general' }, { id: 't', name: 'trial' }]);
  assert.deepEqual(h.ids, { [HIDDEN.id]: 'spam' });
  assert.deepEqual(h.lists.map((l) => [l.name, l.read]), [['general', true], ['trial', true]]);
  const down = await readHidden({ heartbeat: async () => { throw new Error('timeout'); } }, [{ id: 'g', name: 'general' }]);
  assert.equal(down.read, false);
});

test('fixture: hidden notes are left out of the feed, threads, replies, the notes tab, profiles and every count', async () => {
  // the build knew the top-level note was hidden; the hidden reply comes from the script's background read
  builtAnswers({ read: true, ids: { [HIDDEN.id]: 'spam' } }, ALL);
  addNotes(ALL);
  assert.equal((await script.check(noteRef(HIDDEN_REPLY.id), HIDDEN_REPLY.author, HIDDEN_REPLY.block)).action, 'hide');
  assert.equal((await script.check(noteRef(VISIBLE.id), VISIBLE.author, VISIBLE.block)).action, 'show');
  assert.ok(asked.includes(LIST_URL));
  await new Promise((r) => setTimeout(r, 30));
  // a newly hidden reply waits until it is not on screen; with nothing drawn it goes at once
  settleLater();
  assert.equal(HIDE_LIST.get(HIDDEN_REPLY.id), 'spam');

  // feed and the "notes" filter: only the visible note is a row; no row for the hidden one or its reply
  assert.deepEqual(noteGroups().map((g) => g.note.id), [VISIBLE.id]);
  assert.deepEqual(noteGroups(null, true).map((g) => g.note.id), [VISIBLE.id]);
  // thread and counts: the bubble, "notes · N", "all N notes"
  assert.deepEqual(threadNotes(S).map((n) => n.id), [VISIBLE.id]);
  assert.equal(threadCount(S), 1);
  assert.equal(threadCount(S, true), 1);
  assert.deepEqual(repliesOf(VISIBLE.id), []);
  assert.deepEqual(repliesOf(HIDDEN.id), []);
  assert.equal(likesOf(HIDDEN.id).size, 0);
  // profile rows and counts
  assert.deepEqual(notesBy(HIDDEN.author).rows, []);
  assert.equal(notesBy(HIDDEN.author).events, 0);
  assert.equal(notesBy(HIDDEN_REPLY.author).events, 0); // the hidden reply, and the like on the hidden note
  assert.equal(notesBy(VISIBLE.author).rows.length, 1);
  assert.equal(notePeople().some((p) => p.addr === HIDDEN.author), false);

  // the line, in the script's own words
  assert.equal(hiddenLine([HIDDEN, HIDDEN_REPLY]), '2 notes hidden: spam');
  assert.equal(textOf(threadLine(doc, S)), '2 notes hidden: spam');

  // drawn: the notes tab, a thread under a row, the replies under a note row
  const panel = notesPanel(doc, S, 'just the app');
  const pt = textOf(panel);
  assert.match(pt, /everything · 1/); assert.match(pt, /just the app · 1/);
  assert.match(pt, /a visible note/); assert.match(pt, /2 notes hidden: spam/);
  for (const t of [pt, textOf(threadInPlace(doc, S, 'row:x')), textOf(repliesInPlace(doc, VISIBLE, 'row:note:a', () => {}))]) {
    assert.doesNotMatch(t, /hidden spam text|hidden reply text|reply to the hidden note/);
  }
  assert.match(textOf(repliesInPlace(doc, VISIBLE, 'row:note:a', () => {})), /1 note hidden: spam/);
  // no reveal, no placeholder row: no element names a hidden note
  for (const el of [panel, threadInPlace(doc, S, 'row:y')]) for (const x of [HIDDEN, HIDDEN_REPLY, UNDER_HIDDEN]) assert.equal(el.querySelector(`[data-note="${x.id}"]`), null);
});

test('a note a list newly hides stays in place while it is on screen, and goes on the next page', () => {
  const late = note('f', w('5'), ZERO_ID, 0, 'drawn, then listed', 26632105);
  builtAnswers({ read: true, ids: {} }, [late]);
  addNotes([late]);
  _hl.later.set(late.id, { action: 'hide', reason: 'spam' });
  const page = node('div'); const row = node('li'); row.setAttribute('data-key', `note:${late.id}`); page.appendChild(row);
  const before = globalThis.document; globalThis.document = page;
  try {
    settleLater();
    assert.ok(threadNotes(S).some((n) => n.id === late.id)); // on screen: kept
    settleLater(true); // a page change
    assert.ok(!threadNotes(S).some((n) => n.id === late.id));
  } finally { globalThis.document = before; }
});

test('the two review findings: the picture box stays, the scroll areas keep focus room', async () => {
  const { hideIfSlow } = await import('../site/mint-picture.mjs');
  const fig = node('figure'); fig.className = 'pic placeholder';
  hideIfSlow(fig, 5); await new Promise((r) => setTimeout(r, 30));
  assert.equal(fig.getAttribute('hidden'), null);
  const css = readFileSync(new URL('site/style.css', ROOT), 'utf8');
  assert.match(css, /\.bar \.all-notes-wrap \{ height: 40px; min-height: 40px; padding: 4px; margin: -4px -4px -4px 10px;/);
  assert.match(css, /\.tabs\.view-tabs \{ padding: 4px; margin: -4px -4px 8px;/);
});
