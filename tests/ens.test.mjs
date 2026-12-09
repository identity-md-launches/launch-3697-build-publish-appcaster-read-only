// Offline tests for ENS names checked both ways. Every eth_call is a stub.
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak256 } from '../site/codec/keccak.mjs';
import {
  ENS_REGISTRY, SEL_RESOLVER, SEL_NAME, SEL_ADDR, BATCH,
  namehash, normalizeName, reverseNode, decodeString, resolveNames, clearCache,
} from '../site/ens.mjs';

const RPC = 'https://rpc.example';
const RESOLVER = '0x' + 'a'.repeat(40);
const W = (c) => '0x' + c.repeat(40);

const word = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
const addrWord = (a) => '0x' + word(a);
function strResult(s) {
  const bytes = Buffer.from(s, 'utf8');
  const data = bytes.toString('hex');
  const padded = data.padEnd(Math.ceil(data.length / 64) * 64 || 64, '0');
  return '0x' + word('20') + word(bytes.length.toString(16)) + padded;
}

// records: { reverse: {addr: name}, forward: {name: addr}, fail: Set of addr whose name() call errors }
function stubChain({ reverse = {}, forward = {}, failName = new Set(), noReverseResolver = new Set() } = {}) {
  const calls = [];
  const byNode = new Map();
  for (const a of Object.keys(reverse)) byNode.set(reverseNode(a), { kind: 'rev', a });
  for (const n of Object.keys(forward)) byNode.set(namehash(n), { kind: 'fwd', n });
  const fetch = async (url, opts) => {
    assert.equal(url, RPC);
    const body = JSON.parse(opts.body);
    assert.equal(body.method, 'eth_call');
    const [{ to, data }, tag] = body.params;
    assert.equal(tag, 'latest');
    const sel = data.slice(0, 10);
    const node = '0x' + data.slice(10);
    calls.push({ to, sel, node });
    const rec = byNode.get(node);
    const reply = (result) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: body.id, result }) });
    if (to === ENS_REGISTRY && sel === SEL_RESOLVER) {
      if (!rec || (rec.kind === 'rev' && noReverseResolver.has(rec.a))) return reply(addrWord('0'));
      return reply(addrWord(RESOLVER));
    }
    if (to === RESOLVER && sel === SEL_NAME) {
      if (rec && failName.has(rec.a)) return { ok: false, status: 502, text: async () => 'bad gateway' };
      return reply(strResult(rec ? reverse[rec.a] : ''));
    }
    if (to === RESOLVER && sel === SEL_ADDR) return reply(addrWord(rec ? forward[rec.n] : '0'));
    throw new Error('unexpected call ' + to + ' ' + sel);
  };
  return { fetch, calls };
}

test('selectors are keccak256 of their signatures', () => {
  assert.equal(SEL_RESOLVER, keccak256('resolver(bytes32)').slice(0, 10));
  assert.equal(SEL_NAME, keccak256('name(bytes32)').slice(0, 10));
  assert.equal(SEL_ADDR, keccak256('addr(bytes32)').slice(0, 10));
});

test('namehash matches EIP-137 vectors', () => {
  assert.equal(namehash(''), '0x' + '0'.repeat(64));
  assert.equal(namehash('eth'), '0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae');
  assert.equal(namehash('foo.eth'), '0xde9b09fd7c5f901e23a3f19fecc54828e9c848539801e86591bd9801b019f84f');
});

test('normalizeName applies ENSIP-15 and refuses invalid names', () => {
  assert.equal(normalizeName('Vitalik.ETH'), 'vitalik.eth');
  assert.equal(normalizeName('a-b.sub.eth'), 'a-b.sub.eth');
  assert.equal(normalizeName('café.eth'), 'café.eth');
  assert.equal(normalizeName('CAFÉ.eth'), 'café.eth');
  assert.equal(normalizeName('ünï.eth'), 'ünï.eth');
  for (const bad of ['', 'eth', 'f oo.eth', '<b>x</b>.eth', 'a..eth', '.eth', 'x.eth.', 'x_y.eth', null]) {
    assert.equal(normalizeName(bad), null, String(bad));
  }
});

test('decodeString reads an ABI string and rejects truncated data', () => {
  assert.equal(decodeString(strResult('hello.eth')), 'hello.eth');
  assert.equal(decodeString('0x'), '');
  assert.throws(() => decodeString('0x' + word('20')));
});

