// A site and its app are one thing (site/site-link.mjs, site/sites-store.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderNames, pageTitle } from '../site/site-link.mjs';
import { addLiveSites, applyLinks, jsonRefs, linkLiveSite, loadSites, resetSites, sitesList } from '../site/sites-store.mjs';

const APP = '0xfe324945bf6dd21f293cfadeabf2515a76874055';
const M = '0x1111111111111111111111111111111111111111';
const at = '2026-12-14T10:00:00Z'; const DAY = Math.floor(Date.parse(at) / 86400000);
const row = (host, job) => ({ id: job, status: 'named', url: `https://${host}`, label: host.split('.')[0], blockNumber: 200, namedAt: at, jobId: job });
const meta = { buildBlock: 100, known: [['old-tree.imd.site', 'IMD Christmas Tree', 3, 0, M]] };
const leadOf = (a) => (a === APP ? APP : null);

test('an order text gives the contracts and hosts it names; a page title is the name before its tagline', () => {
  const n = orderNames([`rebuild https://old-tree.imd.site/ for ${APP.toUpperCase().replace('0X', '0x')}.`]);
  assert.deepEqual(n, { addrs: [APP], hosts: ['old-tree.imd.site'] });
  assert.equal(pageTitle('<title>IMD Christmas Tree: hang an ornament with a wish</title>'), 'IMD Christmas Tree');
  assert.equal(pageTitle('<title>Vite + React</title>'), null);
});

test('a live site whose order names one app contract becomes that app\'s update, not a site', async () => {
  resetSites();
  let rows = addLiveSites([row('christmastree.imd.site', 'j1')], meta, []);
  assert.equal(rows[0].k, 'new');
  await linkLiveSite('j1', { objective: `Update the site of ${APP}`, paidBy: M }, { leadOf, meta });
  rows = applyLinks(rows);
  assert.deepEqual([rows[0].app, rows[0].k, rows[0].id], [APP, 'upd', `upd:app:${APP}:${DAY}`]);
});

test('an order naming an existing site of the same wallet makes a new version of it; another wallet\'s does not', async () => {
  for (const [who, k] of [[M, 'upd'], ['0x2222222222222222222222222222222222222222', 'new']]) {
    resetSites();
    const rows = addLiveSites([row('tree.imd.site', 'j2')], meta, []);
    await linkLiveSite('j2', { objective: 'replace https://old-tree.imd.site with a new design', paidBy: who }, { leadOf, meta });
    assert.equal(applyLinks(rows)[0].k, k);
  }
  resetSites();
});

test('the site\'s own files link it and give its name', async () => {
  resetSites();
  const rows = addLiveSites([row('x1.imd.site', 'j3')], meta, []);
  const files = { 'index.html': '<title>My Page</title><script type="module" src="./assets/a.js"></script>', 'assets/a.js': `const C="${APP}"` };
  const fetch = async (u) => { const t = files[u.split('/').slice(5).join('/')]; return { ok: Boolean(t), text: async () => t }; };
  await linkLiveSite('j3', { objective: 'a page', site: { cid: 'b'.repeat(59) } }, { leadOf, meta, fetch });
  const r = applyLinks(rows)[0];
  assert.deepEqual([r.app, r.name], [APP, 'My Page']);
  resetSites();
});

test('a site read before its app is linked once the live read adds the app', async () => {
  resetSites();
  const { readLiveTitles } = await import('../site/home.mjs');
  const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; const NEW = '0x2222222222222222222222222222222222222222';
  const state = { apps: {}, swarmMeta: { buildBlock: 100, known: [] }, swarmRows: [] };
  state.swarmRows = addLiveSites([{ id, jobId: id, status: 'named', url: 'https://new-live-app.imd.site', blockNumber: 200, namedAt: '2026-12-14T12:00:00Z' }], state.swarmMeta, []);
  let calls = 0; let draws = 0;
  const fetchImpl = async () => { calls++; return { ok: true, json: async () => ({ objective: `Website for app ${NEW}` }) }; };
  await readLiveTitles(state, () => draws++, fetchImpl);
  assert.equal(state.swarmRows[0].k, 'new');
  state.apps[NEW] = { name: 'NewLiveApp', launchNumber: 9999 };
  await readLiveTitles(state, () => draws++, fetchImpl);
  assert.equal(calls, 1);
  assert.deepEqual([state.swarmRows[0].k, state.swarmRows[0].app], ['upd', NEW]);
  assert.ok(draws > 0);
});

