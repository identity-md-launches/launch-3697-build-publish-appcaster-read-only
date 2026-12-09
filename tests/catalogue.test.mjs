// node --test tests/catalogue.test.mjs
// Offline: every network call is a stub. Covers pagination, duplicate launch ids,
// site ambiguity, a missing ABI, a failed refresh and preservation of reviewed text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  API, SOURCIFY, SOURCIFY_QUERY, fetchLaunches, launchesToApps, joinSites, abiFromSourcify, fetchAbis,
  mergePrior, build, repoSlug, keepLaunch,
} from '../scripts/catalogue.mjs';

const A1 = '0x' + '1'.repeat(40);
const A2 = '0x' + '2'.repeat(40);
const A3 = '0x' + '3'.repeat(40);
const A4 = '0x' + '4'.repeat(40);
const HOOK = '0x' + '5'.repeat(40);
const TX = (n) => '0x' + String(n).repeat(64).slice(0, 64);

const launch = (n, extra = {}) => ({
  id: `id-${n}`, launchNumber: n, kind: 'evm_contracts', status: 'live', chainId: 1,
  sourceRepoUrl: `https://github.com/identity-md-launches/launch-${n}-app${n}`,
  artifacts: [], createdAt: '2026-12-01T00:00:00.000Z', ...extra,
});

const ABI = [{ type: 'event', name: 'Contributed', inputs: [] }];
const sourcifyBody = (abi) => ({ status: 'full', files: [{ name: 'metadata.json', path: 'x/metadata.json', content: JSON.stringify({ output: { abi } }) }] });

function stubFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push(url);
    for (const [k, v] of Object.entries(routes)) {
      if (url === k) {
        if (v instanceof Error) throw v;
        if (v === 404) { if (opts.allow404) return null; throw new Error('HTTP 404'); }
        return typeof v === 'function' ? v() : v;
      }
    }
    throw new Error('unrouted ' + url);
  };
  fn.calls = calls;
  return fn;
}

test('pagination follows before=<oldest launchNumber> and keeps duplicate ids once', async () => {
  const p1 = [launch(10), launch(9), launch(8)];
  const p2 = [launch(8), launch(7)]; // 8 repeats across pages
  const f = stubFetch({
    [`${API}/launches?limit=3`]: { launches: p1 },
    [`${API}/launches?limit=3&before=8`]: { launches: p2 },
    [`${API}/launches?limit=3&before=7`]: { launches: [] },
  });
  const r = await fetchLaunches(f, { limit: 3 });
  assert.deepEqual(r.launches.map((l) => l.launchNumber), [10, 9, 8, 7]);
  assert.equal(r.duplicates, 1);
  assert.equal(r.pages, 3);
});

test('pagination stops when a page adds nothing new', async () => {
  const f = stubFetch({
    [`${API}/launches?limit=2`]: { launches: [launch(5), launch(4)] },
    [`${API}/launches?limit=2&before=4`]: { launches: [launch(5), launch(4)] },
  });
  const r = await fetchLaunches(f, { limit: 2 });
  assert.equal(r.launches.length, 2);
  assert.equal(r.pages, 2);
});

test('filters to live chain 1 non-custom_token; multi-contract launches share launchNumber', () => {
  const ls = [
    launch(1, { artifacts: [{ name: 'Alpha', address: A1.toUpperCase().replace('0X', '0x'), txHash: TX(1), blockNumber: 100 }, { name: 'AlphaVault', address: A2, txHash: TX(1), blockNumber: 100 }] }),
    launch(2, { chainId: 11155111, artifacts: [{ name: 'X', address: A3 }] }),
    launch(3, { status: 'parked', artifacts: [{ name: 'X', address: A3 }] }),
    launch(4, { kind: 'custom_token', artifacts: [{ name: 'X', address: A3 }] }),
    launch(5, { kind: 'univ4_hook', artifacts: [{ name: 'Guard', address: HOOK, txHash: TX(5), blockNumber: 5 }] }),
    launch(6, { kind: 'univ4_hook', artifacts: [{ name: 'Guard', address: HOOK, txHash: TX(6), blockNumber: 6 }] }),
  ];
  assert.equal(ls.filter(keepLaunch).length, 3);
  const { apps, skipped, duplicateContracts } = launchesToApps(ls);
  assert.deepEqual(Object.keys(apps).sort(), [A1, A2, HOOK].sort());
  assert.equal(apps[A1].launchNumber, 1);
  assert.equal(apps[A2].launchNumber, 1);
  assert.equal(apps[A1].launchTx, TX(1));
  assert.equal(apps[A1].launchBlock, 100);
  assert.equal(apps[A1].siteUrl, null);
  assert.equal(apps[A1].description, null);
  assert.deepEqual(apps[A1].templates, {});
  assert.deepEqual(skipped, { notLive: 1, otherChain: 1, customToken: 1, noContracts: 0 });
  assert.equal(apps[HOOK].launchNumber, 5);
  assert.deepEqual(apps[HOOK].sharedWith, [6]);
  assert.equal(duplicateContracts.length, 1);
  assert.equal(repoSlug('https://github.com/o/launch-3652-flashloanarbitrage'), 'flashloanarbitrage');
});

