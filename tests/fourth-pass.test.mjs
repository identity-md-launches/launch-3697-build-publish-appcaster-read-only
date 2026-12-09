// Fourth pass (review fixes): every Intake event is an order, contiguous live Intake reads,
// strict picture matching for merged items, Escape cancels a pending ENS search. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, overlayWritten } from '../site/home.mjs';
import { groupFeed, mergePeople, pictureKey } from '../site/feed.mjs';
import { readSince, distinctOrders, INTAKE, TOPIC_PAID } from '../site/orders.mjs';
import { setupSearch } from '../site/search.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(R('apps.json'), R('written.json'));
const SWARM = '0xa6c835f3791bea91820267155e1291b752128376';
const P1 = '0x1111111111111111111111111111111111111111';
const P2 = '0x2222222222222222222222222222222222222222';
const tx = (n) => '0x' + n.toString(16).padStart(64, '0');
const taken = (who, n, day = 7) => ({ app: SWARM, block: 100 - n, logIndex: 1, tx: tx(n), time: 1796700000 - n * 60, event: 'Taken', args: { wallet: who, day: String(day) }, person: who });
const mint = (who, n, id, li) => ({ app: SWARM, block: 100 - n, logIndex: li, tx: tx(n), time: 1796700000 - n * 60, event: 'Transfer', args: { from: '0x' + '0'.repeat(40), to: who, tokenId: String(id) }, tokenId: String(id), person: who });

test('merged items need the same full picture set: a picture that differs after the first keeps them apart', () => {
  const evs = [taken(P1, 1), mint(P1, 1, 991, 2), mint(P1, 1, 992, 3), taken(P2, 2), mint(P2, 2, 993, 2), mint(P2, 2, 994, 3)];
  const pic = (x) => ({ src: `media/${x}.webp` });
  const run = (media) => mergePeople(groupFeed(buildFeed({}, evs), apps), apps, media);
  const m = (a, b, c, d) => ({ [`mint:${SWARM}:991`]: a, [`mint:${SWARM}:992`]: b, [`mint:${SWARM}:993`]: c, [`mint:${SWARM}:994`]: d });
  assert.equal(run(m(pic('A'), pic('B'), pic('A'), pic('C'))).length, 2); // A,B vs A,C: apart
  assert.equal(run(m(pic('A'), pic('B'), pic('B'), pic('A'))).length, 1); // the same set: one item
  assert.equal(run(m(pic('A'), pic('B'), pic('A'), undefined)).length, 2); // a picture not known yet: apart
  assert.equal(run({}).length, 2); // nothing known: apart
  const merged = run(m(pic('A'), pic('B'), pic('B'), pic('A')))[0];
  assert.equal(merged.merged, true);
  assert.equal(pictureKey({ mints: [] }, {}), '');
});

test('a merged item counts people, not transactions', () => {
  const evs = [taken(P1, 1), taken(P2, 2), taken(P1, 3), taken('0x3333333333333333333333333333333333333333', 4)];
  const out = mergePeople(groupFeed(buildFeed({}, evs), apps), apps, {});
  assert.equal(out.length, 1);
  assert.equal(out[0].rows.length, 4);
  assert.equal(out[0].actors.length, 3);
  assert.match(readFileSync(new URL('../site/feed.mjs', import.meta.url), 'utf8'), /\$\{it\.actors\.length\} wallets/);
});

// a stub chain for the Intake catch-up: head, and Paid logs at chosen blocks
function intakeChain({ head, orders, failFrom = null }) {
  const asked = [];
  const fetch = async (_url, opts) => {
    const q = JSON.parse(opts.body);
    const ok = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }));
    if (q.method === 'eth_getBlockByNumber') {
      const n = q.params[0] === 'latest' ? head : parseInt(q.params[0], 16);
      return ok({ number: '0x' + n.toString(16), hash: '0x' + 'ab'.repeat(32), timestamp: '0x' + (1796786063 + (n - 26589875) * 12).toString(16) });
    }
    const from = parseInt(q.params[0].fromBlock, 16); const to = parseInt(q.params[0].toBlock, 16);
    asked.push([from, to]);
    if (failFrom != null && from >= failFrom) return new Response('busy', { status: 503 });
    return ok(orders.filter((o) => o.block >= from && o.block <= to).map((o) => ({
      address: INTAKE, topics: [TOPIC_PAID, '0x' + '11'.repeat(32), '0x' + o.payer.slice(2).padStart(64, '0')],
      data: '0x' + '0'.repeat(128), transactionHash: o.tx, blockNumber: '0x' + o.block.toString(16), logIndex: '0x' + o.i.toString(16),
    })));
  };
  return { fetch, asked };
}

