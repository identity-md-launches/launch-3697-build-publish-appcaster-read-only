// Regression tests for the findings of the independent review (revision 2 of the polish pass).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, overlayWritten, launchGroups } from '../site/home.mjs';
import { groupFeed, isWallet, partsText, legacyStart } from '../site/feed.mjs';
import { launchTitle } from '../site/names.mjs';
import { rankPeople, profileData, appData } from '../site/views.mjs';
import { normalizeName, lookupName } from '../site/ens.mjs';
import { stubUR } from './ur-stub.mjs';
import { fillMint } from '../site/mint-picture.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(R('apps.json'), R('written.json'));
const snap = R('events.json');
const state = { apps, events: snap.events, now: Date.UTC(2026, 11, 9, 1, 5) / 1000 };
const lc = (s) => String(s).toLowerCase();

{ // the swarm snapshot and the known contracts, as the page reads them
  const { setKnown } = await import('../site/home.mjs');
  const json = (x) => JSON.parse(readFileSync(new URL(`../site/${x}`, import.meta.url), 'utf8'));
  setKnown({ swarm: json('swarm.json'), contracts: json('contracts.json').contracts });
}

test('by app: a Paper Route delivery and the IMD Daily it minted stay one item in one section', () => {
  const T = '0xa1df9ab8c253b013cfee8378eac42daf281bf0976854ce2385e1c9181d8645e2';
  const { groups } = profileData(state, '0xa4ad5765f70cb2349bf674271c0fbeb9f4375717');
  const holding = groups.filter((g) => g.events.some((e) => lc(e.tx) === T));
  assert.equal(holding.length, 1, 'the transaction sits in exactly one app section');
  const items = groupFeed(holding[0].feed, apps).filter((g) => lc(g.tx) === T);
  assert.equal(items.length, 1);
  assert.match(partsText(items[0].parts, null), /issue 48 of Paper Route/); // the delivery's own sentence
});

test('people: every visible event in the period counts, not one per transaction', () => {
  const r = rankPeople(state, 'week')[0];
  assert.ok(r.count > 1);
  assert.equal([...r.apps.values()].reduce((a, b) => a + b, 0), r.count);
});

test('people: the IMD token and other known contracts are never ranked as wallets', () => {
  const IMD = '0xd34a99bc0f67ae1bbd63c660e6d0b0dd03e263b7';
  assert.equal(isWallet(apps, IMD), false);
  assert.equal(isWallet(apps, '0x' + '0'.repeat(40)), false);
  assert.equal(isWallet(apps, '0x887b86b6b6957f7bbea88b8cefd392f39236a88c'), true);
  for (const p of ['day', 'week', 'month', 'all']) assert.ok(!rankPeople(state, p).some((r) => r.addr === IMD), p);
});

test('launch #1645 is named after BrandGenesisNFT, not a finalist art helper', () => {
  const g = launchGroups(apps).find((x) => x.launchNumber === 1645);
  assert.equal(g.lead, '0xe603facf4677ba4b06ad6ac01f025b74b7a96c11');
  assert.equal(launchTitle(apps, g.lead, 1645), 'Brand Genesis NFT');
  // the helper's own app page names the launch after its main contract too
  const d = appData(state, '0x63ebde72aeff3b67affe16f0a514a6ccce489b4d');
  const row = d.feed.find((i) => i.kind === 'launch');
  assert.equal(row.app, '0x63ebde72aeff3b67affe16f0a514a6ccce489b4d'); // the helper's page keeps its own contract; the title names the launch
  assert.equal(d.launches, 1);
});

test('Flash Loan Arbitrage has an event ABI and its logs are in the snapshot', () => {
  const FLA = '0x512c9c2f5705fa0f049df5f47192f38edc1afa54';
  const abi = R('abis.json')[FLA];
  for (const n of ['ArbitrageExecuted', 'RulesSet', 'RulesRevoked']) assert.ok(abi.some((i) => i.type === 'event' && i.name === n), n);
  const own = snap.events.filter((e) => e.app === FLA);
  assert.ok(own.some((e) => e.event === 'RulesSet'));
  assert.ok(own.some((e) => e.tx === '0x03a808f39beab537e7661dc96a714161e11ed94282c9e6aa259fafe285c34523'));
  for (const t of Object.values(apps[FLA].templates)) assert.ok(!/profit|amount|price|balance|fee|\$/i.test(t), t);
});

test('a launch and the events of its deployment transaction are one item', () => {
  const SV = '0xa6c835f3791bea91820267155e1291b752128376';
  const items = buildFeed({ [SV]: apps[SV] }, snap.events.filter((e) => e.app === SV));
  const groups = groupFeed(items, apps);
  const hit = groups.filter((g) => lc(g.tx) === '0xe0508890b8fb56958d1c8c33a404a2b6d0e54be82e855a31c8984dd7a36f3acd');
  assert.equal(hit.length, 1);
  assert.equal(hit[0].kind, 'launch');
  assert.match(partsText(hit[0].activity.parts, null), /became owner of Swarmvent Calendar/); // written, not the raw event name
});

test('legacy ?page=N starts at the group holding the old page\'s first row', () => {
  const SV = '0xa6c835f3791bea91820267155e1291b752128376';
  const items = buildFeed({ [SV]: apps[SV] }, snap.events.filter((e) => e.app === SV));
  const groups = groupFeed(items, apps);
  assert.equal(legacyStart(items, groups, 1), 0);
  const s = legacyStart(items, groups, 2);
  assert.ok(groups[s].sources.includes(items[50]));
  assert.ok(legacyStart(items, groups, 9999) > s, 'past the end clamps to the last old page');
});

