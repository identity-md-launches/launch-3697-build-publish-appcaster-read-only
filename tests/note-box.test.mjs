// The note box at the top of the feed, posts, and choosing what a row's note is about.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten } from '../site/home.mjs';
import {
  addNotes, sendPost, noteShows, noteGroups, notesBy, threadNotes, isPost, aimedAtOther, replyTarget, writeTarget,
  rowChoices, rowSubject, boxLabel, aboutSearch, countable, _hl, ZERO_ID, SIDENOTES,
} from '../site/notes.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(read('apps.json'), read('written.json'));
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const ME = `0x${'4'.repeat(40)}`;
const OTHER = `0x${'5'.repeat(40)}`;
const DAY15 = [
  { app: SV, block: 26639111, logIndex: 501, tx: `0x${'b1'.repeat(32)}`, time: 1797378707, event: 'Taken', args: { day: '15', wallet: ME, tokenId: '109' }, person: ME, tokenId: '109' },
  { app: SV, block: 26639044, logIndex: 752, tx: `0x${'b2'.repeat(32)}`, time: 1797377903, event: 'DoorDelivered', args: { day: '15', requestId: `0x${'3'.repeat(64)}`, uri: 'ipfs://x/result.json' }, person: SV, tokenId: null },
];
globalThis.appcaster = { state: { apps, media: {}, names: {}, swarmRows: [], events: DAY15 } };

let n = 0;
const note = (author, target, parent = ZERO_ID, kind = 0) => { n++; return { id: `0x${String(n).padStart(64, 'c')}`, author, parent, kind, target, text: `text ${n}`, block: 30000000 + n, logIndex: 0, tx: `0x${String(n).padStart(64, 'd')}`, time: 1 }; };
// the notes here are not on any hide list: every one is answered "show"
const shown = (...ns) => { for (const x of ns) _hl.answers.set(x.id, { action: 'show', reason: '' }); addNotes(ns); return ns; };

/** The calldata's target string: post(text, target, parent, kind) with the target's offset in word 1. */
function targetOf(data) {
  const d = data.slice(10); const off = parseInt(d.slice(64, 128), 16) * 2;
  const len = parseInt(d.slice(off, off + 64), 16);
  return Buffer.from(d.slice(off + 64, off + 64 + len * 2), 'hex').toString('utf8');
}
/** A wallet that answers with `from` and refuses the transaction after it was asked (nothing goes to a node). */
function wallet(from) {
  const asked = []; let data = null;
  const win = { ethereum: { request: async ({ method, params }) => {
    asked.push(method);
    if (method === 'eth_requestAccounts') return [from];
    if (method === 'eth_chainId') return '0x1';
    if (method === 'eth_sendTransaction') { data = params[0]; const e = new Error('refused'); e.code = 4001; throw e; }
    throw new Error(`unexpected ${method}`);
  } } };
  return { win, asked, tx: () => data };
}

test('posting with nothing picked writes the poster\'s own address as target, read when the wallet answers', async () => {
  const w = wallet(ME.toUpperCase().replace('0X', '0x'));
  await assert.rejects(sendPost(w.win, { text: 'hello', target: null, self: true }, () => {}), (e) => e.code === 4001);
  assert.deepEqual(w.asked, ['eth_requestAccounts', 'eth_chainId', 'eth_sendTransaction']);
  assert.equal(w.tx().to, SIDENOTES); assert.equal(w.tx().value, '0x0');
  assert.equal(targetOf(w.tx().data), `eip155:1:${ME}`);
});

test('a pick writes that app or that site', async () => {
  for (const target of [`eip155:1:${SV}`, 'https://sidenotes.imd.site']) {
    const w = wallet(ME);
    await assert.rejects(sendPost(w.win, { text: 'about it', target }, () => {}), (e) => e.code === 4001);
    assert.equal(targetOf(w.tx().data), target);
  }
  // the chooser finds apps by the names the header search knows
  const found = aboutSearch('swarmvent');
  assert.ok(found.some(([t]) => t === `eip155:1:${SV}`), JSON.stringify(found));
});

test('appcaster never writes a note aimed at another wallet', async () => {
  assert.equal(writeTarget(`eip155:1:${OTHER}`), null);
  const w = wallet(ME);
  await assert.rejects(sendPost(w.win, { text: 'pinned on you', target: `eip155:1:${OTHER}` }, () => {}), /only/);
  assert.deepEqual(w.asked, []);
});

test('a post shows in the feed and on its author\'s profile; a note aimed at another wallet is drawn nowhere', () => {
  const [post] = shown(note(ME, `eip155:1:${ME}`));
  const [aimed] = shown(note(OTHER, `eip155:1:${ME}`));
  const [reply] = shown(note(OTHER, `eip155:1:${ME}`, post.id));
  assert.ok(isPost(post)); assert.ok(!isPost(aimed));
  assert.ok(noteShows(post)); assert.ok(noteShows(reply), 'a reply in a post\'s thread shows');
  assert.ok(aimedAtOther(aimed)); assert.ok(!noteShows(aimed)); assert.ok(!countable(aimed));
  const feed = noteGroups().map((g) => g.note.id);
  assert.ok(feed.includes(post.id)); assert.ok(!feed.includes(aimed.id));
  const mine = notesBy(ME);
  assert.deepEqual(mine.posts.map((g) => g.note.id), [post.id]);
  assert.ok(!mine.rows.some((g) => g.note.id === aimed.id));
  assert.ok(!notesBy(OTHER).rows.some((g) => g.note.id === aimed.id), 'not on the aimer\'s profile either');
  assert.ok(!threadNotes(`eip155:1:${ME}`).some((x) => x.id === aimed.id));
  // a reply to a post keeps the post's target
  assert.equal(replyTarget(post), `eip155:1:${ME}`);
});

test('a swarm row with a token writes to the token by default; the job is the chooser\'s second option', () => {
  const g = { kind: 'tx', who: 'swarm', tx: DAY15[1].tx, app: SV, events: [DAY15[1]], mints: [] };
  // the job is known from the result picture's table in the real feed; here the row is a site row with both
  const it = { kind: 'swarmrow', app: SV, job: '8342fefe-fed5-47b9-a6e0-f72ede7e181e' };
  const c = rowChoices(it, apps);
  assert.equal(c.thing, `eip155:1:${SV}`); assert.equal(c.job, 'imd:job:8342fefe-fed5-47b9-a6e0-f72ede7e181e');
  // the painted door: its thing is the door's token (door 15, token 109), named "door 15 of Swarmvent Calendar"
  assert.equal(rowChoices(g, apps).thing, `eip155:1:${SV}/109`);
  assert.equal(rowSubject(g, apps), `eip155:1:${SV}/109`);
  assert.equal(boxLabel(`eip155:1:${SV}/109`), 'add a note on door 15 of Swarmvent Calendar');
  assert.match(boxLabel('imd:job:8342fefe-fed5-47b9-a6e0-f72ede7e181e'), /^add a note on this swarm job: \S/);
  assert.doesNotMatch(boxLabel('imd:job:00000000-0000-0000-0000-000000000000'), /a swarm job$/);
});
