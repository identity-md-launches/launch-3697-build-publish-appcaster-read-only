// Offline tests for ENS names through the Universal Resolver, checked both ways. Every call is a stub.
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak256 } from '../site/codec/keccak.mjs';
import {
  SEL_RESOLVE, SEL_REVERSE, SEL_ADDR, ERR_OFFCHAIN, BATCH, UNIVERSAL_RESOLVER,
  namehash, normalizeName, decodeString, dnsEncode, resolveNames, resolveOne, lookupName, clearCache,
} from '../site/ens.mjs';
import { stubUR } from './ur-stub.mjs';

const PEG = '0xb9aae5df8205c0393e58782cd437bdeb94f1421d';
const DUDE = '0x887b86b6b6957f7bbea88b8cefd392f39236a88c';
const TAYLOR = '0xfe35e15be885750d9b2363cbb6abdd57ac9c4c40';
const W = (c) => '0x' + c.repeat(40);
const opts = (s) => ({ rpcUrl: 'https://rpc.example', fetch: s.fetch });

test('selectors are keccak256 of their signatures; the resolver is the mainnet Universal Resolver', () => {
  assert.equal(SEL_RESOLVE, keccak256('resolve(bytes,bytes)').slice(0, 10));
  assert.equal(SEL_REVERSE, keccak256('reverse(bytes,uint256)').slice(0, 10));
  assert.equal(SEL_ADDR, keccak256('addr(bytes32)').slice(0, 10));
  assert.equal(ERR_OFFCHAIN, keccak256('OffchainLookup(address,string[],bytes,bytes4,bytes)').slice(0, 10));
  assert.equal(UNIVERSAL_RESOLVER, '0xeeeeeeee14d718c2b47d9923deab1335e144eeee');
});

test('namehash matches EIP-137 vectors; dnsEncode is DNS wire format', () => {
  assert.equal(namehash(''), '0x' + '0'.repeat(64));
  assert.equal(namehash('eth'), '0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae');
  assert.equal(namehash('foo.eth'), '0xde9b09fd7c5f901e23a3f19fecc54828e9c848539801e86591bd9801b019f84f');
  assert.equal(dnsEncode('pegzeus.eth'), '0x077065677a6575730365746800');
});

test('normalizeName applies ENSIP-15 and refuses invalid names', () => {
  assert.equal(normalizeName('Café.eth'), 'café.eth');
  assert.equal(normalizeName('PegZeus.ETH'), 'pegzeus.eth');
  assert.equal(normalizeName('x y.eth'), null);
  assert.equal(normalizeName('eth'), null);
  assert.equal(normalizeName(''), null);
});

test('decodeString reads an ABI string and rejects truncated data', () => {
  const s = '0x' + '20'.padStart(64, '0') + '3'.padStart(64, '0') + Buffer.from('abc').toString('hex').padEnd(64, '0');
  assert.equal(decodeString(s), 'abc');
  assert.throws(() => decodeString('0x1234'));
});

test('an ENSv2 name (pegzeus.eth) shows: reverse through the Universal Resolver, then forward back', async () => {
  clearCache();
  const s = stubUR({ reverse: { [PEG]: 'pegzeus.eth' }, forward: { 'pegzeus.eth': PEG } });
  assert.equal(await resolveOne(PEG, opts(s)), 'pegzeus.eth');
  assert.deepEqual(s.calls.map((c) => c.kind), ['reverse', 'resolve']);
});

test('older names keep working: hisdudeness.eth and taylor.fyi', async () => {
  clearCache();
  const s = stubUR({ reverse: { [DUDE]: 'hisdudeness.eth', [TAYLOR]: 'taylor.fyi' }, forward: { 'hisdudeness.eth': DUDE, 'taylor.fyi': TAYLOR } });
  assert.deepEqual(await resolveNames([DUDE, TAYLOR.toUpperCase().replace('0X', '0x')], opts(s)), { [DUDE]: 'hisdudeness.eth', [TAYLOR]: 'taylor.fyi' });
});

test('forward mismatch: a name that points at another wallet is left out', async () => {
  clearCache();
  const s = stubUR({ reverse: { [W('1')]: 'pegzeus.eth' }, forward: { 'pegzeus.eth': PEG } });
  assert.deepEqual(await resolveNames([W('1')], opts(s)), {});
});

test('no primary name: left out after one call', async () => {
  clearCache();
  const s = stubUR({});
  assert.deepEqual(await resolveNames([W('2')], opts(s)), {});
  assert.equal(s.calls.length, 1);
});

test('an invalid primary name is never looked up forward', async () => {
  clearCache();
  const s = stubUR({ reverse: { [W('3')]: 'bad name.eth' } });
  assert.deepEqual(await resolveNames([W('3')], opts(s)), {});
  assert.deepEqual(s.calls.map((c) => c.kind), ['reverse']);
});

test('CCIP-Read (EIP-3668): an OffchainLookup is answered by the gateway and the callback', async () => {
  clearCache();
  const s = stubUR({ reverse: { [W('4')]: 'off.eth' }, forward: { 'off.eth': W('4') }, offchain: new Set(['off.eth']) });
  assert.equal(await resolveOne(W('4'), opts(s)), 'off.eth');
  assert.deepEqual(s.calls.map((c) => c.kind), ['reverse', 'resolve', 'gateway', 'callback']);
});

test('a failed call leaves only that wallet out, and it is asked again next time', async () => {
  clearCache();
  const s = stubUR({ reverse: { [PEG]: 'pegzeus.eth', [DUDE]: 'hisdudeness.eth' }, forward: { 'pegzeus.eth': PEG, 'hisdudeness.eth': DUDE }, fail: new Set([DUDE]) });
  assert.deepEqual(await resolveNames([PEG, DUDE], opts(s)), { [PEG]: 'pegzeus.eth' });
  const n = s.calls.filter((c) => c.addr === DUDE).length;
  await resolveNames([PEG, DUDE], opts(s));
  assert.equal(s.calls.filter((c) => c.addr === DUDE).length, n + 1);
  assert.equal(s.calls.filter((c) => c.addr === PEG).length, 1); // remembered
});

test('asks a few wallets at a time and ignores junk input', async () => {
  clearCache();
  const s = stubUR({});
  await resolveNames(['junk', null, '0x' + '0'.repeat(40), ...Array.from({ length: BATCH + 1 }, (_, i) => W(String(i + 5)))], opts(s));
  assert.equal(s.calls.length, BATCH + 1);
});

test('search lookups: found, none (ResolverNotFound), invalid, failed', async () => {
  const s = stubUR({ forward: { 'pegzeus.eth': PEG } });
  assert.deepEqual(await lookupName('PegZeus.eth', opts(s)), { status: 'found', name: 'pegzeus.eth', address: PEG });
  assert.equal((await lookupName('nobody-here.eth', opts(s))).status, 'none');
  assert.equal((await lookupName('x y.eth', { fetch: () => { throw new Error('asked'); } })).status, 'invalid');
  await assert.rejects(lookupName('pegzeus.eth', { rpcUrl: 'x', fetch: async () => ({ ok: false, status: 502, text: async () => 'down' }) }));
});
