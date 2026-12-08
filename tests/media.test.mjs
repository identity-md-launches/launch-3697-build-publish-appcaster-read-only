// node --test tests/media.test.mjs
// Fixtures are generated in memory and written only to a temporary directory,
// never to the public site/media directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cacheMedia } from '../scripts/cache-media.mjs';
import { encodePng, decodePng, sniff, dimensions, makeSmall, fitWithin } from '../scripts/media/image.mjs';
import { resolveUri, isPublicHttps } from '../scripts/media/fetch.mjs';
import { decodeAbiString, parseMetadata, findMints, svgText, encodeUintCall } from '../scripts/media/token.mjs';

const ZERO = '0x0000000000000000000000000000000000000000';
const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const C = '0x' + 'c'.repeat(40);
const USER = '0x' + '1'.repeat(40);

function solid(width, height, rgba = [200, 30, 60, 255]) {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}
const png = (w, h, c) => encodePng(solid(w, h, c));

function abiString(s) {
  const b = Buffer.from(s, 'utf8');
  const pad = Buffer.alloc(Math.ceil(b.length / 32) * 32);
  b.copy(pad);
  return '0x' + (32).toString(16).padStart(64, '0') + b.length.toString(16).padStart(64, '0') + pad.toString('hex');
}

function fakeFetch(routes, calls = []) {
  return async (url, init = {}) => {
    calls.push(url);
    const r = routes[url];
    if (!r) return new Response('nope', { status: 404 });
    if (r.throw) throw new Error(r.throw);
    const headers = { 'content-type': r.type ?? 'application/octet-stream', ...(r.headers || {}) };
    return new Response(r.body, { status: r.status ?? 200, headers });
  };
}

function fakeRpc(uris, calls = []) {
  return async (method, [call, tag]) => {
    calls.push({ method, to: call.to, data: call.data, tag });
    const key = `${call.to}:${call.data}`;
    if (!(key in uris)) throw new Error('execution reverted');
    return abiString(uris[key]);
  };
}
const tokenUriKey = (addr, id) => `${addr}:${encodeUintCall('0xc87b56dd', id)}`;

const mint = (app, id, block, extra = {}) => ({
  app, block, logIndex: 0, tx: '0x' + '9'.repeat(64), time: 1700000000 + block, event: 'Transfer',
  args: { from: ZERO, to: USER, tokenId: String(id) }, person: USER, tokenId: String(id), ...extra,
});

const tmp = () => mkdtemp(join(tmpdir(), 'appcaster-media-'));

test('empty inputs produce an empty mapping and no files', async () => {
  const siteDir = await tmp();
  const { media } = await cacheMedia({ siteDir, fetchImpl: fakeFetch({}), rpc: fakeRpc({}) });
  assert.deepEqual(media, {});
  assert.deepEqual(JSON.parse(await readFile(join(siteDir, 'media.json'), 'utf8')), {});
  assert.deepEqual((await readdir(siteDir)).sort(), ['media.json']);
});

test('png round trip and resize preserve the full aspect ratio', () => {
  const big = png(1600, 400);
  assert.equal(sniff(big), 'png');
  const s = makeSmall(big, { maxDim: 640 });
  assert.equal(s.ext, 'png');
  assert.deepEqual([s.width, s.height], [640, 160]);
  const d = decodePng(s.buf);
  assert.deepEqual([d.width, d.height], [640, 160]);
  assert.deepEqual([...d.data.subarray(0, 4)], [200, 30, 60, 255]);
  const tall = makeSmall(png(300, 1500, [0, 0, 0, 128]), { maxDim: 640 });
  assert.deepEqual([tall.width, tall.height], [128, 640]);
  assert.equal(decodePng(tall.buf).data[3], 128);
  const tiny = makeSmall(png(20, 10));
  assert.deepEqual([tiny.width, tiny.height], [20, 10]); // never enlarged
  assert.deepEqual(fitWithin(1000, 333, 640), { width: 640, height: 213 });
});

