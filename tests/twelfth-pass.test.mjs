// Twelfth pass: one issue number, upkeep folded, trades out of "everything", the sites hide rule, update titles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { printedIssue, cutTitle, swarmRowText } from '../site/feed.mjs';
import { isTradeEvent, isTradeGroup, everythingFeed, filterFeed } from '../site/home.mjs';
import { markHidden, labelKey } from '../site/site-hide.mjs';

const DAILY = '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5';
const ROUTE = '0xfa530b7f1557f944b7f028d0a0cc0505ece84b61';

test('one issue number: the number printed on the issue token, for every app that names the issue', () => {
  assert.equal(printedIssue('47', {}, DAILY), '48'); // cached token: "The IMD Daily | Issue #48 | …"
  assert.equal(printedIssue('47', {}, ROUTE), '48'); // the paper route delivers the same issue
  assert.equal(printedIssue('48', {}, ROUTE), '49'); // not cached yet: the nearest issue token's offset
  assert.equal(printedIssue('48', {}, DAILY), '49');
  assert.equal(printedIssue('46', {}, DAILY), '47');
  assert.equal(printedIssue('45', {}, DAILY), '46');
  // a live token read later wins over the table
  assert.equal(printedIssue('50', { [`mint:${DAILY}:50`]: { text: 'The IMD Daily | Issue #52 | x' } }, ROUTE), '52');
});

test('trades: pool sentences and bare swaps are trades; a mint and a meaningful sentence are not', () => {
  const apps = { '0xa': { templates: { SellDebited: '{account} sold through the {app} pool', FeeSplit: 'a swap went through the {app} pool' } },
    '0xd': { templates: { HookSwap: '{sender} swapped on {app}', Moved: '{owner} played move {ply} in game {gameNo} of {app}' } } };
  assert.equal(isTradeEvent({ app: '0xa', event: 'SellDebited' }, apps), true);
  assert.equal(isTradeEvent({ app: '0xa', event: 'FeeSplit' }, apps), true);
  assert.equal(isTradeEvent({ app: '0xb', event: 'Swap' }, apps), true);
  assert.equal(isTradeEvent({ app: '0xa', event: 'Transfer', args: { from: '0x' + '0'.repeat(40) } }, apps), false);
  const duel = { kind: 'tx', tx: '0x1', events: [{ app: '0xd', event: 'HookSwap' }, { app: '0xd', event: 'Moved' }], mints: [] };
  assert.equal(isTradeGroup(duel, apps), false);
  assert.equal(isTradeGroup({ kind: 'tx', tx: '0x2', events: [{ app: '0xd', event: 'HookSwap' }], mints: [] }, apps), true);
  assert.equal(isTradeGroup({ kind: 'tx', tx: '0x3', events: [{ app: '0xa', event: 'SellDebited' }], mints: [{}] }, apps), false);
});

test('everything: trades left out, upkeep folded per app per day and never among the first 3 rows', () => {
  const apps = { '0xa': { templates: { SellDebited: '{account} sold through the {app} pool' } } };
  const T = 1796700000;
  const up = (i) => ({ kind: 'tx', tx: `0xu${i}`, app: '0xm', who: 'app', said: true, time: T - i, events: [{ app: '0xm', event: 'Swept' }], mints: [] });
  const person = (i) => ({ kind: 'tx', tx: `0xp${i}`, app: '0xq', who: 'person', said: true, time: T - 10 - i, events: [{ app: '0xq', event: 'Did' }], mints: [] });
  const trade = { kind: 'tx', tx: '0xt', app: '0xa', who: 'person', said: true, time: T - 5, events: [{ app: '0xa', event: 'SellDebited' }], mints: [] };
  const out = everythingFeed([up(1), up(2), trade, person(1), up(3), person(2), person(3), person(4)], apps);
  assert.equal(out.some((g) => g.tx === '0xt'), false);
  assert.deepEqual(out.slice(0, 3).map((g) => g.kind), ['tx', 'tx', 'tx']);
  const u = out.filter((g) => g.kind === 'upkeep');
  assert.equal(u.length, 1); assert.equal(u[0].n, 3);
  // the onchain filter still lists every upkeep row and trade
  assert.equal(filterFeed([up(1), trade], 'onchain', apps, {}).length, 2);
});

test('sites: test / preview / address labels and repeated labels are hidden whatever their version count', () => {
  assert.equal(labelKey({ name: 'imd picks v18' }), 'imdpicks');
  assert.equal(labelKey({ name: 'IMD-Picks' }), 'imdpicks');
  const s = markHidden([
    { host: 'imd-picks.imd.site', name: 'imd picks', n: 9 }, { host: 'imdpicks.imd.site', name: 'imdpicks', n: 3 },
    { host: 'picks18.imd.site', name: 'imd picks v18', n: 1 }, { host: 'plain-page-test.imd.site', name: 'plain page test', n: 7 },
    { host: 'x.imd.site', name: 'preview of x', n: 4 }, { host: 'y.imd.site', name: '0x3f5ce5fbfe3e9af3971dd833d26ba9b5c936f0be', n: 2 },
    { host: 'z.imd.site', name: 'zine', n: 1 }]);
  assert.deepEqual(s.filter((x) => !x.hide).map((x) => x.host), ['imd-picks.imd.site', 'z.imd.site']);
});

test('update rows say what changed: titles cut at the first full stop or 40 characters, at most 3', () => {
  assert.equal(cutTitle('a fix pass. then more'), 'a fix pass');
  assert.equal(cutTitle('x'.repeat(60)).length, 40);
  const now = 1796700000;
  const r = { k: 'upd', n: 5, t: now - 60, jt: ['a fix pass. more', 'a feed pass', 'a hosting fix', 'one', 'two'] };
  assert.equal(swarmRowText(r, now).text, ' was updated 5 times today: a fix pass · a feed pass · a hosting fix and 2 more');
});
