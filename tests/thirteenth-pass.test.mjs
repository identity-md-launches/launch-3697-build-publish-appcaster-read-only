// Revision of the small fix pass: the reviewer's findings, reproduced as tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { printedIssue, setIssueReader, swarmRowText } from '../site/feed.mjs';
import { previewActivity, recheckMint, deliveredWork, resultPic, upkeepBelowHead, everythingFeed, isTradeEvent } from '../site/home.mjs';
import { sentenceForms, appData } from '../site/views.mjs';
import { addLiveSites, applyJobTitles, untitledLiveJobs, setJobTitle, resetSites, sitesList, loadSites } from '../site/sites-store.mjs';
import { liveResultPicture } from '../site/live.mjs';
import { addResults } from '../site/actors.mjs';
import { fillMint } from '../site/mint-picture.mjs';

const DAILY = '0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5';
const ROUTE = '0xfa530b7f1557f944b7f028d0a0cc0505ece84b61';
const W = (n) => `0x${String(n).repeat(40).slice(0, 40)}`;
const T = (n) => `0x${String(n).padStart(64, '0')}`;
const R = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url)));

test('issue numbers come from each token\'s own name, never a neighbour\'s offset', () => {
  // ids 16, 17, 18 print 16, 17, 18 (read from their tokens); 19 onwards print id + 1
  for (const [id, n] of [['16', '16'], ['17', '17'], ['18', '18'], ['19', '20'], ['46', '47'], ['47', '48'], ['48', '49']]) {
    assert.equal(printedIssue(id, {}, DAILY), n, `issue id ${id}`);
    assert.equal(printedIssue(id, {}, ROUTE), n, `paper route issue id ${id}`);
  }
  // an issue whose name is not known: no guess (the row shows the event's id) and one live read of that token
  const asked = [];
  setIssueReader((app, id) => asked.push(`${app}:${id}`));
  assert.equal(printedIssue('77', {}, DAILY), null);
  assert.equal(printedIssue('77', {}, ROUTE), null);
  assert.deepEqual(asked, [`${DAILY}:77`]);
  // once read, the token's own name gives the number
  assert.equal(printedIssue('77', { [`mint:${DAILY}:77`]: { text: 'The IMD Daily | Issue #78 | x' } }, ROUTE), '78');
  setIssueReader(null);
});

test('plain trades never count in "N this week", sentence forms or the live strip', () => {
  const app = W(4);
  const apps = { [app]: { name: 'Pool', templates: { FeeTaken: '{seller} sold through the {app} pool', Moved: '{who} moved' } } };
  const trade = { kind: 'event', app, event: 'FeeTaken', tx: T(1), logIndex: 0, block: 10, time: 1000, args: { seller: W(5) } };
  const move = { kind: 'event', app, event: 'Moved', tx: T(2), logIndex: 0, block: 11, time: 1001, args: { who: W(6) } };
  assert.equal(isTradeEvent(trade, apps), true);
  assert.deepEqual(previewActivity({ activity: {} }, [trade], 1000, apps), {});
  assert.deepEqual(previewActivity({ activity: {} }, [trade, move], 1001, apps), { [app]: 1 });
  const forms = sentenceForms({ apps, now: 1100 }, app, [trade, move]);
  assert.deepEqual(forms.map((f) => f.text), ['moved']);
  // the built weekly count is the bundled export's: Shift Token (only trades this week) shows 0
  const shift = R('dist/data/app/0xe5e58e53d0bb204aa62c995a6c8cc8a48e60c3ac.json');
  assert.equal(shift.stats.week, 0);
  // a live trade does not raise the built count
  const d = appData({ apps, events: [trade, move], now: 1100, snapTo: 5, pre: { app: { [app]: { stats: { events: 0, mints: 0, people: 0, week: 0 } } } } }, app);
  assert.equal(d.week, 1);
});

test('a live site update carries its job title into the day row and the site page', () => {
  resetSites();
  const at = (h, m) => new Date(Date.UTC(2026, 11, 9, h, m)).toISOString();
  const built = [{ id: 'upd:demo.imd.site:20796', host: 'demo.imd.site', name: 'demo', k: 'upd', t: Date.parse(at(1, 0)) / 1000, n: 6,
    jt: ['a', 'b', 'c', 'd', 'e', 'f'], job: 'x' }];
  const rows = [{ id: 'r1', status: 'named', url: 'https://demo.imd.site', blockNumber: 200, namedAt: at(3, 0), jobId: '216de68d-f3e9-45f4-992a-b822afa41cc9' }];
  let out = addLiveSites(rows, { buildBlock: 100, known: [['demo.imd.site', 'demo', 6, 0]] }, built);
  const row = () => out.find((r) => r.id === 'upd:demo.imd.site:20796');
  assert.equal(row().n, 7);
  assert.deepEqual(untitledLiveJobs(), ['216de68d-f3e9-45f4-992a-b822afa41cc9']);
  setJobTitle('216de68d-f3e9-45f4-992a-b822afa41cc9', 'a fix pass on the live site. the feed pass added');
  out = applyJobTitles(out);
  assert.equal(row().jt.length, 7);
  assert.match(swarmRowText(row(), Date.parse(at(4, 0)) / 1000).text, /and 4 more$/);
  // a day only the live read knows
  resetSites();
  setJobTitle('216de68d-f3e9-45f4-992a-b822afa41cc9', 'a fix pass on the live site. more');
  out = addLiveSites([{ ...rows[0], namedAt: at(23, 0) }, { id: 'r0', status: 'named', url: 'https://demo.imd.site', blockNumber: 150, namedAt: at(0, 30), jobId: 'j0', supersededBy: 'r1' }],
    { buildBlock: 100, known: [['demo.imd.site', 'demo', 6, 0]] }, []);
  const day = out.find((r) => r.k === 'upd' && r.lj?.includes('216de68d-f3e9-45f4-992a-b822afa41cc9'));
  assert.equal(swarmRowText(day, Date.parse(at(23, 30)) / 1000).text, ' was updated 2 times today: a fix pass on the live site and 1 more');
  resetSites();
});

