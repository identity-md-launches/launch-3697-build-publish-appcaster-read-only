// Third pass: merged feed items, Intake orders ("ordered" view, builders), top users, routes, search.
// Offline. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, overlayWritten } from '../site/home.mjs';
import { groupFeed, mergePeople, namesParts, partsText } from '../site/feed.mjs';
import { parseRoute, topUsers, rankBuilders, ordersOf, profileData } from '../site/views.mjs';
import { orderFromLog, uniqueOrders, plainText, orderKind, INTAKE, TOPIC_REQUESTED, TOPIC_PAID, TEXT_MAX } from '../site/orders.mjs';
import { setupSearch } from '../site/search.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(R('apps.json'), R('written.json'));
const SWARM = '0xa6c835f3791bea91820267155e1291b752128376';
const A = '0xe5b1000000000000000000000000000000004f2a';
const B = '0x887b86b6b6957f7bbea88b8cefd392f39236a88c';
const C = '0x84f4000000000000000000000000000000008ada';
const tx = (n) => '0x' + n.toString(16).padStart(64, '0');
const taken = (who, n, day = 8) => ({ app: SWARM, block: 100 - n, logIndex: 1, tx: tx(n), time: 1796700000 - n * 60, event: 'Taken', args: { wallet: who, day: String(day) }, person: who });

test('three wallets that each opened door 8 become one item, names in one sentence, newest time', () => {
  const groups = mergePeople(groupFeed(buildFeed({}, [taken(A, 1), taken(B, 2), taken(C, 3)]), apps), apps, {});
  assert.equal(groups.length, 1);
  const m = groups[0];
  assert.equal(m.merged, true);
  assert.deepEqual(m.actors, [A, B, C]);
  assert.equal(m.rows.length, 3);
  assert.equal(m.time, 1796700000 - 60);
  assert.equal(partsText(m.parts, { [B]: 'hisdudeness.eth' }), '0xe5b1…4f2a, hisdudeness.eth and 0x84f4…8ada opened door 8 of Swarmvent Calendar and took its picture');
});

test('past three names: "… and 4 more"; a different door or one person alone does not merge', () => {
  const W = (i) => '0x' + String(i).repeat(40).slice(0, 40);
  assert.equal(partsText(namesParts([1, 2, 3, 4, 5, 6, 7].map(W)), null).endsWith(' and 4 more'), true);
  const g = mergePeople(groupFeed(buildFeed({}, [taken(A, 1), taken(B, 2, 9), taken(C, 3)]), apps), apps, {});
  assert.equal(g.length, 3);
  const same = mergePeople(groupFeed(buildFeed({}, [taken(A, 1), taken(A, 2)]), apps), apps, {});
  assert.equal(same.length, 2);
});

test('a known different picture keeps items apart', () => {
  const mint = (who, n, id) => ({ app: SWARM, block: 100 - n, logIndex: 2, tx: tx(n), time: 1796700000 - n * 60, event: 'Transfer', args: { from: '0x' + '0'.repeat(40), to: who, tokenId: String(id) }, tokenId: String(id), person: who });
  const evs = [taken(A, 1), mint(A, 1, 70), taken(B, 2), mint(B, 2, 71)];
  const media = { [`mint:${SWARM}:70`]: { src: 'media/a.webp' }, [`mint:${SWARM}:71`]: { src: 'media/b.webp' } };
  assert.equal(mergePeople(groupFeed(buildFeed({}, evs), apps), apps, media).length, 2);
  assert.equal(mergePeople(groupFeed(buildFeed({}, evs), apps), apps, { ...media, [`mint:${SWARM}:71`]: { src: 'media/a.webp' } }).length, 1);
});

test('a profile is never merged across people (profileData keeps one item per transaction)', () => {
  const state = { apps, events: [taken(A, 1), taken(B, 2)], now: 1796700000 };
  const p = profileData(state, A);
  assert.equal(p.did.length, 1);
});

const W32 = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
function requestedLog(payer, action, body, n) {
  const b = Buffer.from(body, 'utf8').toString('hex');
  const data = '0x' + W32('a0') + W32('0') + W32('0') + W32('0') + W32('de0b6b3a7640000') + W32(Buffer.byteLength(body).toString(16)) + b.padEnd(Math.ceil(b.length / 64) * 64, '0');
  return { address: INTAKE, topics: [TOPIC_REQUESTED, '0x' + W32('1'), '0x' + W32(payer), '0x' + Buffer.from(action).toString('hex').padEnd(64, '0')], data, transactionHash: tx(n), blockNumber: '0x' + (1000 + n).toString(16), logIndex: '0x1' };
}

test('Intake orders keep who, when, kind and the first 140 characters; never the asset or the amount', () => {
  const ask = 'Build a site that ' + 'x'.repeat(300);
  const o = orderFromLog(requestedLog(A, 'job.open@job-1', JSON.stringify({ objective: ask, skill: 'build-website' }), 1));
  assert.equal(o.kind, 'new site');
  assert.equal(Array.from(o.text).length, TEXT_MAX + 1); // 140 and the ellipsis
  assert.deepEqual(Object.keys(o).sort(), ['block', 'i', 'kind', 'payer', 'text', 'tx']);
  assert.equal(orderFromLog(requestedLog(A, 'job.continue@job-1', JSON.stringify({ objective: 'fix', skill: 'build-website', parentJobId: 'x' }), 2)).kind, 'change to a site');
  assert.equal(orderFromLog(requestedLog(A, 'goal.start@goal-start-1', JSON.stringify({ objective: 'g' }), 3)).kind, 'goal');
  const paid = orderFromLog({ address: INTAKE, topics: [TOPIC_PAID, '0x' + W32('2'), '0x' + W32(B)], data: '0x' + W32('0') + W32('5'), transactionHash: tx(4), blockNumber: '0x10', logIndex: '0x0' });
  assert.deepEqual(Object.keys(paid).sort(), ['block', 'i', 'payer', 'tx']);
  assert.equal(plainText('<b>hi</b>\n\tthere'), '<b>hi</b> there'); // text, never html: shown as a text node
  assert.equal(orderKind('oracle.request@oracle-1', {}), 'oracle question');
});

