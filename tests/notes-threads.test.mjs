// Where a sidenote belongs and what a new one is written to: transactions, deliveries, sites, labels, and the wallet request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, overlayWritten, setSwarm, captureFocus, restoreFocus } from '../site/home.mjs';
import { groupFeed } from '../site/feed.mjs';
import { addNotes, inScope, parentsOf, rowSubject, rowChoices, sendPost, setOwners, thingWords, threadCount, threadNotes, writeTarget, ZERO_ID, SIDENOTES } from '../site/notes.mjs';
import { completedUri, jobOfResult, readJobOf } from '../site/deliveries.mjs';
import { ownersData } from '../scripts/split.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(read('apps.json'), read('written.json'));
const events = read('events.json').events;
const deliveries = read('deliveries.json');
setSwarm(read('swarm.json'));
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const app = `eip155:1:${SV}`;
const TAKEN = '0x69ba5df0a6ae6c19477c4b55ca8abd82389ef01732b9c9074b3c22ac7a1ed1d7';
const DOOR13 = '0x9744960a819657de3a694d323e86362c85b280ccb273172808e9562eef37bb38';
const JOB13 = '8342fefe-fed5-47b9-a6e0-f72ede7e181e';
const txNote = `eip155:1:tx:${TAKEN}`;
globalThis.appcaster = { state: { apps, media: {}, names: {}, swarmRows: [], events: events.filter((e) => e.tx === TAKEN || e.tx === DOOR13) } };
const src = read('sites.json');
setOwners(ownersData({ src, apps, jobsBy: {}, deliveries, events: [] }));
let n = 0;
const note = (target, parent = ZERO_ID, kind = 0) => { n++; return { id: `0x${String(n).padStart(64, 'a')}`, author: `0x${'2'.repeat(40)}`, parent, kind, target, text: 'x', block: n, logIndex: 0, tx: `0x${String(n).padStart(64, '0')}`, time: 1 }; };

test('a note about a transaction is in the thread of the token it carries and of its app, labelled with its sentence', () => {
  const t = note(txNote); addNotes([t]);
  assert.deepEqual(parentsOf(txNote), [`${app}/103`, app]);
  assert.equal(threadCount(`${app}/103`), 1);
  assert.equal(threadCount(app), 1);
  assert.equal(threadCount(`${app}/99`), 0);
  assert.match(thingWords(txNote, false), /^a transaction: 0x887b\S+ opened door 14 of Swarmvent Calendar and took its picture$/);
});
test('a new note is never written to a transaction; its reply still follows the note it answers', async () => {
  assert.equal(writeTarget(txNote), `${app}/103`);
  assert.equal(writeTarget(`eip155:1:tx:${DOOR13}`), `imd:job:${JOB13}`);
  assert.equal(writeTarget(`eip155:1:tx:0x${'9'.repeat(64)}`), null);
  const asked = []; const win = { ethereum: { request: async ({ method }) => { asked.push(method); throw new Error('asked'); } } };
  await assert.rejects(sendPost(win, { text: 'x', target: txNote }, () => {}), /never|only/);
  assert.deepEqual(asked, []);
  const t = threadNotes(txNote)[0];
  addNotes([note(writeTarget(txNote), t.id)]);
  assert.equal(threadCount(txNote), 2);
});
test('a delivery row writes to the thing it is about by default; the job it delivered is its second choice', () => {
  const g = groupFeed(buildFeed(apps, globalThis.appcaster.state.events), apps).find((x) => x.tx === DOOR13);
  assert.equal(g.who, 'swarm');
  // no token of door 13 is loaded here: the thing is the app (a token such as a door, else an app, else a site)
  assert.deepEqual(rowChoices(g, apps), { thing: app, job: `imd:job:${JOB13}` });
  assert.equal(rowSubject(g, apps), app);
  assert.deepEqual(rowChoices({ kind: 'swarmrow', job: JOB13, orderer: SV }, apps), { thing: app, job: `imd:job:${JOB13}` });
  // every door the swarm painted has its job (a gateway that is down only leaves out the newest)
  const doors = events.filter((e) => e.event === 'DoorDelivered').map((e) => deliveries[e.tx]).filter(Boolean);
  assert.ok(doors.length >= 13); assert.equal(new Set(doors).size, doors.length);
});
test('sites and jobs sit under their app with no feed row loaded', () => {
  assert.ok(inScope('https://sidenotes.imd.site', `eip155:1:${SIDENOTES}`));
  assert.ok(inScope(`imd:job:${JOB13}`, app));
  for (const s of src.linked) for (const v of s.versions || []) assert.ok(inScope(`imd:job:${v.job}`, `https://${s.host}`), s.host);
  const before = threadCount(`eip155:1:${SIDENOTES}`);
  addNotes([note('https://sidenotes.imd.site')]);
  assert.equal(threadCount(`eip155:1:${SIDENOTES}`), before + 1);
});
test('a token is named once: its door, else its number', () => {
  assert.equal(thingWords(`${app}/55`, false), '#55');
  assert.equal(thingWords(`${app}/103`, false), 'door 14');
  assert.equal(thingWords(`${app}/103`, true), 'door 14 of Swarmvent Calendar');
  globalThis.appcaster.state.media = { [`mint:${SV}:99`]: { text: 'Swarmvent Calendar door 14 #99\nmore' } };
  assert.equal(thingWords(`${app}/99`, false), 'door 14');
});
test('a delivery names its job: a result, an oracle attestation, a failed question', async () => {
  const id = '528ac654-449a-4bfe-b90b-d6793b08b21f';
  assert.equal(jobOfResult({ jobId: id }), id);
  assert.equal(jobOfResult({ message: { panelJobId: `0x${id.replace(/-/g, '')}${'0'.repeat(32)}` } }), id);
  const cid = `b${'a'.repeat(58)}`; const asked = [];
  const f = async (u) => { asked.push(u); return { ok: true, json: async () => (/oracle/.test(u) ? { jobId: id } : { oracleRequestId: id }) }; };
  assert.equal(await readJobOf(`ipfs://${cid}/result.json`, f), id);
  assert.equal(asked[1], `https://api.imd.fun/oracle/requests/${id}`);
  assert.equal(await readJobOf('https://example.com/x', f), null);
  const w = (x) => BigInt(x).toString(16).padStart(64, '0'); const u = Buffer.from('ipfs://x/r').toString('hex').padEnd(64, '0');
  assert.equal(completedUri(`0x${w(0)}${w(5)}${w(128)}${w(1)}${w(10)}${u}`), 'ipfs://x/r');
});
test('a redraw gives a text box its focus and selection back', () => {
  const make = () => ({ tagName: 'TEXTAREA', id: 'nb-1', className: 'note-input', textContent: '', selectionStart: 2, selectionEnd: 4, selectionDirection: 'none', scrollTop: 0, getAttribute: () => null, closest: () => null,
    focus() { doc.activeElement = this; }, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; } });
  const doc = { activeElement: null }; const old = make(); const next = { ...make(), selectionStart: 0, selectionEnd: 0 };
  doc.activeElement = old;
  const root = { ownerDocument: doc, contains: (x) => x === old };
  const was = captureFocus(root); doc.activeElement = {}; root.contains = () => false;
  assert.equal(restoreFocus(root, was, { querySelectorAll: (s) => (s === 'textarea' ? [next] : []) }), next);
  assert.deepEqual([next.selectionStart, next.selectionEnd], [2, 4]);
  assert.equal(doc.activeElement, next);
});
