// 17 dec pass: the catch-up ends only on real scrolling, a thread opening or typing; "N new · show" counts only rows that
// would be added; a collected piece loads without its raw id; sites read at every build; new apps read live.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settleWatch, opensThread, OWN_SCROLL, catchUp, splitFresh, newRowCount, groupMembers } from '../site/home.mjs';
import { liveAppEntries, liveFoundText, withLiveApps, LIVE_MAX } from '../site/live-apps.mjs';
import { checkSitesFresh } from '../scripts/sites-step.mjs';
const read = (f) => readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8');

test('wheeling up at the top of the page (scrollY unchanged) keeps the first catch-up open; a real scroll ends it', () => {
  const win = { scrollY: 0 }; let ended = 0;
  const w = settleWatch(win, () => { ended++; });
  w.scrolled(); // a scroll event with no change (wheel at the top, rubber band)
  assert.equal(ended, 0);
  OWN_SCROLL.y += 120; win.scrollY = 120; w.scrolled(); // the page's own scrolling (keeping a row in place)
  assert.equal(ended, 0);
  win.scrollY = 400; w.scrolled();
  assert.equal(ended, 1);
});

test('clicking the already-chosen "everything" chip does not end the catch-up; opening a thread does', () => {
  const el = (attrs) => ({ closest: (sel) => (sel.startsWith('button[aria-expanded="false"]') && attrs['aria-expanded'] === 'false' && attrs['data-focus'] ? { getAttribute: (k) => attrs[k] } : null) });
  assert.equal(opensThread(el({ 'aria-pressed': 'true', 'data-filter': 'all' })), false, 'a filter chip');
  assert.equal(opensThread(el({ 'aria-expanded': 'false', 'data-focus': 'feed:new' })), false);
  assert.equal(opensThread(el({ 'aria-expanded': 'false', 'data-focus': 'tx:0xab:notes' })), true, 'a row bubble');
  assert.equal(opensThread(el({ 'aria-expanded': 'false', 'data-focus': 'note:12:replies' })), true, 'replies');
  assert.equal(opensThread(el({ 'aria-expanded': 'true', 'data-focus': 'tx:0xab:notes' })), false, 'closing');
  const c = catchUp(); c.open(); c.answer('chain');
  assert.equal(c.open(), true, 'still open after a press that moved nothing');
  const src = read('home.mjs');
  assert.doesNotMatch(src, /\['wheel', 'touchmove', 'hashchange'\]/);
  assert.match(src, /addEventListener\?\.\('scroll', settle\.scrolled/);
});

const ev = (tx, block, extra = {}) => ({ kind: 'event', tx, block, time: block, logIndex: 0, app: '0x' + 'a'.repeat(40), ...extra });
test('an event that folds into a row already on the page joins it quietly and never counts', () => {
  const cut = { block: 100, time: 100 };
  // the same transaction: one shown event (block 90) and a later log of it read live (same tx, so one row)
  const shownEv = ev('0x' + '1'.repeat(64), 90);
  const late = { ...ev('0x' + '1'.repeat(64), 101), id: 'late-1' };
  const s = splitFresh([late, shownEv], cut, {});
  assert.ok(s.items.includes(late), 'folded in now');
  assert.equal(s.waiting.length, 0);
  const shownRows = [{ kind: 'tx', tx: shownEv.tx, sources: [shownEv] }];
  const full = [{ kind: 'tx', tx: shownEv.tx, sources: [late, shownEv] }];
  assert.equal(newRowCount(shownRows, full), 0, 'pressing "show" would add nothing: no bar');
});
test('"2 new · show" only when two rows would appear', () => {
  const a = ev('0x' + '2'.repeat(64), 50); const b = ev('0x' + '3'.repeat(64), 120); const c = ev('0x' + '4'.repeat(64), 121);
  const shownRows = [{ kind: 'tx', tx: a.tx, sources: [a] }];
  const full = [{ kind: 'tx', tx: c.tx, sources: [c] }, { kind: 'tx', tx: b.tx, sources: [b] }, { kind: 'tx', tx: a.tx, sources: [a] }];
  assert.equal(newRowCount(shownRows, full), 2);
  assert.deepEqual(groupMembers({ sources: [a], rows: [{ sources: [b] }] }), [a, b]);
  assert.match(read('home.mjs'), /acceptActs\?\.\(\)/, 'likes and hides change counts in place');
});

test('a collected piece while loading: an empty tile of its size, no "#56", then its name', () => {
  const src = read('views-profile.mjs');
  assert.match(src, /let loading = Boolean\(p\.late && !w && loader/);
  assert.match(src, /loading \? '' : p\.name\)/);
  assert.match(src, /frame\.replaceChildren\(loading && !w \? '' :/);
});

test('new apps found live: newer than the build, same kinds and chain, live, at most 20, never twice', () => {
  const apps = { ['0x' + 'b'.repeat(40)]: { name: 'Sidenotes', launchNumber: 3737, kind: 'evm_contracts' } };
  const art = (n) => ({ name: `Thing${n}`, address: '0x' + String(n).padStart(40, '0'), txHash: '0x' + 'c'.repeat(64), blockNumber: 27000000 + n });
  const L = [
    { launchNumber: 3800, kind: 'evm_contracts', status: 'live', chainId: 1, sourceRepoUrl: 'https://github.com/x/launch-3800', artifacts: [art(1)], updatedAt: '2026-12-17T10:00:00Z' },
    { launchNumber: 3801, kind: 'custom_token', status: 'live', chainId: 1, artifacts: [art(2)] },
    { launchNumber: 3802, kind: 'evm_contracts', status: 'live', chainId: 11155111, artifacts: [art(3)] },
    { launchNumber: 3803, kind: 'evm_contracts', status: 'pending', chainId: 1, artifacts: [art(4)] },
    { launchNumber: 3700, kind: 'evm_contracts', status: 'live', chainId: 1, artifacts: [art(5)] },
    { launchNumber: 3804, kind: 'evm_contracts', status: 'live', chainId: 1, artifacts: [{ ...art(6), address: '0x' + 'b'.repeat(40) }] },
  ];
  const r = liveAppEntries(L, apps);
  assert.equal(r.launches, 1);
  const e = r.apps['0x' + '1'.padStart(40, '0')];
  assert.equal(e.name, 'Thing1'); assert.equal(e.launchNumber, 3800); assert.equal(e.description, null); assert.equal(e.maker, null);
  assert.equal(e.sourceRepoUrl, 'https://github.com/x/launch-3800');
  const many = Array.from({ length: 30 }, (_, i) => ({ launchNumber: 3900 + i, kind: 'evm_contracts', status: 'live', chainId: 1, artifacts: [art(100 + i)] }));
  assert.equal(liveAppEntries(many, apps).launches, LIVE_MAX);
  assert.equal(liveFoundText(1, 2), 'apps and sites found since the last build: 3');
  assert.equal(liveFoundText(0, 0), null);
  assert.equal(withLiveApps(apps), apps, 'nothing found: the apps object stays');
});

test('the build stops when the site read is older than the chain snapshot', () => {
  assert.throws(() => checkSitesFresh({ readAt: '2026-12-14T22:17:00Z' }, { toBlock: 26651548, toTime: Date.parse('2026-12-17T17:26:00Z') / 1000 }), /older than the chain snapshot/);
  assert.ok(checkSitesFresh({ readAt: '2026-12-17T18:00:00Z', readBlock: 26651548 }, { toBlock: 26651548, toTime: Date.parse('2026-12-17T17:26:00Z') / 1000 }));
  assert.throws(() => checkSitesFresh({}, { toBlock: 1, toTime: 1 }), /no read time/);
});
