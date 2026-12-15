// One "this week" count, the strip, the lists and the rows that wait (site/home.mjs, site/views.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setWeek, weekCounts, weekPeople, withHolds, visibleEvents, listedGroups, HOME_FILTERS, appName } from '../site/home.mjs';
import { rankPeople, appRows, appData, ctx } from '../site/views.mjs';
import { cutTitle, swarmRowText, templateParts } from '../site/feed.mjs';
import { fresh, snapshotLine, FRESH_STEPS } from '../scripts/fresh.mjs';

const A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'; const T = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const W = '0x1111111111111111111111111111111111111111'; const V = '0x2222222222222222222222222222222222222222';
const now = 1800000000;
const apps = { [A]: { name: 'ImdPicksEscrow', launchNumber: 1, siteUrl: 'https://a.example' }, [T]: { name: 'IMDuelToken', launchNumber: 2 } };
const live = (who, i) => ({ app: A, contract: A, event: 'Made', args: {}, person: who, block: 900 + i, logIndex: i, time: now - 60, tx: '0x' + String(i).repeat(64).slice(0, 64) });

test('home, people, app page and apps page read the same week: snapshot rows and live events', () => {
  setWeek({ a: [W, A], r: [[now - 1000, 0, 1, 1, 0], [now - 2000, 0, 1, 1, 1], [now - 8 * 86400, 0, 1, 1, 0]] });
  const state = { apps, events: [live(W, 1), live(V, 2)], snapTo: 800, now };
  assert.equal(weekCounts(state)[A], 4);
  assert.deepEqual(weekPeople(state).map((r) => [r.addr, r.count]), [[W, 3], [V, 1]]);
  assert.deepEqual(rankPeople(state, 'week').map((r) => r.count), [3, 1]);
  assert.equal(appRows(ctx(state)).find((r) => r.addr === A).recent, 4);
  assert.equal(appData({ ...state, pre: { app: { [A]: { stats: { events: 9, mints: 0, people: 2, week: 1 } } } } }, A).week, 4);
  setWeek(null);
});

test('a lone token is not listed; IMD is written in capitals; "new apps" is no filter', () => {
  assert.deepEqual(listedGroups(apps).map((g) => g.lead), [A]);
  assert.equal(appName(apps, A), 'IMD Picks Escrow');
  assert.ok(!HOME_FILTERS.some((f) => f.key === 'apps'));
});

test('placeholder rows stand above the list, then one line where older rows are missing', () => {
  const list = [{ key: 'n', time: 200 }, { key: 'o', time: 100 }];
  assert.deepEqual(withHolds(list, 'head').map((g) => g.kind || g.key), ['hold', 'hold', 'hold', 'hold', 'hold', 'n', 'o']);
  assert.deepEqual(withHolds(list, 'gap', 'reading the last 6 days…', 150).map((g) => g.text || g.key), ['n', 'reading the last 6 days…', 'o']);
  assert.equal(withHolds(list, null), list);
});

test('skipped issues are no rows; a helper contract is never the actor', () => {
  assert.equal(visibleEvents([{ app: A, event: 'Skipped', args: { issueId: '5', subscriber: W } }]).length, 0);
  const helper = '0xca11bde05977b3631167028862be2a173976ca11';
  const p = templateParts('{deliverer} delivered issue {issueId}', { app: A, event: 'D', tx: '0x1', args: { deliverer: helper, issueId: '53' }, via: helper, person: W }, apps);
  assert.deepEqual(p[0], { wallet: W });
});

test('job titles: whole words, 32 characters in a row and 80 on the site page, no web address, one short whole title on an update row', () => {
  assert.equal(cutTitle('Finish and publish the existing IMD Christmas Tree'), 'Finish and publish the existing…');
  assert.equal(cutTitle('Update https://christmastree.imd.site/ today'), 'Update today');
  assert.equal(cutTitle('https://christmastree.imd.site/'), '');
  assert.equal(cutTitle('ImdChristmasTreeV3OperatorReadiness'), '');
  assert.equal(cutTitle('0x49c95a6ee32e9c0dc7a353c078e6158304bbce9f'), '');
  assert.ok(cutTitle('word '.repeat(40), 80).length <= 81);
  const r = { k: 'upd', n: 5, t: now - 60, jt: ['a fix pass. more', 'a feed pass', 'a hosting fix', 'one', 'two'] };
  // several jobs in a day: no titles; one job: its title only when under 40 characters and whole
  assert.equal(swarmRowText(r, now).text, ' was updated 5 times');
  assert.equal(swarmRowText({ k: 'upd', n: 1, t: now - 60, jt: ['a fix pass. more'] }, now).text, ' was updated: a fix pass');
  assert.equal(swarmRowText({ k: 'upd', n: 1, t: now - 60, jt: ['a pass on the live site at freshness and the feed'] }, now).text, ' was updated');
});

test('a build that cannot read the chain stops and says so', async () => {
  await assert.rejects(fresh({ run: () => 1 }), /could not read the chain.*nothing was built/s);
  assert.equal(FRESH_STEPS[0], 'snapshot');
  assert.match(snapshotLine({ toBlock: 5, toTime: 1796700000 }), /block 5, 2026-12-08 \d\d:\d\d UTC/);
});
