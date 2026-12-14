import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cacheMedia, LIMITS } from '../scripts/cache-media.mjs';
import { decodePng, dimensions, encodePng, sniff } from '../scripts/media/image.mjs';
import { findMints } from '../scripts/media/token.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const scratch = fileURLToPath(new URL('../test/scratch/', import.meta.url));
const swarmvent = '0xa6c835f3791bea91820267155e1291b752128376';
const changeme = '0x23356e4960e00314949049ecf4651bd284294639';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const mint = (id, block) => ({
  app: swarmvent, block, event: 'Transfer', args: { from: '0x' + '0'.repeat(40), tokenId: id },
});

async function scratchSite(t) {
  await mkdir(scratch, { recursive: true });
  const dir = await mkdtemp(join(scratch, 'cache-release-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('shipped cache resolves to small content-addressed raster files and snapshot keys', async () => {
  const [apps, snapshot, media] = await Promise.all(
    ['apps.json', 'events.json', 'media.json'].map((file) => readJson(join(site, file))),
  );
  const mints = findMints(snapshot.events);
  assert.ok(mints.some((m) => m.app === swarmvent && m.tokenId === '1' && m.block === 26531964));
  assert.ok(media[`mint:${swarmvent}:1`]?.src);
  assert.ok(media[`preview:${changeme}`]?.src);
  const mintKeys = new Set(mints.map((m) => `mint:${m.app}:${m.tokenId}`));
  const files = new Map();
  for (const [key, { src, text }] of Object.entries(media)) {
    if (src?.startsWith('media/results/')) continue; // a swarm result's own file (swarm-results.test.mjs)
    assert.ok(key.startsWith('preview:') ? Object.hasOwn(apps, key.slice(8)) : mintKeys.has(key), key);
    assert.ok(text === null || typeof text === 'string', key);
    if (src === null) {
      assert.ok(text?.trim(), key);
      continue;
    }
    assert.match(src, /^media\/[a-f0-9]{64}\.(webp|png|jpg|gif)$/);
    if (files.has(src)) continue;
    const bytes = await readFile(join(site, src));
    assert.equal(src.slice(6, 70), sha256(bytes));
    assert.ok(bytes.length <= LIMITS.smallBytes, src);
    const type = sniff(bytes);
    assert.equal(src.split('.').at(-1), type === 'jpeg' ? 'jpg' : type);
    assert.ok(dimensions(bytes), src);
    files.set(src, bytes.length);
  }
  // media/results/ holds the swarm's result pictures (scripts/results.mjs, results.test below)
  assert.deepEqual((await readdir(join(site, 'media'))).filter((f) => /\.\w+$/.test(f)).sort(),[...files.keys()].map((s) => s.slice(6)).sort());
  assert.ok([...files.values()].reduce((a, b) => a + b, 0) <= LIMITS.totalBytes);
});

test('offline rebuild keeps older artwork and text with a zero fetch limit', async (t) => {
  const dir = await scratchSite(t);
  const media = {
    [`preview:${changeme}`]: { src: null, text: 'Missing preview' },
    [`mint:${swarmvent}:1`]: { src: null, text: 'Saved text' },
    [`mint:${swarmvent}:2`]: { src: `media/${'a'.repeat(64)}.png`, text: null },
    [`mint:${swarmvent}:3`]: { src: `media/${'b'.repeat(64)}.png`, text: null },
  };
  await mkdir(join(dir, 'media'));
  const bytes = encodePng({ width: 2, height: 1, data: Buffer.alloc(8, 255) });
  media[`mint:${swarmvent}:2`].src = `media/${sha256(bytes)}.png`;
  await writeFile(join(dir, media[`mint:${swarmvent}:2`].src), bytes);
  await writeFile(join(dir, 'media.json'), JSON.stringify(media));
  let requests = 0;
  const deny = async () => { requests++; throw new Error('offline'); };
  const { media: rebuilt } = await cacheMedia({
    siteDir: dir, apps: { [changeme]: { name: 'Changeme', previewUrl: 'https://example.org/missing' } },
    events: [mint(1, 1), mint(2, 2), mint(3, 3), mint(4, 4)],
    offline: true, maxMints: 0, fetchImpl: deny, rpc: deny,
  });
  assert.equal(requests, 0);
  assert.deepEqual(rebuilt, {
    [`mint:${swarmvent}:1`]: media[`mint:${swarmvent}:1`],
    [`mint:${swarmvent}:2`]: media[`mint:${swarmvent}:2`],
  });

  const empty = await cacheMedia({ siteDir: dir, offline: true, fetchImpl: deny, rpc: deny });
  assert.deepEqual(empty.media, {});
  assert.equal(requests, 0);
});

test('concurrent copies share one budget reservation and preserve the full image', async (t) => {
  const dir = await scratchSite(t);
  const original = encodePng({ width: 32, height: 8, data: Buffer.alloc(32 * 8 * 4, 255) });
  const expected = encodePng({ width: 16, height: 4, data: Buffer.alloc(16 * 4 * 4, 255) });
  const url = 'https://example.org/preview';
  const { media, stats } = await cacheMedia({
    siteDir: dir,
    apps: { [changeme]: { previewUrl: url }, [swarmvent]: { previewUrl: url } },
    sharp: null,
    limits: { ...LIMITS, maxDim: 16, totalBytes: expected.length },
    fetchImpl: async () => new Response(original),
  });
  assert.deepEqual(stats.failed, []);
  const src = media[`preview:${changeme}`].src;
  assert.equal(media[`preview:${swarmvent}`].src, src);
  assert.equal((await readdir(join(dir, 'media'))).length, 1);
  const decoded = decodePng(await readFile(join(dir, src)));
  assert.deepEqual([decoded.width, decoded.height], [16, 4]);
});

test('the online limit fetches the newest missing mint and keeps prior entries', async (t) => {
  const dir = await scratchSite(t);
  const oldText = { src: null, text: '<b>Saved metadata</b>' };
  const olderKey = `mint:${swarmvent}:1`;
  const newestKey = `mint:${swarmvent}:3`;
  await writeFile(join(dir, 'media.json'), JSON.stringify({ [olderKey]: oldText }));
  const bytes = encodePng({ width: 3, height: 2, data: Buffer.alloc(24, 255) });
  const uri = Buffer.from(`data:image/png;base64,${bytes.toString('base64')}`);
  const word = (value) => value.toString(16).padStart(64, '0');
  const rpcCalls = [];
  const { media } = await cacheMedia({
    siteDir: dir,
    events: [mint(1, 1), mint(3, 3), mint(2, 2)],
    maxMints: 1,
    sharp: null,
    rpc: async (method, [call, block]) => {
      rpcCalls.push({ method, id: BigInt(`0x${call.data.slice(-64)}`), block });
      return `0x${word(32)}${word(uri.length)}${uri.toString('hex').padEnd(Math.ceil(uri.length / 32) * 64, '0')}`;
    },
  });
  assert.deepEqual(rpcCalls, [{ method: 'eth_call', id: 3n, block: '0x3' }]);
  assert.deepEqual(media[olderKey], oldText);
  assert.equal(media[newestKey].text, null);
  assert.deepEqual(dimensions(await readFile(join(dir, media[newestKey].src))), { width: 3, height: 2 });
  assert.equal(Object.keys(media).length, 2);
});