test('site join: unique match kept, ambiguous match and taken-down sites dropped', () => {
  const { apps } = launchesToApps([
    launch(1, { sourceRepoUrl: 'https://github.com/o/launch-1-five-words', artifacts: [{ name: 'FiveWords', address: A1 }] }),
    launch(2, { sourceRepoUrl: 'https://github.com/o/launch-2-picks', artifacts: [{ name: 'ImdPicks', address: A2 }] }),
    launch(3, { sourceRepoUrl: 'https://github.com/o/launch-3-gone', artifacts: [{ name: 'Gone', address: A3 }] }),
  ]);
  const sites = [
    { label: 'fivewords', url: 'https://fivewords.imd.site', previewHash: 'ab'.repeat(32), status: 'named' },
    { label: 'imdpicks', url: 'https://imdpicks.imd.site', previewHash: 'cd'.repeat(32), status: 'named' },
    { label: 'imd-picks', url: 'https://imd-picks.imd.site', previewHash: 'ef'.repeat(32), status: 'named' },
    { label: 'gone', url: 'https://gone.imd.site', status: 'named', takenDownAt: '2026-01-01' },
    { label: 'orphan', url: 'https://orphan.imd.site', status: 'named' },
  ];
  const r = joinSites(apps, sites, {});
  assert.equal(apps[A1].siteUrl, 'https://fivewords.imd.site');
  assert.equal(apps[A1].previewUrl, `${API}/artifacts/${'ab'.repeat(32)}`);
  assert.equal(apps[A2].siteUrl, null, 'two sites for one launch is ambiguous');
  assert.equal(apps[A3].siteUrl, null, 'taken-down site not used');
  assert.deepEqual(r.ambiguous, [{ launchNumber: 2, sites: ['imdpicks', 'imd-picks'] }]);
  assert.ok(r.unmatchedSites.includes('orphan'));
  // an explicit mapping resolves the ambiguity
  joinSites(apps, sites, { 2: 'imdpicks' });
  assert.equal(apps[A2].siteUrl, 'https://imdpicks.imd.site');
});

test('one site label shared by two launches is ambiguous', () => {
  const { apps } = launchesToApps([
    launch(1, { sourceRepoUrl: 'https://github.com/o/launch-1-ctx', artifacts: [{ name: 'Same', address: A1 }] }),
    launch(2, { sourceRepoUrl: 'https://github.com/o/launch-2-ctx', artifacts: [{ name: 'Same', address: A2 }] }),
  ]);
  const r = joinSites(apps, [{ label: 'same', url: 'https://same.imd.site', status: 'named' }], {});
  assert.equal(apps[A1].siteUrl, null);
  assert.equal(apps[A2].siteUrl, null);
  assert.equal(r.matched, 0);
  assert.equal(r.ambiguous.length, 2);
});

test('missing ABI leaves the app visible; prior ABI reused; failure keeps prior', async () => {
  assert.deepEqual(abiFromSourcify(sourcifyBody(ABI)), ABI);
  assert.equal(abiFromSourcify({ files: [] }), null);
  const f = stubFetch({
    [SOURCIFY + A1 + SOURCIFY_QUERY]: sourcifyBody(ABI),
    [SOURCIFY + A2 + SOURCIFY_QUERY]: 404,
    [SOURCIFY + A3 + SOURCIFY_QUERY]: new Error('HTTP 500'),
    [SOURCIFY + A4 + SOURCIFY_QUERY]: new Error('HTTP 500'),
  });
  const r = await fetchAbis([A1, A2, A3, A4], f, { [A3]: ABI });
  assert.deepEqual(r.abis[A1], ABI);
  assert.equal(r.abis[A2], undefined);
  assert.deepEqual(r.missing, [A2]);
  assert.deepEqual(r.abis[A3], ABI, 'failed lookup keeps the prior ABI');
  assert.deepEqual(r.failed, [A4]);
  const r2 = await fetchAbis([A3], f, { [A3]: ABI });
  assert.ok(!f.calls.slice(4).includes(SOURCIFY + A3 + SOURCIFY_QUERY), 'prior ABI not refetched');
  assert.deepEqual(r2.abis[A3], ABI);
  let t = 0;
  const r3 = await fetchAbis([A1, A2], f, {}, { budgetMs: 5, now: () => (t += 10) });
  assert.deepEqual(r3.unchecked, [A1, A2]);
});