test('a live-only site replaced at a new address by the same wallet is one site with two versions', async () => {
  resetSites();
  const { sitesList, loadSites } = await import('../site/sites-store.mjs');
  await loadSites(async () => ({ ok: true, json: async () => ({ sites: [] }) }));
  const m = { buildBlock: 100, known: [] };
  const recs = [
    { id: 'j0', jobId: 'j0', url: 'https://old.imd.site', blockNumber: 200, namedAt: '2026-12-14T10:00:00Z', status: 'named' },
    { id: 'j1', jobId: 'j1', url: 'https://new.imd.site', blockNumber: 201, namedAt: '2026-12-14T11:00:00Z', status: 'named' },
  ];
  let rows = addLiveSites(recs, m, []);
  // the newer job answers first: the older site's payer is not known yet
  await linkLiveSite('j1', { objective: 'Replace https://old.imd.site with this new address', paidBy: M }, { leadOf: () => null, meta: m });
  await linkLiveSite('j0', { objective: 'Build my first site', paidBy: M }, { leadOf: () => null, meta: m });
  rows = applyLinks(rows);
  assert.deepEqual(rows.map((r) => [r.k, r.host]).sort(), [['new', 'new.imd.site'], ['upd', 'new.imd.site']]);
  assert.equal(applyLinks(rows).filter((r) => r.k === 'new').length, 1);
  const sites = sitesList().sites;
  assert.equal(sites.length, 1);
  assert.deepEqual([sites[0].host, sites[0].versions.length, sites[0].was], ['new.imd.site', 2, ['old.imd.site']]);
});

test('a deployment JSON the site\'s script names links it to its app and takes it off the sites list', async () => {
  resetSites();
  const SN = '0x6225e2eacdf209fa4c28c14e645135176b805898';
  await loadSites(async () => ({ ok: true, json: async () => ({ sites: [] }) }));
  const m = { buildBlock: 100, known: [] };
  const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const rows = addLiveSites([{ id, jobId: id, status: 'named', url: 'https://sidenotes.imd.site', label: 'sidenotes', blockNumber: 200, namedAt: at }], m, []);
  assert.ok(sitesList().sites.some((s) => s.host === 'sidenotes.imd.site'));
  const files = {
    'index.html': '<title>Sidenotes</title><script type="module" src="./assets/index.js"></script>',
    'assets/index.js': 'fetch("./imd-deployment.json").then(r=>r.json()).then(d=>start(d.contracts));',
    'imd-deployment.json': JSON.stringify({ version: 1, contracts: [{ name: 'Sidenotes', address: SN }] }),
  };
  const trace = [];
  const fetch = async (u) => { const p = u.split('/').slice(5).join('/'); trace.push(p); const t = files[p]; return { ok: Boolean(t), text: async () => t }; };
  await linkLiveSite(id, { objective: 'Build the frontend using its deployment manifest', site: { cid: 'b'.repeat(59) } }, { leadOf: (a) => (a === SN ? SN : null), meta: m, fetch });
  assert.deepEqual(trace, ['index.html', 'assets/index.js', 'imd-deployment.json']);
  const r = applyLinks(rows)[0];
  assert.deepEqual([r.k, r.app, r.name], ['upd', SN, 'Sidenotes']);
  assert.ok(!sitesList().sites.some((s) => s.host === 'sidenotes.imd.site'));
  resetSites();
});

test('only the site\'s own relative JSON paths are read, at most two', () => {
  assert.deepEqual(jsonRefs(['fetch("/imd-deployment.json")', '"https://x.io/a.json" "../b.json" "package.json" `cfg/c.json` "d.json"']), ['imd-deployment.json', 'cfg/c.json']);
  // built from a base, after a call to .json() that is not a file
  assert.deepEqual(jsonRefs(['then(r=>r.json());"a/x.json";fetch(`${e}imd-deployment.json`,{})']), ['imd-deployment.json', 'a/x.json']);
});
