// Third pass: merged feed items, Intake orders ("ordered" view, builders), top users, routes, search.
// Offline. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, overlayWritten } from '../site/home.mjs';
import { groupFeed, mergePeople, namesParts, partsText } from '../site/feed.mjs';
import { parseRoute, topUsers, rankBuilders, ordersOf, profileData } from '../site/views.mjs';
import { orderFromLog, distinctOrders, plainText, orderKind, INTAKE, TOPIC_REQUESTED, TOPIC_PAID, TEXT_MAX } from '../site/orders.mjs';
import { setupSearch } from '../site/search.mjs';
import { setWalletOptions, onVerdicts, resetVerdicts, verdictOf } from '../site/wallets.mjs';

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

test('the bundled intake.json has no amount or asset field and one order per Intake event', () => {
  const snap = R('intake.json');
  assert.ok(snap.orders.length > 100);
  for (const o of snap.orders) for (const k of Object.keys(o)) assert.ok(['tx', 'block', 'i', 'time', 'payer', 'kind', 'text'].includes(k), k);
  // each event (transaction + log index) once; several orders may share one transaction
  assert.equal(new Set(snap.orders.map((o) => `${o.tx}:${o.i}`)).size, snap.orders.length);
  assert.equal(distinctOrders(snap.orders).length, snap.orders.length);
  assert.equal(distinctOrders([...snap.orders, ...snap.orders.slice(0, 5)]).length, snap.orders.length); // a repeated read counts once
  const multi = snap.orders.filter((o) => o.tx === '0x4f343f008a8f96e316460f49f5144fecece88931a15edb05582cc32561fc9958');
  assert.deepEqual(multi.map((o) => o.i).sort(), [195, 202, 209]);
  assert.equal(new Set(multi.map((o) => o.text)).size, 3);
});

test('builders: wallets ranked by jobs ordered in the period; contracts and apps never ranked', () => {
  const snap = R('intake.json');
  const state = { apps, events: [], orders: snap.orders, orderContracts: new Set(snap.contracts), orderPayers: new Set(snap.orders.map((o) => o.payer)), now: snap.toTime };
  // the two Safes (getThreshold answers) are classified as wallets and ranked, like in Users and Top users
  for (const safe of ['0x946406805023f1b268f3cc9190eb9ff91a566973', '0xf9c003d5a247bb5282b2d6df534ed51860b14210']) {
    assert.ok(!snap.contracts.includes(safe), safe);
    assert.ok(rankBuilders(state, 'all').some((r) => r.addr === safe), safe);
  }
  const all = rankBuilders(state, 'all');
  assert.ok(all.length > 0);
  assert.ok(all.every((r) => !apps[r.addr] && !snap.contracts.includes(r.addr)));
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].count >= all[i].count);
  assert.ok(rankBuilders(state, 'week').length <= all.length);
  assert.ok(Array.isArray(rankBuilders({ apps, events: [] }, 'all'))); // makers and explorer jobs rank before any order is read
  assert.ok(ordersOf({ orders: snap.orders, apps }, '0xb9aae5df8205c0393e58782cd437bdeb94f1421d').length > 0);
});

// A stub mainnet: every address is a plain wallet except CODE (2,515 bytes of ordinary code,
// no getThreshold/entryPoint) and SAFE (code, but getThreshold() answers 2).
const CODE = '0x5ba1e12693dc8f9c48aad8770482f4739beed696';
const SAFE = '0x946406805023f1b268f3cc9190eb9ff91a566973';
function chainStub(calls) {
  return async (_url, opts) => {
    const q = JSON.parse(opts.body); calls.push(q.method);
    const word = (n) => '0x' + n.toString(16).padStart(64, '0');
    let result;
    if (q.method === 'eth_getCode') result = [CODE, SAFE].includes(q.params[0]) ? '0x' + '60'.repeat(2515) : '0x';
    else if (q.method === 'eth_call') {
      if (q.params[0].to === SAFE && q.params[0].data === '0xe75235b8') result = word(2);
      else return new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, error: { code: 3, message: 'execution reverted' } }));
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }));
  };
}
async function settle(c, run) {
  run(); // the first call asks about first-seen addresses and leaves them out meanwhile
  await new Promise((done) => { onVerdicts(done); setTimeout(done, 2000); });
  onVerdicts(null);
  return run();
}

test('first-seen addresses are checked before they are ranked: contracts out, Safes in', async () => {
  resetVerdicts();
  const calls = []; setWalletOptions({ fetch: chainStub(calls), rpcUrl: 'http://stub' });
  const now = 1796700000;
  const feed = [CODE, CODE, SAFE].map((p, k) => ({ kind: 'event', app: SWARM, person: p, time: now - 60 * k, block: 99999999 }));
  const c = { apps, now, events: [] };
  assert.equal(topUsers(c, feed, 'week').length, 0); // unknown: not ranked yet
  const ranked = await settle(c, () => topUsers(c, feed, 'week'));
  assert.deepEqual(ranked.map((r) => r.addr), [SAFE]);
  assert.equal(verdictOf(CODE), 'contract');
  assert.ok(calls.includes('eth_getCode') && calls.includes('eth_call'));
  // the same rule for a live Paid order from a first-seen contract payer
  const st = { apps, events: [], orders: [{ tx: tx(9), i: 0, block: 99999999, time: now, payer: CODE }, { tx: tx(9), i: 1, block: 99999999, time: now, payer: SAFE }], now };
  assert.deepEqual(rankBuilders(st, 'day').map((r) => r.addr), [SAFE]);
  setWalletOptions({}); resetVerdicts();
});

test('top users: ten wallets per period, counted from now, wallets only', async () => {
  resetVerdicts();
  setWalletOptions({ fetch: chainStub([]), rpcUrl: 'http://stub' });
  const now = 1796700000;
  const feed = [];
  for (let i = 0; i < 12; i++) for (let k = 0; k <= i; k++) feed.push({ kind: 'event', app: SWARM, person: '0x' + (i + 10).toString(16).padStart(40, '0'), time: now - 3600, block: 5 });
  feed.push({ kind: 'event', app: SWARM, person: SWARM, time: now, block: 6 });
  feed.push({ kind: 'event', app: SWARM, person: A, time: now - 20 * 24 * 3600, block: 1 });
  const c = { apps, now };
  await settle(c, () => topUsers(c, feed, 'all'));
  setWalletOptions({});
  const week = topUsers(c, feed, 'week');
  assert.equal(week.length, 10);
  assert.equal(week[0].count, 12);
  assert.ok(!week.some((r) => r.addr === SWARM));
  assert.ok(!week.some((r) => r.addr === A));
  assert.ok(topUsers(c, feed, 'month').some((r) => r.addr === A) || topUsers(c, feed, 'month').length === 10);
});

test('routes: "ordered" view, builders switch; "← all apps" goes to by app', () => {
  assert.equal(parseRoute(`#/profile/${A}?view=ordered`).view, 'built'); // the tab is "built"; old links still open it
  assert.equal(parseRoute(`#/profile/${A}?view=apps`).view, 'apps');
  assert.equal(parseRoute('#/people?who=builders&period=month').who, 'builders');
  assert.equal(parseRoute('#/people?who=builders&period=month').period, 'month');
  assert.equal(parseRoute('#/people').who, 'users');
  // the profile page is its own chunk (site/views-profile.mjs)
  const src = readFileSync(new URL('../site/views-profile.mjs', import.meta.url), 'utf8');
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
