// The polish pass: one item per transaction, names for people, pictures, people ranking, search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, overlayWritten, rankApps, safeUrl } from '../site/home.mjs';
import { groupFeed, isWallet, partsText } from '../site/feed.mjs';
import { displayName, launchTitle, mainContract, pictureCandidates, avatarPattern } from '../site/names.mjs';
import { rankPeople, parseRoute } from '../site/views.mjs';
import { matchApps } from '../site/search.mjs';

const apps = overlayWritten(JSON.parse(readFileSync(new URL('../site/apps.json', import.meta.url))),
  JSON.parse(readFileSync(new URL('../site/written.json', import.meta.url))));
const snap = JSON.parse(readFileSync(new URL('../site/events.json', import.meta.url)));
const ZERO = '0x' + '0'.repeat(40);
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const DAILY = '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5';
const W = '0x1111111111111111111111111111111111111111';
const tx = '0x' + 'ab'.repeat(28) + 'a877092d';

test('one transaction is one item: the written sentence with the minted picture under it', () => {
  const evs = [
    { app: SV, block: 10, logIndex: 1, tx, time: 1, event: 'Transfer', args: { from: ZERO, to: W, tokenId: '56' }, person: W, tokenId: '56' },
    { app: SV, block: 10, logIndex: 2, tx, time: 1, event: 'Taken', args: { day: '9', wallet: W, tokenId: '56' }, person: W },
  ];
  const g = groupFeed(buildFeed({}, evs), apps);
  assert.equal(g.length, 1);
  assert.equal(partsText(g[0].parts, null), '0x1111…1111 opened door 9 of Swarmvent Calendar and took its picture');
  assert.equal(g[0].mints.length, 1);
  assert.equal(g[0].actor, W);
});

test('an ERC-1155 mint is listed once, for the wallet that received it', () => {
  const ev = (i, to) => ({ app: DAILY, block: 5, logIndex: i, tx, time: 1, event: 'TransferSingle',
    args: { operator: '0x' + 'fa'.repeat(20), from: ZERO, to, id: '47', value: '1' }, person: '0x' + 'fa'.repeat(20), tokenId: '47' });
  const g = groupFeed(buildFeed({}, [ev(1, W), ev(2, W)]), apps);
  assert.equal(g.length, 1);
  assert.equal(g[0].mints.length, 1);
  assert.equal(partsText(g[0].parts, null), '0x1111…1111 minted IMD Daily #47');
});

test('the app itself is never the person; no name twice; raw events are one grey line', () => {
  const hook = '0xf0457dd0cf526686190e4f057ba19db14d34a0cc';
  const g = groupFeed(buildFeed({}, [{ app: hook, block: 3, logIndex: 0, tx, time: 1, event: 'Swept', args: {}, person: hook }]), apps);
  assert.equal(g[0].said, false);
  assert.equal(partsText(g[0].parts, null), 'Marginalia Hook recorded an update');
  assert.equal(isWallet(apps, ZERO), false);
  assert.equal(isWallet(apps, hook), false);
  assert.equal(isWallet(apps, W), true);
});

test('names for people, and launches named after the app', () => {
  assert.equal(displayName('SwarmventCalendar'), 'Swarmvent Calendar');
  assert.equal(displayName('IMDDaily'), 'IMD Daily');
  assert.equal(displayName('FlashLoanArbitrage'), 'Flash Loan Arbitrage');
  assert.equal(displayName('FiveWords'), 'fivewords');
  assert.equal(displayName('Changeme'), 'changeme');
  assert.equal(displayName('SwarmPegHook'), 'Swarm Peg Hook');
  const ponzi = Object.keys(apps).filter((a) => apps[a].launchNumber === 1509);
  assert.equal(launchTitle(apps, mainContract(apps, ponzi), 1509), 'Ponziramid');
  const titles = buildFeed(apps, []).map((i) => launchTitle(apps, i.app, i.launchNumber));
  assert.ok(!titles.some((t) => /^(Launch Token|Merkle Distributor|Launch Hook|Pool Initialization Guard)$/.test(t)), 'no launch is named after a kit contract');
});

test('every app in the strip has written sentences for its events', () => {
  // the strip lists the ranked apps that have a site (renderHome filters on safeUrl); the full
  // snapshot now covers every app, and events of apps without a written sentence stay raw grey lines
  const ranked = rankApps(apps, snap.events, 1796750807).filter((r) => safeUrl(r.app.siteUrl));
  for (const r of ranked) {
    const own = snap.events.filter((e) => r.contracts.includes(e.app));
    // owner set-up of an app (venues, lenders, pause, operator) is not something people do in it
    // NonceInvalidated (Flash Loan Arbitrage) is nonce bookkeeping emitted inside RulesSet/RulesRevoked
    // transactions; it stays a small raw line so the rules sentence is the item's sentence
    const admin = /^(OwnershipTransferStarted|PauseSet|VenueSet|LenderConfigured|OperatorSet|HookSet|Recovered|NonceInvalidated|Withdrawn)$/; // Withdrawn (IMDuelToken): no sentence written for it, a raw grey line
    const main = new Set(own.map((e) => e.event).filter((n) => !admin.test(n) && !/^(Transfer|TransferSingle|Approval|ApprovalForAll|BatchMetadataUpdate|MetadataUpdate|URI|OwnershipTransferred)$/.test(n)));
    for (const n of main) assert.ok(r.contracts.some((c) => apps[c].templates?.[n]), `${apps[r.addr].name} ${n}`);
  }
});

test('ipfs pictures go through imd-ipfs.xyz first, then other gateways', () => {
  const c = pictureCandidates('ipfs://bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu/artifacts/print.png');
  assert.equal(c[0], 'https://imd-ipfs.xyz/ipfs/bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu/artifacts/print.png');
  assert.ok(c.length >= 3);
  assert.equal(pictureCandidates('https://ipfs.io/ipfs/bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu/a.png')[0].startsWith('https://imd-ipfs.xyz/ipfs/'), true);
  assert.deepEqual(pictureCandidates('media/x.webp'), ['media/x.webp']);
});

test('avatar: same wallet, same 3x3 pattern', () => {
  assert.deepEqual(avatarPattern(W), avatarPattern(W.toUpperCase().replace('0X', '0x')));
  assert.equal(avatarPattern(W).cells.length, 9);
});

test('people: wallets only, four periods counted from now, week by default', () => {
  const state = { apps, events: snap.events, now: 1796750807 };
  for (const p of ['day', 'week', 'month', 'all']) {
    const r = rankPeople(state, p);
    assert.ok(r.every((x) => isWallet(apps, x.addr)), p);
  }
  assert.ok(rankPeople(state, 'day').length <= rankPeople(state, 'week').length);
  assert.ok(rankPeople(state, 'week').length <= rankPeople(state, 'month').length);
  assert.equal(parseRoute('#/people').period, 'week');
  assert.equal(parseRoute('#/people?period=all').period, 'all');
  assert.equal(parseRoute('#/profile/' + W).view, 'latest');
  assert.equal(parseRoute('#/profile/' + W + '?view=apps').view, 'apps');
});

test('search matches app names as you type', () => {
  assert.equal(matchApps(apps, 'swarmvent')[0].name, 'Swarmvent Calendar');
  assert.equal(matchApps(apps, 'imd daily')[0].name, 'IMD Daily');
  assert.deepEqual(matchApps(apps, 'zzzzqqq'), []);
});