test('active, unknown and oversize images are refused', () => {
  const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(sniff(svg), 'svg');
  assert.match(makeSmall(svg).error, /active/);
  assert.match(makeSmall(Buffer.from('<html><body>hi</body></html>')).error, /not an image/);
  // a GIF header claiming 5000x5000 cannot be kept as-is without a decoder
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([0x88, 0x13, 0x88, 0x13]), Buffer.alloc(20)]);
  assert.deepEqual(dimensions(gif), { width: 5000, height: 5000 });
  assert.match(makeSmall(gif).error, /oversize/);
  const smallGif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([0x10, 0, 0x08, 0]), Buffer.alloc(20)]);
  assert.equal(makeSmall(smallGif).ext, 'gif');
});

test('uri resolution only allows public https, ipfs, ar and data', () => {
  assert.equal(resolveUri('http://example.com/a.png'), null);
  assert.equal(resolveUri('https://localhost/a.png'), null);
  assert.equal(resolveUri('https://127.0.0.1/a.png'), null);
  assert.equal(resolveUri('https://192.168.1.2/a.png'), null);
  assert.equal(resolveUri('javascript:alert(1)'), null);
  assert.equal(resolveUri('file:///etc/passwd'), null);
  assert.equal(isPublicHttps('https://user:pw@example.com/'), false);
  const cid = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
  assert.deepEqual(resolveUri(`ipfs://${cid}/1.json`).urls[0], `https://ipfs.io/ipfs/${cid}/1.json`);
  assert.deepEqual(resolveUri(`ipfs://ipfs/${cid}`).urls[0], `https://ipfs.io/ipfs/${cid}`);
  assert.deepEqual(resolveUri(`https://gateway.pinata.cloud/ipfs/${cid}`).urls[1], `https://dweb.link/ipfs/${cid}`);
  const d = resolveUri('data:application/json;base64,' + Buffer.from('{"name":"x"}').toString('base64'));
  assert.equal(d.data.mime, 'application/json');
  assert.equal(d.data.buf.toString(), '{"name":"x"}');
  assert.equal(resolveUri('data:application/json;utf8,{"name":"%41"}').data.buf.toString(), '{"name":"A"}');
});

test('metadata is treated as plain untrusted text', () => {
  const m = parseMetadata(Buffer.from(JSON.stringify({ name: '<b>Hi</b>\u0007', description: 'x'.repeat(1000), image: 'ipfs://foo' })));
  assert.equal(m.image, 'ipfs://foo');
  assert.ok(m.text.startsWith('<b>Hi</b>\n')); // kept as literal text, renderer uses text nodes
  assert.ok(m.text.length <= 280);
  const onchain = parseMetadata(Buffer.from(JSON.stringify({ image_data: '<svg><text x="1">five &amp; words</text></svg>' })));
  assert.equal(onchain.text, 'five & words');
  assert.equal(svgText('<svg><text><tspan>a</tspan> b</text><text>c</text></svg>'), 'a b\nc');
  assert.equal(parseMetadata(Buffer.from('<!doctype html><script>x</script>'), 'text/html').text, '');
  assert.equal(decodeAbiString('0x1234'), null);
  assert.equal(decodeAbiString(abiString('ipfs://x')), 'ipfs://x');
});

test('findMints keeps only NFT mints from the zero address', () => {
  const events = [
    mint(A, 1, 10),
    { ...mint(A, 2, 11), args: { from: USER, to: ZERO, tokenId: '2' } }, // burn/transfer
    { ...mint(A, 0, 12), event: 'Approval' },
    { app: B, block: 13, event: 'Transfer', args: { from: ZERO, to: USER, value: '1000' }, tokenId: null }, // ERC-20
  ];
  assert.deepEqual(findMints(events).map((m) => [m.app, m.tokenId]), [[A, '1']]);
});