test('the site page lists a live version with its job title', async () => {
  resetSites();
  await loadSites(async () => ({ ok: true, json: async () => ({ sites: [{ host: 'demo.imd.site', name: 'demo', n: 1, versions: [['j0', 100, 0, 'first']], last: 100 }] }) }));
  addLiveSites([{ id: 'r1', status: 'named', url: 'https://demo.imd.site', blockNumber: 200, namedAt: '2026-12-10T00:42:14.266Z', jobId: '216de68d-f3e9-45f4-992a-b822afa41cc9' }],
    { buildBlock: 100, known: [['demo.imd.site', 'demo', 1, 100]] }, []);
  setJobTitle('216de68d-f3e9-45f4-992a-b822afa41cc9', 'a fix pass on the live site.');
  applyJobTitles([]);
  const s = sitesList().sites.find((x) => x.host === 'demo.imd.site');
  assert.equal(s.versions.at(-1)[3], 'a fix pass on the live site.');
  resetSites();
});

test('update summaries keep one title per job and count the rest from the jobs', () => {
  const now = 1796860800;
  const r = { k: 'upd', n: 5, t: now - 86400 * 16, jt: Array(5).fill('Change the site as follows.') };
  assert.match(swarmRowText(r, now).text, /: Change the site as follows · Change the site as follows · Change the site as follows and 2 more$/);
  const r2 = { k: 'upd', n: 5, t: now - 60, jt: ['a', 'a', 'b', 'c', 'd'] };
  assert.match(swarmRowText(r2, now).text, /: a · a · b and 2 more$/);
});

test('a refreshed token picture keeps its reserved size', () => {
  const mk = (tag) => {
    const el = { tagName: tag, attrs: {}, kids: [], className: '', listeners: {}, style: {}, ownerDocument: null,
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(t, f) { this.listeners[t] = f; }, replaceChildren(...k) { this.kids = k; }, appendChild(k) { this.kids.push(k); return k; },
      complete: false, naturalWidth: 0 };
    el.ownerDocument = doc; return el;
  };
  const doc = { createElement: mk, createTextNode: (t) => ({ data: t }) };
  const app = '0xa6c835f3791bea91820267155e1291b752128376';
  const fig = mk('figure');
  const cached = { src: 'media/old.webp', img: 'ipfs://bafyold/door.png', w: 640, h: 640, text: 'door 8' };
  fillMint(fig, cached, { app, label: 'door 8' });
  assert.equal(fig.kids[0].attrs.width, '640');
  const live = { src: 'https://imd-ipfs.xyz/ipfs/bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu/artifacts/print.png', text: 'Swarmvent #56' };
  assert.equal(recheckMint(fig, app, `mint:${app}:56`, cached, live, 'door 8', {}), true);
  const img = fig.kids[0];
  assert.equal(img.attrs.width, '640'); assert.equal(img.attrs.height, '640');
  // no size in the cached record: the contract's stored size (site/feed-tables.json)
  const fig2 = mk('figure');
  const c2 = { src: 'media/old2.webp', img: 'ipfs://bafyold/door2.png', text: 'door 9' };
  assert.equal(recheckMint(fig2, app, `mint:${app}:57`, c2, { src: 'https://imd-ipfs.xyz/ipfs/bafynew/print.png', text: 'x' }, 'door 9', {}), true);
  assert.ok(Number(fig2.kids[0].attrs.width) > 0 && Number(fig2.kids[0].attrs.height) > 0);
});

test('a work row goes when a delivery shows the same picture under another address, without a job id', () => {
  const r = liveResultPicture({ state: 'completed', files: [{ path: 'artifacts/print.png', mediaType: 'image/png' }] },
    { cid: 'bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu', path: 'result.json' });
  addResults({ [T(901)]: r });
  assert.equal(resultPic(T(901)).job, null);
  const row = { k: 'pic', n: 1, thumb: 'media/sites/a39287dc6dbcfcab.webp', img: 'ipfs://bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu/artifacts/print.png' };
  assert.equal(deliveredWork(row, [{ kind: 'tx', who: 'swarm', tx: T(901) }], {}), true);
  // a different picture that is also called print.png stays
  assert.equal(deliveredWork({ ...row, img: 'ipfs://bafyother/artifacts/print.png', thumb: 'https://x.example/print.png' }, [{ kind: 'tx', who: 'swarm', tx: T(901) }], {}), false);
});

test('a page slice (legacy page) keeps upkeep below its first three rows', () => {
  const g = (k, i) => ({ kind: k, key: `${k}${i}` });
  const out = upkeepBelowHead([g('tx', 1), g('tx', 2), g('upkeep', 3), g('tx', 4), g('upkeep', 5)]);
  assert.deepEqual(out.map((x) => x.key), ['tx1', 'tx2', 'tx4', 'upkeep3', 'upkeep5']);
  assert.equal(everythingFeed([], {}).length, 0);
  const src = readFileSync(new URL('../site/home.mjs', import.meta.url), 'utf8');
  assert.match(src, /const list = filter === 'all' \? upkeepBelowHead\(placed\) : placed;/);
});