test('the bundled intake.json has no amount or asset field and one order per transaction', () => {
  const snap = R('intake.json');
  assert.ok(snap.orders.length > 100);
  for (const o of snap.orders) for (const k of Object.keys(o)) assert.ok(['tx', 'block', 'i', 'time', 'payer', 'kind', 'text'].includes(k), k);
  assert.equal(new Set(snap.orders.map((o) => o.tx)).size, snap.orders.length);
  assert.equal(uniqueOrders(snap.orders).length, snap.orders.length);
});

test('builders: wallets ranked by jobs ordered in the period; contracts and apps never ranked', () => {
  const snap = R('intake.json');
  const state = { apps, events: [], orders: snap.orders, orderContracts: new Set(snap.contracts), now: snap.toTime };
  const all = rankBuilders(state, 'all');
  assert.ok(all.length > 0);
  assert.ok(all.every((r) => !apps[r.addr] && !snap.contracts.includes(r.addr)));
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].count >= all[i].count);
  assert.ok(rankBuilders(state, 'week').length <= all.length);
  assert.equal(rankBuilders({ apps, events: [] }, 'all'), null); // still reading
  assert.ok(ordersOf({ orders: snap.orders, apps }, '0xb9aae5df8205c0393e58782cd437bdeb94f1421d').length > 0);
});

test('top users: ten wallets per period, counted from now, wallets only', () => {
  const now = 1796700000;
  const feed = [];
  for (let i = 0; i < 12; i++) for (let k = 0; k <= i; k++) feed.push({ kind: 'event', app: SWARM, person: '0x' + (i + 10).toString(16).padStart(40, '0'), time: now - 3600, block: 5 });
  feed.push({ kind: 'event', app: SWARM, person: SWARM, time: now, block: 6 });
  feed.push({ kind: 'event', app: SWARM, person: A, time: now - 20 * 24 * 3600, block: 1 });
  const c = { apps, now };
  const week = topUsers(c, feed, 'week');
  assert.equal(week.length, 10);
  assert.equal(week[0].count, 12);
  assert.ok(!week.some((r) => r.addr === SWARM));
  assert.ok(!week.some((r) => r.addr === A));
  assert.ok(topUsers(c, feed, 'month').some((r) => r.addr === A) || topUsers(c, feed, 'month').length === 10);
});

test('routes: "ordered" view, builders switch; "← all apps" goes to by app', () => {
  assert.equal(parseRoute(`#/profile/${A}?view=ordered`).view, 'ordered');
  assert.equal(parseRoute(`#/profile/${A}?view=apps`).view, 'apps');
  assert.equal(parseRoute('#/people?who=builders&period=month').who, 'builders');
  assert.equal(parseRoute('#/people?who=builders&period=month').period, 'month');
  assert.equal(parseRoute('#/people').who, 'users');
  const src = readFileSync(new URL('../site/views.mjs', import.meta.url), 'utf8');
  assert.match(src, /link\(doc, `\$\{base\}\?view=apps`, '← all apps'/);
});

// a tiny DOM for the search box
function fakeWin() {
  const listeners = {};
  const el = (id) => ({ id, hidden: true, value: '', textContent: '', attrs: {}, children: [], ls: {},
    setAttribute(k, v) { this.attrs[k] = v; }, replaceChildren(...k) { this.children = k; },
    addEventListener(t, f) { (this.ls[t] ||= []).push(f); }, querySelector() { return null; }, querySelectorAll() { return []; },
    contains() { return true; }, focus() {} });
  const els = { search: el('search'), q: el('q'), 'search-results': el('search-results'), 'search-note': el('search-note') };
  const doc = { getElementById: (id) => els[id], createElement: () => el('x'), addEventListener() {}, activeElement: null };
  const win = { document: doc, location: { hash: '#/' }, addEventListener(t, f) { (listeners[t] ||= []).push(f); } };
  return { win, els, fire: (t) => (listeners[t] || []).forEach((f) => f()) };
}

test('search: a slow ENS answer for an older query never overrides a newer search', async () => {
  const { win, els } = fakeWin();
  let release;
  const slow = new Promise((r) => { release = r; });
  const answers = {
    'old.eth': () => slow.then(() => ({ status: 'found', name: 'old.eth', address: A })),
    'new.eth': async () => ({ status: 'found', name: 'new.eth', address: B }),
  };
  setupSearch(win, () => ({ apps }), { loadEns: async () => ({ lookupName: (q) => answers[q]() }) });
  const submit = async (q) => { els.q.value = q; return Promise.all(els.search.ls.submit.map((f) => f({ preventDefault() {} }))); };
  const first = submit('old.eth');
  await submit('new.eth');
  assert.equal(win.location.hash, `#/profile/${B}`);
  release(); await first;
  assert.equal(win.location.hash, `#/profile/${B}`); // the late old answer was dropped
  assert.notEqual(els['search-note'].textContent.includes('old.eth'), true);
});
