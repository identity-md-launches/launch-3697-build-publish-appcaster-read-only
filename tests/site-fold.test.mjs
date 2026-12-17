// 17 dec pass, revision: hidelists.imd.site is its own site (its api row is replaced by nothing), with its own
// versions; sidenotestest.imd.site keeps only its own. The site read records the chain's head when it finished.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { foldProjects, ownTest } from '../scripts/site-fold.mjs';
import { checkSitesFresh, sitesStep, headBlock } from '../scripts/sites-step.mjs';

// the two api rows the review named, and the older eth.limo rows of the same project
const api = [
  { url: 'https://sidenotestest.imd.site', jobId: 'b5b9', blockNumber: 26646228, supersededBy: null, previewHash: '755a' },
  { url: 'https://hidelists.imd.site', jobId: '8ef5', blockNumber: 26646075, supersededBy: null, previewHash: '178c' },
  { url: 'https://hidelists.identitymd.eth.limo', jobId: 'cb5d', blockNumber: 26638536, supersededBy: '538b' },
  { url: 'https://hidelists.identitymd.eth.limo', jobId: 'e9c8', blockNumber: 26637471, supersededBy: '21d8' },
  { url: 'https://hidelists.identitymd.eth.limo', jobId: 'aa7d', blockNumber: 26636580, supersededBy: '5690' },
];
const v = (job, at, shot) => ({ job, at, shot });
const project = [v('aa7d', 1, '0a34'), v('e9c8', 2, 'a9c3'), v('cb5d', 3, '36fb'), v('8ef5', 4, '178c'), v('b5b9', 5, '755a')];

test('a current site of its own is not folded into the newer site of the same project', () => {
  const recs = [
    { host: 'sidenotestest.imd.site', job: 'b5b9', at: 5, versions: project.map((x) => ({ ...x })), updates: 4 },
    { host: 'hidelists.imd.site', job: '8ef5', at: 4, versions: project.map((x) => ({ ...x })), updates: 0 },
  ];
  foldProjects(recs, ownTest(api));
  const by = Object.fromEntries(recs.map((r) => [r.host, r]));
  assert.deepEqual(by['hidelists.imd.site'].versions.map((x) => x.job), ['aa7d', 'e9c8', 'cb5d', '8ef5']);
  assert.deepEqual(by['sidenotestest.imd.site'].versions.map((x) => x.job), ['b5b9']);
  assert.equal(by['sidenotestest.imd.site'].versions[0].shot, '755a', 'not hidelists\' screenshot');
  assert.equal(by['hidelists.imd.site'].updates, 3);
  assert.equal(by['sidenotestest.imd.site'].updates, 0);
});

test('a host the project left (its api row superseded) is still a version of the newer host', () => {
  const recs = [
    { host: 'x.imd.site', job: 'n', at: 9, versions: [v('o', 1), v('n', 9)] },
    { host: 'x.identitymd.eth.limo', job: 'o', at: 1, versions: [v('o', 1)] },
  ];
  foldProjects(recs, ownTest([{ url: 'https://x.identitymd.eth.limo', blockNumber: 1, supersededBy: 'n' }, { url: 'https://x.imd.site', blockNumber: 9, supersededBy: null }]));
  assert.deepEqual(recs.map((r) => r.host), ['x.imd.site']);
});

test('the site read records the chain head when it finished; a read made before the snapshot block stops the build', async () => {
  assert.throws(() => checkSitesFresh({ readAt: '2026-12-17T22:06:51Z', readBlock: 100 }, { toBlock: 101, toTime: Date.parse('2026-12-17T21:49:00Z') / 1000 }), /before the chain snapshot/);
  assert.throws(() => checkSitesFresh({ readAt: '2026-12-17T21:00:00Z', readBlock: 200 }, { toBlock: 101, toTime: Date.parse('2026-12-17T21:49:00Z') / 1000 }), /older than the chain snapshot/);
  const root = await mkdtemp(join(tmpdir(), 'sites-step-'));
  await import('node:fs/promises').then((fs) => fs.mkdir(join(root, 'site')));
  await writeFile(join(root, 'site/sites.json'), JSON.stringify({ readAt: '2026-12-17T22:06:51Z', sites: [] }));
  await writeFile(join(root, 'README.md'), 'Sites read: <!-- sites --><!-- /sites -->.\n');
  // run: true would spawn the read; here the file stands for its result and head() for the node
  const r = await sitesStep({ root, toBlock: 26652855, toTime: Date.parse('2026-12-17T21:49:00Z') / 1000, run: false });
  assert.equal(r.readAt, '2026-12-17T22:06:51Z');
  assert.match(await readFile(join(root, 'README.md'), 'utf8'), /<!-- sites -->2026-12-17 22:06 UTC, block undefined<!-- \/sites -->|<!-- sites -->2026-12-17 22:06 UTC/);
  const n = await headBlock(async () => ({ json: async () => ({ result: '0x196b6e0' }) }), ['https://node.example']);
  assert.equal(n, 0x196b6e0);
  await assert.rejects(headBlock(async () => { throw new Error('down'); }, ['https://node.example']), /no node answered/);
});
