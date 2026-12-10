// Revision findings, eighth pass: the wish once, Paper Route's sender, live swarm result pictures,
// maker credit only from a matched explorer job, paged explorer jobs, people rows. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten, resultPic } from '../site/home.mjs';
import { groupFeed, splitWish, partsText } from '../site/feed.mjs';
import { addSenders, addResults, withSenders, actorAddr } from '../site/actors.mjs';
import { liveResultPicture } from '../site/live.mjs';
import { makerOf } from '../site/views.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
const apps = overlayWritten(R('apps.json'), R('written.json'));
const { events } = R('events.json');
const PAPER = '0xfa530b7f1557f944b7f028d0a0cc0505ece84b61';
const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
const SENDER = '0x48e4e74fe1d0c14404ceb57b9fec5b21329c6ec9';
const ISSUE47 = '0xa1df9ab8c253b013cfee8378eac42daf281bf0976854ce2385e1c9181d8645e2';
addSenders(R('senders.json'));

test('a wish splits after the sentence: the wish once, a colon inside it stays in it', () => {
  const w = { wallet: '0x' + '1'.repeat(40) }; const app = { app: '0x' + '2'.repeat(40), name: 'changeme' };
  const a = splitWish([w, ' made a wish on ', app, ': ', 'add dolphins swimming']);
  assert.deepEqual(a.parts, [w, ' made a wish on ', app]);
  assert.equal(a.text, 'add dolphins swimming');
  const b = splitWish([w, ' made a wish on ', app, ': ', 'start fresh: a new page']);
  assert.equal(b.text, 'start fresh: a new page');
  assert.deepEqual(b.parts, [w, ' made a wish on ', app]);
  assert.equal(splitWish([w, ' made a wish on ', app]), null);
});

test('Paper Route: multicall3 is never the deliverer; the sender is, and is the row\'s person', () => {
  const evs = events.filter((e) => e.tx === ISSUE47);
  assert.ok(evs.length);
  const del = evs.find((e) => e.event === 'Delivered');
  assert.equal(actorAddr(del, apps), MULTICALL);
  const fixed = withSenders(evs, apps);
  assert.equal(fixed.find((e) => e.event === 'Delivered').person, SENDER);
  const [g] = groupFeed(fixed.map((e) => ({ ...e, kind: 'event' })), apps).filter((x) => x.kind === 'tx');
  const text = partsText(g.parts, null);
  assert.doesNotMatch(text, /0xca11/);
  assert.equal(g.actor, SENDER);
  assert.match(text, /^0x48e4…6ec9 delivered issue 48 of Paper Route to /); // issue id 47 is printed "Issue #48" on its token
});

test('several deliveries in one transaction: one sentence, "and N more"', () => {
  const sub = (n) => '0x' + String(n).repeat(40);
  const tx = '0x' + 'ab'.repeat(32);
  addSenders({ contracts: [MULTICALL], senders: { [tx]: SENDER } });
  const evs = [1, 2, 3, 4].map((n) => ({ kind: 'event', app: PAPER, block: 1, logIndex: n, tx, time: 1, event: 'Delivered',
    args: { issueId: '48', subscriber: sub(n + 4), deliverer: MULTICALL }, person: sub(n + 4) }));
  const [g] = groupFeed(withSenders(evs, apps), apps);
  assert.equal(partsText(g.parts, null), `0x48e4…6ec9 delivered issue 49 of Paper Route to 0x5555…5555 and 3 more`);
});

test('a live delivery\'s result picture: the first image file next to result.json', () => {
  const cid = 'bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu';
  const r = liveResultPicture({ state: 'completed', files: [{ path: 'notes.md', mediaType: 'text/markdown' }, { path: 'artifacts/print.png', mediaType: 'image/png' }] }, { cid, path: 'result.json' });
  assert.equal(r.src, `https://imd-ipfs.xyz/ipfs/${cid}/artifacts/print.png`);
  assert.equal(liveResultPicture({ state: 'failed', files: [] }, { cid, path: 'result.json' }), null);
  assert.equal(liveResultPicture({ files: [{ path: '../x.png', mediaType: 'image/png' }] }, { cid, path: 'result.json' }), null);
  const tx = '0xa4997fa1ef6b1b788936ef144dda37d83de6e430b187175bcd41d6972b2b83d4';
  assert.equal(resultPic(tx), null);
  addResults({ [tx]: r });
  assert.equal(resultPic(tx).src, r.src);
});

test('maker credit only from a matched explorer job', () => {
  assert.equal(makerOf({ name: 'changeme' }), null);
  assert.equal(makerOf({ name: 'fivewords', maker: '0xb9aae5df8205c0393e58782cd437bdeb94f1421d' }), null);
  assert.equal(makerOf({ name: 'Paper Route', madeBy: '0xfe35e15be885750d9b2363cbb6abdd57ac9c4c40' }), '0xfe35e15be885750d9b2363cbb6abdd57ac9c4c40');
});

test('explorer jobs are read through every page', () => {
  const m = R('jobs.json'); // jobs per wallet moved out of the bundled makers.json
  assert.ok(m.wallets['0x887b86b6b6957f7bbea88b8cefd392f39236a88c'].length >= 41);
  assert.ok(Object.values(m.wallets).some((j) => j.length > 25));
});

test('people rows: no chip ellipsis, no one-line override for top users, a size container', () => {
  assert.doesNotMatch(css, /\.chip-name \{[^}]*text-overflow: ellipsis/);
  assert.doesNotMatch(css, /\.people-sm \.chips-app \{ display: none/);
  assert.doesNotMatch(css, /\.people-sm \.person \{[^}]*grid-template-areas/);
  assert.match(css, /\.people \{[^}]*container-type: inline-size/);
  assert.match(css, /@container \(max-width: 560px\)/);
});