test('the live Intake read starts at the block after the cutoff and never skips a window', async () => {
  const cutoff = 26589875; const head = 26709877;
  const P8 = '0x8888888888888888888888888888888888888888';
  const { fetch, asked } = intakeChain({ head, orders: [{ block: cutoff + 1, tx: tx(8), i: 0, payer: P8 }] });
  const got = []; const cutoffs = [];
  const r = await readSince(cutoff, (fresh, to) => { got.push(...fresh); cutoffs.push(to); }, { fetch, rpcUrl: 'http://stub' });
  assert.equal(asked[0][0], cutoff + 1);
  for (let k = 1; k < asked.length; k++) assert.equal(asked[k][0], asked[k - 1][1] + 1); // consecutive
  assert.equal(asked.at(-1)[1], head);
  assert.equal(r.done, true);
  assert.deepEqual(got.map((o) => o.payer), [P8]);
  assert.equal(cutoffs.at(-1), head);
});

test('a failed or paused Intake read keeps the last contiguous cutoff', async () => {
  const cutoff = 26589875; const head = cutoff + 50000;
  const { fetch } = intakeChain({ head, orders: [], failFrom: cutoff + 20001 });
  let last = cutoff;
  await assert.rejects(readSince(cutoff, (_f, to) => { last = to; }, { fetch, rpcUrl: 'http://stub' }));
  assert.equal(last, cutoff + 20000); // two windows read; the failed third is not skipped
  const paused = await readSince(cutoff, (_f, to) => { last = to; }, { fetch: intakeChain({ head, orders: [] }).fetch, rpcUrl: 'http://stub', maxWindows: 2 });
  assert.equal(paused.done, false);
  assert.equal(paused.toBlock, cutoff + 20000);
});

test('one transaction with several Intake events keeps each, and a re-read counts once', () => {
  const o = (i) => ({ tx: tx(5), block: 10, i, payer: P1 });
  assert.equal(distinctOrders([o(195), o(202), o(209), o(202)]).length, 3);
});

function fakeWin() {
  const listeners = {};
  const el = (id) => ({ id, hidden: true, value: '', textContent: '', attrs: {}, children: [], ls: {},
    setAttribute(k, v) { this.attrs[k] = v; }, replaceChildren(...k) { this.children = k; },
    addEventListener(t, f) { (this.ls[t] ||= []).push(f); }, querySelector() { return null; }, querySelectorAll() { return []; },
    contains() { return true; }, focus() {} });
  const els = { search: el('search'), q: el('q'), 'search-results': el('search-results'), 'search-note': el('search-note') };
  const doc = { getElementById: (id) => els[id], createElement: () => el('x'), addEventListener() {}, activeElement: null };
  const win = { document: doc, location: { hash: '#/' }, addEventListener(t, f) { (listeners[t] ||= []).push(f); } };
  return { win, els };
}

test('Escape cancels a pending ENS search: the late answer does not navigate', async () => {
  const { win, els } = fakeWin();
  let release;
  const slow = new Promise((r) => { release = r; });
  setupSearch(win, () => ({ apps }), { loadEns: async () => ({ lookupName: () => slow.then(() => ({ status: 'found', name: 'pegzeus.eth', address: '0xb9aae5df8205c0393e58782cd437bdeb94f1421d' })) }) });
  els.q.value = 'pegzeus.eth';
  const pending = Promise.all(els.search.ls.submit.map((f) => f({ preventDefault() {} })));
  els.q.ls.keydown.forEach((f) => f({ key: 'Escape', preventDefault() {} }));
  assert.equal(els.q.value, '');
  assert.equal(els['search-note'].hidden, true);
  release(); await pending;
  assert.equal(win.location.hash, '#/');
});

test('a dotted query with no app match says how to look it up as an ENS name', () => {
  const { win, els } = fakeWin();
  setupSearch(win, () => ({ apps }), { loadEns: async () => ({}) });
  els.q.value = 'taylor.fyi';
  els.q.ls.input.forEach((f) => f({}));
  assert.equal(els['search-note'].textContent, 'submit to look up this ENS name');
  assert.match(readFileSync(new URL('../site/index.html', import.meta.url), 'utf8'), /placeholder="search apps, addresses or ENS"/);
});
