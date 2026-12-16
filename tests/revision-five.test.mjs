// The fifth review's findings: wallet targets written bare, a visitor's own post under a later hide answer, the
// chooser's search by target, swarm rows naming their app first, and a delivery job's title.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten } from '../site/home.mjs';
import { addNotes, noteShows, notesBy, isPost, aimedAtOther, countable, aboutSearch, rowChoices, boxLabel, setOwners, settleLater, jobSubject, _hl, _mine, ZERO_ID } from '../site/notes.mjs';
import { loadSites } from '../site/sites-store.mjs';
import { headOf } from '../scripts/delivery-titles.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(read('apps.json'), read('written.json'));
globalThis.appcaster = { state: { apps, media: {}, names: {}, swarmRows: [], events: [] } };
const ME = `0x${'4'.repeat(40)}`; const FIVE = `0x${'5'.repeat(40)}`;
let n = 0;
const note = (author, target) => { n++; return { id: `0x${String(n).padStart(64, 'a')}`, author, parent: ZERO_ID, kind: 0, target, text: `t${n}`, block: 31000000 + n, logIndex: 0, tx: `0x${String(n).padStart(64, 'b')}`, time: 1 }; };

test('a note aimed at another wallet is never shown, whether the address is written bare or as eip155:1:', () => {
  const bare = note(FIVE, ME); const pre = note(FIVE, `eip155:1:${ME}`); const self = note(FIVE, FIVE);
  for (const x of [bare, pre, self]) _hl.answers.set(x.id, { action: 'show', reason: '' });
  addNotes([bare, pre, self]);
  for (const x of [bare, pre]) { assert.equal(aimedAtOther(x), true); assert.equal(noteShows(x), false); assert.equal(countable(x), false); }
  // a bare address that is its own author is that wallet's post, as the chain-prefixed form is
  assert.equal(isPost(self), true); assert.equal(noteShows(self), true);
  const by = notesBy(FIVE);
  assert.deepEqual(by.posts.map((g) => g.note.id), [self.id]);
  assert.equal(by.rows.some((g) => g.note.id === bare.id || g.note.id === pre.id), false);
});

test('a post made in this visit shows at once, and leaves on the next draw once a list answers "hide" for it', async () => {
  const mine = note(ME, `eip155:1:${ME}`);
  _mine.add(mine.id);
  // its row is on screen, as it is after "posted · view transaction"
  globalThis.document = { querySelector: (sel) => (String(sel).includes(mine.id) ? {} : null) };
  globalThis.hidelists = { check: () => ({ action: 'hide', reason: 'spam' }), line: () => '' };
  _hl.wait = 0;
  addNotes([mine]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(noteShows(mine), true, 'the first answer waits: the row is not pulled from under its author');
  assert.equal(_hl.later.get(mine.id)?.action, 'hide');
  settleLater(true); // the next explicit draw (a filter, a tab, a page)
  assert.equal(noteShows(mine), false);
  delete globalThis.hidelists; delete globalThis.document;
});

test('the chooser searches by target: an app and a site of the same name are both offered', async () => {
  const [app] = aboutSearch('forecast bounty');
  assert.ok(app && /^eip155:1:0x/.test(app[0]));
  await loadSites(async () => ({ ok: true, json: async () => ({ sites: [{ host: 'forecast-bounty-make-your-number.sites.imd.fun', name: app[1] }] }) }));
  const got = aboutSearch('forecast bounty').map((x) => x[0]);
  assert.ok(got.includes(app[0]));
  assert.ok(got.includes('https://forecast-bounty-make-your-number.sites.imd.fun'));
  assert.equal(new Set(got).size, got.length);
});

test('a swarm row about an app\'s site writes to the app; a site of its own to the site; the job stays the second option', () => {
  const app = '0xfe324945bf6dd21f293cfadeabf2515a76874055'; const job = '303dfad5-73d8-40ac-8684-9e28084d206e';
  const both = rowChoices({ kind: 'swarmrow', k: 'upd', host: 'christmastree.imd.site', app, job }, { [app]: { name: 'IMD Christmas Tree V3' } });
  assert.deepEqual(both, { thing: `eip155:1:${app}`, job: `imd:job:${job}` });
  assert.equal(rowChoices({ kind: 'swarmrow', k: 'upd', host: 'x.imd.site', job }, {}).thing, 'https://x.imd.site');
});

test('a delivery job is labelled by its own title', () => {
  assert.equal(headOf('Swarmvent Calendar, door 15 of 24: make one image for an advent calendar. Main theme'), 'Swarmvent Calendar, door 15 of 24');
  assert.equal(headOf('Paint a tree. Then more'), 'Paint a tree');
  const id = 'bcd31b04-ca3e-4976-86e6-5288c4e1e6f8';
  setOwners({ jobs: { [id]: ['0xa6c835f3791bea91820267155e1291b752128376', 'Swarmvent Calendar, door 15 of 24'] } });
  assert.equal(boxLabel(jobSubject(id)), 'add a note on this swarm job: Swarmvent Calendar, door 15 of 24');
});