test('one wallet verified both ways: calls in order', async () => {
  clearCache();
  const a = W('1');
  const { fetch, calls } = stubChain({ reverse: { [a]: 'Alice.eth' }, forward: { 'alice.eth': a } });
  const names = await resolveNames([a.toUpperCase().replace('0X', '0x')], { rpcUrl: RPC, fetch });
  assert.deepEqual(names, { [a]: 'alice.eth' });
  assert.deepEqual(calls.map((c) => [c.to, c.sel, c.node]), [
    [ENS_REGISTRY, SEL_RESOLVER, reverseNode(a)],
    [RESOLVER, SEL_NAME, reverseNode(a)],
    [ENS_REGISTRY, SEL_RESOLVER, namehash('alice.eth')],
    [RESOLVER, SEL_ADDR, namehash('alice.eth')],
  ]);
});

test('forward mismatch: name points at another wallet, so it is left out', async () => {
  clearCache();
  const a = W('2');
  const { fetch } = stubChain({ reverse: { [a]: 'bob.eth' }, forward: { 'bob.eth': W('3') } });
  assert.deepEqual(await resolveNames([a], { rpcUrl: RPC, fetch }), {});
});

test('refused name: reverse record that is not a plain .eth name is never looked up forward', async () => {
  clearCache();
  const a = W('4');
  const { fetch, calls } = stubChain({ reverse: { [a]: '<img src=x>.eth' }, forward: {} });
  assert.deepEqual(await resolveNames([a], { rpcUrl: RPC, fetch }), {});
  assert.equal(calls.length, 2);
});

test('no reverse resolver: left out after one call', async () => {
  clearCache();
  const a = W('5');
  const { fetch, calls } = stubChain({ reverse: { [a]: 'x.eth' }, noReverseResolver: new Set([a]) });
  assert.deepEqual(await resolveNames([a], { rpcUrl: RPC, fetch }), {});
  assert.equal(calls.length, 1);
});

test('failed call leaves only that wallet out, and is asked again next time', async () => {
  clearCache();
  const ok = W('6');
  const bad = W('7');
  const chain = stubChain({
    reverse: { [ok]: 'ok.eth', [bad]: 'bad.eth' },
    forward: { 'ok.eth': ok, 'bad.eth': bad },
    failName: new Set([bad]),
  });
  assert.deepEqual(await resolveNames([ok, bad], { rpcUrl: RPC, fetch: chain.fetch }), { [ok]: 'ok.eth' });
  const healed = stubChain({ reverse: { [bad]: 'bad.eth' }, forward: { 'bad.eth': bad } });
  assert.deepEqual(await resolveNames([ok, bad], { rpcUrl: RPC, fetch: healed.fetch }), { [ok]: 'ok.eth', [bad]: 'bad.eth' });
  // ok came from memory: only the failed wallet was asked again
  assert.ok(healed.calls.every((c) => c.node !== reverseNode(ok)));
});

test('answers are kept in memory, including "no name"', async () => {
  clearCache();
  const a = W('8');
  const none = W('9');
  const chain = stubChain({ reverse: { [a]: 'kept.eth' }, forward: { 'kept.eth': a } });
  await resolveNames([a, none], { rpcUrl: RPC, fetch: chain.fetch });
  const n = chain.calls.length;
  assert.deepEqual(await resolveNames([a, none, a], { rpcUrl: RPC, fetch: chain.fetch }), { [a]: 'kept.eth' });
  assert.equal(chain.calls.length, n);
});

test('asks a few wallets at a time and ignores junk input', async () => {
  clearCache();
  let inFlight = 0;
  let peak = 0;
  const inner = stubChain({});
  const fetch = async (u, o) => {
    inFlight++; peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 2));
    try { return await inner.fetch(u, o); } finally { inFlight--; }
  };
  const many = Array.from({ length: 10 }, (_, i) => '0x' + (i + 1).toString(16).padStart(40, '0'));
  const out = await resolveNames([...many, 'nope', null, '0x' + '0'.repeat(40)], { rpcUrl: RPC, fetch });
  assert.deepEqual(out, {});
  assert.ok(peak <= BATCH, `peak ${peak}`);
  assert.equal(inner.calls.length, 10);
});