test('build end to end: reviewed text and site overrides survive a rebuild', async () => {
  const ls = [
    launch(20, { sourceRepoUrl: 'https://github.com/o/launch-20-workflow', artifacts: [{ name: 'Changeme', address: A1, txHash: TX(2), blockNumber: 255 }] }),
    launch(21, { artifacts: [{ name: 'NoAbi', address: A2, txHash: TX(3), blockNumber: 256 }] }),
  ];
  const f = stubFetch({
    [`${API}/launches?limit=500`]: { launches: ls },
    [`${API}/launches?limit=500&before=20`]: { launches: [] },
    [`${API}/sites`]: { sites: [{ label: 'changeme', url: 'https://changeme.imd.site/', previewHash: 'aa'.repeat(32), status: 'named' }] },
    [SOURCIFY + A1 + SOURCIFY_QUERY]: sourcifyBody(ABI),
    [SOURCIFY + A2 + SOURCIFY_QUERY]: 404,
  });
  const rpc = async (batch) => batch.map((q) => ({ id: q.id, result: { timestamp: '0x' + (1700000000 + parseInt(q.params[0], 16)).toString(16) } }));
  const prior = { [A2]: { name: 'NoAbi', launchNumber: 21, description: 'reviewed line', templates: { Foo: '{x} did foo' }, siteUrl: 'https://manual.example', siteOverride: true } };
  const { apps, abis, report } = await build({ fetchJson: f, rpcCall: rpc, priorApps: prior, priorAbis: {} });
  assert.equal(apps[A1].siteUrl, 'https://changeme.imd.site');
  assert.equal(apps[A1].launchTime, 1700000255);
  assert.equal(apps[A1].maker, '0xb9aae5df8205c0393e58782cd437bdeb94f1421d');
  assert.equal(apps[A1].templates.Contributed, '{contributor} made a wish: {wish}');
  assert.ok(apps[A2], 'app without ABI stays');
  assert.equal(abis[A2], undefined);
  assert.equal(apps[A2].maker, null, 'no guessed maker');
  assert.equal(apps[A2].description, 'reviewed line');
  assert.equal(apps[A2].templates.Foo, '{x} did foo');
  assert.equal(apps[A2].siteUrl, 'https://manual.example');
  assert.deepEqual(report.abis.missing, [A2]);
  assert.deepEqual(Object.keys(apps), [A2, A1], 'newest launch first');
});

test('failed launch fetch rejects so the CLI keeps prior files', async () => {
  const f = stubFetch({ [`${API}/launches?limit=500`]: new Error('HTTP 503') });
  await assert.rejects(build({ fetchJson: f, rpcCall: async () => [] }), /503/);
});

test('mergePrior keeps prior apps whose launch was not returned, drops ones reported gone', () => {
  const apps = {};
  mergePrior(apps, { [A1]: { launchNumber: 1 }, [A2]: { launchNumber: 2 } }, { knownLaunchNumbers: new Set([2]) });
  assert.ok(apps[A1]);
  assert.equal(apps[A2], undefined);
});

test('committed apps.json / abis.json follow the shared shape', () => {
  const apps = JSON.parse(fs.readFileSync(new URL('../site/apps.json', import.meta.url)));
  const abis = JSON.parse(fs.readFileSync(new URL('../site/abis.json', import.meta.url)));
  const keys = ['name', 'launchNumber', 'launchBlock', 'launchTime', 'launchTx', 'siteUrl', 'sourceRepoUrl', 'previewUrl', 'description', 'templates'];
  for (const [addr, a] of Object.entries(apps)) {
    assert.match(addr, /^0x[0-9a-f]{40}$/);
    for (const k of keys) assert.ok(k in a, `${addr} lacks ${k}`);
    assert.equal(typeof a.templates, 'object');
    if (a.launchBlock != null) assert.equal(typeof a.launchBlock, 'number');
    if (a.launchTime != null) assert.equal(typeof a.launchTime, 'number');
    if (a.launchTx != null) assert.match(a.launchTx, /^0x[0-9a-f]{64}$/);
    if (a.maker != null) assert.equal(a.maker, '0xb9aae5df8205c0393e58782cd437bdeb94f1421d');
  }
  for (const [addr, abi] of Object.entries(abis)) {
    assert.ok(apps[addr], `abi for unknown contract ${addr}`);
    assert.ok(Array.isArray(abi));
  }
});
