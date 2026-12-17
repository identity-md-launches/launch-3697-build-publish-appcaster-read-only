// 17 dec pass, revision: a live-found app's activity (Sourcify event format kept in IndexedDB, plain-word rows folded
// by event, wallet and day, a quiet "N transactions today" row without a format), on the feed and on its page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventWords, abiEvents, contractEvents, activityRows, txsWords, withActivity, readLiveApps, readLiveActivity, resetLiveApps, resetLiveActivity, SOURCIFY } from '../site/live-apps.mjs';
import { eventTopic } from '../site/codec/abi.mjs';
import { swarmRowItem } from '../site/feed.mjs';
import { filterFeed, swarmView } from '../site/home.mjs';

const A = '0x' + 'a1'.repeat(20); // with a format
const B = '0x' + 'b2'.repeat(20); // a 404
const W = '0x' + 'c3'.repeat(20);
const W2 = '0x' + 'd4'.repeat(20);
const tx = (i) => '0x' + i.toString(16).padStart(64, '0');
const HUNG = { type: 'event', name: 'OrnamentHung', inputs: [{ name: 'who', type: 'address', indexed: true }, { name: 'price', type: 'uint256' }] };
const DAY = 20800 * 86400; // a UTC midnight
const NOW = DAY + 15 * 3600;

test('event names become lowercase words', () => {
  assert.equal(eventWords('OrnamentHung'), 'ornament hung');
  assert.equal(eventWords('NFTMinted'), 'nft minted');
  assert.equal(eventWords('token_burned'), 'token burned');
  assert.equal(eventWords('Transfer'), 'transfer');
  assert.doesNotMatch(eventWords('<b>X</b>'), /[<>/]/);
});

test('Sourcify gets only the address; the answer and a 404 are kept in the store; a failure is not', async () => {
  const kept = new Map(); const store = { get: async (k) => kept.get(k) ?? null, put: async (k, v) => { kept.set(k, v); return true; } };
  const asked = [];
  const f = async (url, init) => { asked.push([url, init]); if (url.includes(B)) return { ok: false, status: 404 }; if (url.includes(W)) throw new Error('offline'); return { ok: true, status: 200, json: async () => ({ abi: [HUNG, { type: 'function', name: 'hang' }], match: 'match' }) }; };
  const a = await contractEvents(A.toUpperCase().replace('0X', '0x'), { fetch: f, store });
  assert.deepEqual(a.events.map((e) => e.name), ['OrnamentHung']);
  assert.equal(asked[0][0], `${SOURCIFY}${A}?fields=abi`);
  assert.equal(asked[0][1].credentials, 'omit');
  assert.deepEqual((await contractEvents(B, { fetch: f, store })), { none: true });
  assert.equal(await contractEvents(W, { fetch: f, store }), null);
  assert.equal(kept.has(W), false, 'a failed read is asked again next visit');
  const n = asked.length;
  assert.deepEqual((await contractEvents(A, { fetch: f, store })).events.length, 1);
  assert.deepEqual(await contractEvents(B, { fetch: f, store }), { none: true });
  assert.equal(asked.length, n, 'both answered from the store');
  assert.equal(abiEvents([{ type: 'event', name: 'X', anonymous: true }]).length, 0);
});

const apps = { [A]: { name: 'Tree', launchNumber: 3800, liveFound: 1, kind: 'evm_contracts' }, [B]: { name: 'Plain', launchNumber: 3801, liveFound: 1, kind: 'evm_contracts' } };
const topic = eventTopic(HUNG);
const log = (addr, i, t, extra = {}) => ({ address: addr, transactionHash: tx(i), logIndex: '0x0', blockNumber: '0x' + (100 + i).toString(16), topics: [topic], data: '0x' + '0'.repeat(63) + '5', t, ...extra });

test('the same event by the same wallet on the same day folds into one row with ×3; a 404 app gets one row a day', () => {
  const logs = [log(A, 1, DAY + 100), log(A, 2, DAY + 200), log(A, 3, DAY + 300), log(A, 4, DAY + 400), log(A, 5, DAY - 100),
    log(B, 6, DAY + 10), log(B, 6, DAY + 10, { logIndex: '0x1' }), log(B, 7, DAY + 20), log(B, 8, DAY + 30), log(B, 9, DAY + 40), log(B, 10, DAY - 50)];
  const senders = new Map([[tx(1), W], [tx(2), W], [tx(3), W], [tx(4), W2], [tx(5), W]]);
  const rows = activityRows(logs, { formats: { [A]: { topics: new Map([[topic, 'OrnamentHung']]) }, [B]: { none: true } }, senders, timeOf: (l) => l.t, apps, now: NOW });
  const acts = rows.filter((r) => r.k === 'act');
  const w = acts.find((r) => r.who === W && r.day === DAY / 86400);
  assert.equal(w.n, 3); assert.equal(w.what, 'ornament hung'); assert.equal(w.tx, tx(3));
  assert.equal(acts.length, 3, 'W today ×3, W2 today, W yesterday');
  const txs = rows.filter((r) => r.k === 'txs');
  assert.deepEqual(txs.map((r) => r.n), [4, 1], 'two logs of one transaction count once');
  assert.equal(txsWords(4, DAY + 40, NOW), ' · 4 transactions today');
  assert.equal(txsWords(1, DAY - 50, NOW), ' · 1 transaction yesterday');
  assert.ok(rows.every((r) => r.live && r.id.startsWith('la:')));
});

