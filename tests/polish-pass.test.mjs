// The fix and polish pass: launch times, the same hiding in every filter, received copies, no "time unknown".
import test from 'node:test';
import assert from 'node:assert/strict';
import { timeText, filterFeed, receivedSet } from '../site/home.mjs';
import { unmatched, untimed } from '../scripts/launches.mjs';
import { PERIODS, periodWords } from '../site/views.mjs';

test('no "time unknown": an unread time is left out', () => {
  assert.equal(timeText(null), '');
  assert.equal(timeText(undefined), '');
});

test('launches: an app with a deploy block and no time is read; a launch after the last read with no maker is looked up', () => {
  const apps = { '0x1': { launchNumber: 3737, launchBlock: 26631398, launchTime: null }, '0x2': { launchNumber: 3716, launchBlock: 26599026, launchTime: 1796896427 } };
  assert.deepEqual(untimed(apps), [26631398]);
  assert.deepEqual(unmatched(apps, { launches: { 3716: { maker: '0xabc' } } }, 26631297), [3737]);
  assert.deepEqual(unmatched(apps, { launches: {} }, 26631500), []);
});

test('every filter hides plain trades and folds upkeep', () => {
  const apps = { '0xa': { templates: { SellDebited: '{account} sold through the {app} pool' } } };
  const trade = { kind: 'tx', tx: '0xt', app: '0xa', who: 'person', said: true, time: 5, events: [{ app: '0xa', event: 'SellDebited' }], mints: [] };
  const up = (i) => ({ kind: 'tx', tx: `0xu${i}`, app: '0xm', who: 'app', said: true, time: 10 - i, events: [{ app: '0xm', event: 'PaidOut' }], mints: [] });
  for (const f of ['onchain', 'all']) {
    const out = filterFeed([up(1), up(2), trade], f, apps, {});
    assert.equal(out.some((g) => g.tx === '0xt'), false, f);
    assert.deepEqual(out.map((g) => g.kind), ['upkeep'], f);
  }
});

test('copies a wallet received do not count as what it did', () => {
  const A = `0x${'a'.repeat(40)}`; const B = `0x${'b'.repeat(40)}`;
  const deliver = { tx: '0x1', app: '0xp', event: 'IssueDelivered', person: A };
  const got = { tx: '0x1', app: '0xp', event: 'Transfer', person: B };
  const own = { tx: '0x2', app: '0xp', event: 'Transfer', person: B };
  const s = receivedSet([deliver, got, own]);
  assert.equal(s.has(got), true);
  assert.equal(s.has(deliver), false);
  assert.equal(s.has(own), false);
});

test('period words: "in the last 7 days", ", all time"', () => {
  assert.equal(periodWords(PERIODS.find((p) => p.key === 'week')), ' in the last 7 days');
  assert.equal(periodWords(PERIODS.find((p) => p.key === 'all')), ', all time');
});