test('end to end: previews, mints, repeated ids on distinct contracts, failures, rerun', async () => {
  const siteDir = await tmp();
  const cid = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
  const routes = {
    'https://api.imd.fun/artifacts/prevA': { body: png(1280, 800, [1, 2, 3, 255]), type: 'image/png' },
    'https://api.imd.fun/artifacts/prevC': { status: 404, body: 'missing' },
    [`https://ipfs.io/ipfs/${cid}/1.json`]: { throw: 'gateway timeout' },
    [`https://dweb.link/ipfs/${cid}/1.json`]: { body: JSON.stringify({ name: 'A one', image: 'https://img.example.org/a1.png' }), type: 'application/json' },
    'https://img.example.org/a1.png': { body: png(300, 900, [9, 9, 9, 255]), type: 'text/html' }, // header lies, bytes decide
    'https://meta.example.org/b/1': { body: JSON.stringify({ name: 'B one', image: 'https://img.example.org/b1.png' }) },
    'https://img.example.org/b1.png': { body: png(500, 500, [50, 60, 70, 255]) },
    'https://meta.example.org/b/2': { body: JSON.stringify({ name: 'B two', description: 'too big', image: 'https://img.example.org/huge' }) },
    'https://img.example.org/huge': { body: Buffer.alloc(64), headers: { 'content-length': String(50 * 1024 * 1024) } },
    'https://meta.example.org/b/3': { body: JSON.stringify({ name: 'B three', image: 'https://img.example.org/evil.svg' }) },
    'https://img.example.org/evil.svg': { body: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>', type: 'image/svg+xml' },
    'https://meta.example.org/b/4': { body: JSON.stringify({ name: 'B four', image: 'http://127.0.0.1/x.png' }) },
  };
  const uris = {
    [tokenUriKey(A, 1)]: `ipfs://${cid}/1.json`,
    [tokenUriKey(B, 1)]: 'https://meta.example.org/b/1',
    [tokenUriKey(B, 2)]: 'https://meta.example.org/b/2',
    [tokenUriKey(B, 3)]: 'https://meta.example.org/b/3',
    [tokenUriKey(B, 4)]: 'https://meta.example.org/b/4',
    [tokenUriKey(B, 5)]: 'data:application/json,' + encodeURIComponent(JSON.stringify({ name: 'B five', image_data: '<svg><text>hello</text></svg>' })),
  };
  const apps = {
    [A]: { name: 'Alpha', previewUrl: 'https://api.imd.fun/artifacts/prevA' },
    [B]: { name: 'Beta', previewUrl: null },
    [C]: { name: 'Gamma', previewUrl: 'https://api.imd.fun/artifacts/prevC' },
  };
  const events = { fromBlock: 1, toBlock: 100, blockHash: '0x0', events: [
    mint(A, 1, 20), mint(B, 1, 21), mint(B, 2, 22), mint(B, 3, 23), mint(B, 4, 24), mint(B, 5, 25),
    mint(B, 6, 26), // tokenURI reverts -> no entry
    mint(A, 1, 20), // duplicate log
  ] };
  await writeFile(join(siteDir, 'apps.json'), JSON.stringify(apps));
  await writeFile(join(siteDir, 'events.json'), JSON.stringify(events));
  const rpcCalls = [];
  // sharp: null pins the dependency-free PNG path, so sizes can be decoded below
  const { media } = await cacheMedia({ siteDir, fetchImpl: fakeFetch(routes), rpc: fakeRpc(uris, rpcCalls), sharp: null });

  // previews
  assert.match(media[`preview:${A}`].src, /^media\/[0-9a-f]{64}\.(png|webp)$/);
  assert.equal(media[`preview:${A}`].text, 'Alpha');
  assert.equal(media[`preview:${B}`], undefined); // no previewUrl -> name tile
  assert.equal(media[`preview:${C}`], undefined); // failed preview -> name tile
  const prev = decodePng(await readFile(join(siteDir, media[`preview:${A}`].src)));
  assert.deepEqual([prev.width, prev.height], [480, 300]); // LIMITS.maxDim is 480

  // same token id on two contracts -> two distinct entries and images
  const a1 = media[`mint:${A}:1`], b1 = media[`mint:${B}:1`];
  assert.equal(a1.text, 'A one');
  assert.equal(b1.text, 'B one');
  assert.notEqual(a1.src, b1.src);
  const a1img = decodePng(await readFile(join(siteDir, a1.src)));
  assert.deepEqual([a1img.width, a1img.height], [107, 320]); // 300x900 kept at 1:3, LIMITS.mintDim is 320
  const b1img = decodePng(await readFile(join(siteDir, b1.src)));
  assert.deepEqual([b1img.width, b1img.height], [320, 320]);

  // unavailable / oversize / active / private -> text card
  assert.deepEqual(media[`mint:${B}:2`], { src: null, text: 'B two' }); // a text card keeps the name line
  assert.deepEqual(media[`mint:${B}:3`], { src: null, text: 'B three' });
  assert.deepEqual(media[`mint:${B}:4`], { src: null, text: 'B four' });
  assert.deepEqual(media[`mint:${B}:5`], { src: null, text: 'B five' });
  assert.equal(media[`mint:${B}:6`], undefined);
  for (const v of Object.values(media)) assert.deepEqual(Object.keys(v), ['src', 'text']);

  // tokenURI read at the event block first
  const first = rpcCalls.find((c) => c.to === A);
  assert.equal(first.tag, '0x14');

  // only cached raster files in the media dir, one per distinct image
  const files = (await readdir(join(siteDir, 'media'))).sort();
  assert.equal(files.length, 3);
  assert.ok(files.every((f) => /^[0-9a-f]{64}\.(png|webp)$/.test(f)));
  const onDisk = JSON.parse(await readFile(join(siteDir, 'media.json'), 'utf8'));
  assert.deepEqual(onDisk, media);

  // rerun: cached entries reused without network, stale files pruned
  await writeFile(join(siteDir, 'media', 'f'.repeat(64) + '.png'), png(2, 2));
  const fetchCalls = [];
  const again = await cacheMedia({ siteDir, fetchImpl: fakeFetch(routes, fetchCalls), rpc: fakeRpc(uris), sharp: null });
  assert.equal(again.media[`mint:${A}:1`].src, a1.src);
  assert.equal(again.media[`preview:${A}`].src, media[`preview:${A}`].src);
  assert.ok(!fetchCalls.includes('https://api.imd.fun/artifacts/prevA'));
  assert.ok(!fetchCalls.includes('https://img.example.org/a1.png'));
  assert.equal((await readdir(join(siteDir, 'media'))).length, 3);

  // with sharp, the inline image_data SVG that was a text card is rasterised into a WebP
  const withSharp = await cacheMedia({ siteDir, fetchImpl: fakeFetch(routes), rpc: fakeRpc(uris) });
  assert.match(withSharp.media[`mint:${B}:5`].src, /^media\/[0-9a-f]{64}\.webp$/);
});

test('offline rerun keeps cached entries without touching the network', async () => {
  const siteDir = await tmp();
  await mkdir(join(siteDir, 'media'), { recursive: true });
  const name = 'e'.repeat(64) + '.png';
  await writeFile(join(siteDir, 'media', name), png(4, 2));
  await writeFile(join(siteDir, 'media.json'), JSON.stringify({ [`mint:${A}:7`]: { src: `media/${name}`, text: 't' } }));
  const boom = async () => { throw new Error('network used'); };
  const { media } = await cacheMedia({ siteDir, offline: true, fetchImpl: boom, rpc: boom, events: { events: [mint(A, 7, 5)] }, apps: {} });
  assert.deepEqual(media, { [`mint:${A}:7`]: { src: `media/${name}`, text: 't' } });
});

test('jpeg metadata (EXIF) is stripped losslessly and small jpegs are kept with their shape', async () => {
  const { stripJpeg } = await import('../scripts/media/image.mjs');
  const seg = (m, body) => Buffer.concat([Buffer.from([0xff, m]), Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 255]), body]);
  const sof = Buffer.from([8, 0x03, 0x20, 0x05, 0x00, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]); // 1280 wide, 800 high
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.from('Exif\0\0GPS-SECRET', 'latin1')), seg(0xfe, Buffer.from('comment')),
    seg(0xc0, sof), Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]),
  ]);
  assert.deepEqual(dimensions(jpeg), { width: 1280, height: 800 });
  const s = stripJpeg(jpeg);
  assert.ok(!s.includes(Buffer.from('GPS-SECRET')));
  assert.ok(!s.includes(Buffer.from('comment')));
  assert.ok(s.includes(Buffer.from('JFIF')));
  const small = makeSmall(jpeg);
  assert.equal(small.ext, 'jpg');
  assert.deepEqual([small.width, small.height], [1280, 800]);
  assert.match(makeSmall(jpeg, { maxBytes: 10 }).error, /oversize/);
});