function fakeDoc() {
  const el = (tag) => ({ tagName: tag, attrs: {}, kids: [], className: '', classList: { add() {} },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener() {}, appendChild(k) { this.kids.push(k); return k; }, append(...k) { this.kids.push(...k); }, replaceChildren(...k) { this.kids = k; } });
  return { createElement: el, createElementNS: (_, t) => el(t), createTextNode: (t) => ({ data: t }) };
}
const text = (n) => (n == null ? '' : n.data != null ? n.data : (n.kids || []).map(text).join(''));
const links = (n, out = []) => { if (n?.attrs?.href) out.push(n.attrs.href); for (const k of n?.kids || []) links(k, out); return out; };

test('rows read "{who} · ornament hung · {app} ×3" with tx ↗ and app ↗, never an amount; the 404 row is quiet', () => {
  const doc = fakeDoc();
  const li = swarmRowItem(doc, { id: `la:${A}:ornament-hung:${W}:1`, k: 'act', live: true, la: A, who: W, what: 'ornament hung', n: 3, t: NOW - 60, tx: tx(3) }, null, NOW, apps);
  const s = text(li);
  assert.match(s, / · ornament hung · .*Tree.* ×3/);
  assert.match(s, /tx ↗/); assert.match(s, /app ↗/);
  assert.doesNotMatch(s, /\b5\b|price|ETH|\$/);
  assert.ok(links(li).some((h) => h.includes(tx(3))));
  assert.ok(links(li).includes(`#/app/${A}`));
  const q = swarmRowItem(doc, { id: `la:${B}:txs:1`, k: 'txs', live: true, la: B, n: 4, t: NOW - 60 }, null, NOW, apps);
  assert.match(text(q), /Plain.* · 4 transactions today/);
  assert.doesNotMatch(text(q), /tx ↗/);
});

test('activity rows are on-chain rows (not under "sites"); a fold that grows updates its row in place and never counts', () => {
  const act = { kind: 'swarmrow', k: 'act', id: 'la:x', t: 5 };
  const site = { kind: 'swarmrow', k: 'new', id: 's1', host: 'a.imd.site', t: 4 };
  assert.deepEqual(filterFeed([act, site], 'onchain', {}, {}).map((g) => g.id), ['la:x']);
  assert.deepEqual(filterFeed([act, site], 'sites', {}, {}).map((g) => g.id), ['s1']);
  const shown = new Map(); const cut = { block: 1, time: 10 };
  const r1 = { id: 'la:y', k: 'act', live: true, n: 1, t: 20 };
  swarmView([r1], shown, null);
  const v = swarmView([{ ...r1, n: 3 }], shown, cut);
  assert.equal(v.fresh.length, 0); assert.equal(v.rows[0].n, 3);
  const base = [{ id: 's1' }, { id: 'la:old' }];
  assert.deepEqual(withActivity(base, [{ id: 'la:new' }]).map((r) => r.id), ['s1', 'la:new']);
});

test('end to end: launches → Sourcify → logs → senders; only the live-found apps are read', async () => {
  resetLiveApps(); resetLiveActivity();
  const built = { ['0x' + 'e5'.repeat(20)]: { kind: 'evm_contracts', launchNumber: 3737 } };
  const launches = { launches: [
    { id: 'x', launchNumber: 3800, kind: 'evm_contracts', status: 'live', chainId: 1, createdAt: new Date(NOW * 1000).toISOString(), artifacts: [{ name: 'Tree', address: A, txHash: tx(99), blockNumber: 100 }] },
    { id: 'y', launchNumber: 3801, kind: 'evm_contracts', status: 'live', chainId: 1, createdAt: new Date(NOW * 1000).toISOString(), artifacts: [{ name: 'Plain', address: B, txHash: tx(98), blockNumber: 100 }] }] };
  const f = async (url) => {
    if (url.includes('launches')) return { ok: true, json: async () => launches };
    if (url.includes(B)) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => ({ abi: [HUNG] }) };
  };
  assert.equal(await readLiveApps(built, f), 2);
  const calls = [];
  const rpc = async (m, p) => {
    calls.push(m);
    if (m === 'eth_getBlockByNumber') return { number: '0x' + (200).toString(16), timestamp: '0x' + NOW.toString(16) };
    if (m === 'eth_getLogs') { assert.deepEqual(p[0].address.sort(), [A, B].sort()); return [log(A, 1), log(A, 2), log(B, 3)]; }
    if (m === 'eth_getTransactionByHash') return { from: W };
    return null;
  };
  const rows = await readLiveActivity({ fetch: f, rpc, topicOf: eventTopic, now: NOW });
  assert.equal(rows.find((r) => r.k === 'act').n, 2);
  assert.equal(rows.find((r) => r.k === 'txs').n, 1);
  assert.equal(calls.filter((m) => m === 'eth_getTransactionByHash').length, 2, 'senders only for the app with a format');
  // a failed node read: no rows, no throw
  resetLiveActivity();
  assert.deepEqual(await readLiveActivity({ fetch: f, rpc: async () => { throw new Error('down'); }, topicOf: eventTopic }), []);
  resetLiveApps(); resetLiveActivity();
});