test('ENSIP-15: café.eth normalizes and resolves; invalid and unresolved names are told apart', async () => {
  assert.equal(normalizeName('Café.eth'), 'café.eth');
  const OWNER = '0xf138984bd659edd8de38fb2febedae8bed5e0255';
  const { fetch } = stubUR({ forward: { 'café.eth': OWNER } });
  assert.deepEqual(await lookupName('café.eth', { rpcUrl: 'x', fetch }), { status: 'found', name: 'café.eth', address: OWNER });
  assert.equal((await lookupName('nobody-here.eth', { rpcUrl: 'x', fetch })).status, 'none');
  assert.equal((await lookupName('x y.eth', { rpcUrl: 'x', fetch: () => { throw new Error('asked'); } })).status, 'invalid');
  await assert.rejects(lookupName('café.eth', { rpcUrl: 'x', fetch: async () => ({ ok: false, status: 502, text: async () => 'down' }) }));
});

test('the last ipfs gateway keeps its request and frame while it runs, and its error leaves the text in that frame', async () => {
  const mk = (tag) => {
    const el = { tagName: tag, attrs: {}, kids: [], className: '', listeners: {}, ownerDocument: null,
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener(t, f) { this.listeners[t] = f; }, replaceChildren(...k) { this.kids = k; }, appendChild(k) { this.kids.push(k); return k; },
      complete: false, naturalWidth: 0 };
    el.ownerDocument = doc; return el;
  };
  const doc = { createElement: mk, createTextNode: (t) => ({ data: t }) };
  const fig = mk('figure');
  fillMint(fig, { src: 'https://ipfs.io/ipfs/bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu/artifacts/print.png', text: 'Swarmvent #56' },
    { eager: true, waitMs: 5 });
  const img = fig.kids[0];
  img.listeners.error(); img.listeners.error(); img.listeners.error(); // three gateways fail, the fourth stalls
  assert.match(img.attrs.src, /^https:\/\/w3s\.link\//);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fig.className, 'pic mint-pic loading unsized');
  assert.equal(fig.kids[0], img);
  img.listeners.error();
  assert.equal(fig.className, 'pic mint-pic failed unsized');
  assert.equal(fig.kids[0].tagName, 'p');
  img.listeners.load(); // a late answer of the discarded picture changes nothing
  assert.equal(fig.className, 'pic mint-pic failed unsized');
});

// ---- revision 3 findings
import { walletLabel } from '../site/home.mjs';
import { readNames } from '../site/live.mjs';

test('Flash Loan Arbitrage: a rules-setting transaction says rules were set, not an order cancelled', () => {
  const FLA = '0x512c9c2f5705fa0f049df5f47192f38edc1afa54';
  const txs = ['0xd7a1705949b72c9c8f90a772b852299faedfdf02d3eda3018a05c26599383545',
    '0xcf2c254625d16a6a4d4691972bca18ebfec10d02c00fa70197b1cd54112cc2bc',
    '0xa33bbbed36f632677a4916ba08c875b0558cc6d446f1d7755fbb7b4728c4a067'];
  assert.equal(apps[FLA].templates?.NonceInvalidated ?? (apps[FLA].written || {}).NonceInvalidated, undefined);
  const evs = snap.events.filter((e) => lc(e.app) === FLA);
  const items = groupFeed(buildFeed({ [FLA]: apps[FLA] }, evs), apps);
  for (const tx of txs) {
    const it = items.filter((g) => lc(g.tx) === tx);
    assert.equal(it.length, 1, tx);
    const text = partsText(it[0].parts, null);
    assert.match(text, /set their arbitrage rules/, tx);
    assert.doesNotMatch(text, /cancelled/, tx);
  }
});

test('profile by-app pager keeps the by-app view: ?view=apps&page=2', async () => {
  const { pageHref, parseRoute } = await import('../site/views.mjs');
  const P = '0x887b86b6b6957f7bbea88b8cefd392f39236a88c';
  const href = pageHref(`#/profile/${P}`, ['view=apps'], 2);
  assert.equal(href, `#/profile/${P}?view=apps&page=2`);
  const r = parseRoute(href);
  assert.equal(r.view, 'apps');
  assert.equal(r.pageNo, 2);
  const src = readFileSync(new URL('../site/views.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /pager\(doc, pg, `\$\{base\}\?/, 'no pager base carries its own query');
});

test('verified ENS names display whatever their TLD or script', async () => {
  const A = '0xfe35e15be885750d9b2363cbb6abdd57ac9c4c40';
  assert.equal(walletLabel(A, { [A]: 'taylor.fyi' }), 'taylor.fyi');
  assert.equal(walletLabel(A, { [A]: 'café.eth' }), 'café.eth');
  assert.equal(walletLabel(A, { [A]: '<b>x</b>.eth' }), '0xfe35…4c40');
  assert.equal(walletLabel(A, { [A]: 'nodot' }), '0xfe35…4c40');
  const ens = await import('../site/ens.mjs');
  const loadEns = async () => ({ resolveNames: async () => ({ [A]: 'taylor.fyi' }), normalizeName: ens.normalizeName });
  assert.deepEqual(await readNames([A], { loadEns }), { [A]: 'taylor.fyi' });
  const loadEns2 = async () => ({ resolveNames: async () => ({ [A]: 'Café.eth' }), normalizeName: ens.normalizeName });
  assert.deepEqual(await readNames([A], { loadEns: loadEns2 }), { [A]: 'café.eth' });
});
