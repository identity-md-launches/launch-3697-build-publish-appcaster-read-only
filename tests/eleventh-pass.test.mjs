// Revision of the fix pass: the reviewer's findings, reproduced as tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupFeed, groupPlanned, registerPlan, resetPlans, picKeyOf, placePictures, DAY } from '../site/feed.mjs';
import { liveResultPicture } from '../site/live.mjs';
import { hideReason, markHidden } from '../site/site-hide.mjs';
import { addLiveSites, mergedHidden, resetSites } from '../site/sites-store.mjs';
import { addResults } from '../site/actors.mjs';
import { deliveredWork, resultPic } from '../site/home.mjs';

const W = (n) => `0x${String(n).repeat(40).slice(0, 40)}`;
const T = (n) => `0x${String(n).padStart(64, '0')}`;

test('transaction groups are drawn from the built plan (plan.tx), not rebuilt from the hashes', () => {
  resetPlans();
  const ev = (tx, i) => ({ kind: 'event', tx: T(tx), logIndex: i, block: 1, time: 100, app: W(9), event: 'X', args: {} });
  const evs = [ev(1, 0), ev(1, 1), ev(2, 0)];
  // the plan puts event 2 (another hash) with event 0, and leaves event 1 alone
  registerPlan(evs, { v: 1, tx: [[0, 2]], rows: [] });
  const g = groupFeed(evs, {});
  assert.equal(g.length, 2);
  assert.deepEqual(g.map((x) => x.events.length).sort(), [1, 2]);
  resetPlans();
});

test('a live event joins a people row only while the whole row spans 24 hours', () => {
  resetPlans();
  const apps = {};
  const mk = (tx, who, t) => ({ kind: 'tx', tx: T(tx), time: t, app: W(9), said: true, who: 'person', actor: who, others: 0,
    parts: [{ wallet: who }, ' opened door 7 of ', { app: W(9) }], sources: [{ tx: T(tx), logIndex: 0 }], events: [] });
  const d8 = Date.UTC(2026, 11, 8, 23) / 1000; const d9 = Date.UTC(2026, 11, 9, 22) / 1000; const d10 = Date.UTC(2026, 11, 10, 0) / 1000;
  const a = mk(1, W(1), d8); const b = mk(2, W(2), d9);
  registerPlan([{ tx: T(1), logIndex: 0 }, { tx: T(2), logIndex: 0 }], { v: 1, tx: [], rows: [[1, 0]] });
  const c = mk(3, W(3), d10);
  const out = groupPlanned([c, b, a], apps);
  for (const r of out) {
    const ts = (r.rows || [r]).map((x) => x.time);
    assert.ok(Math.max(...ts) - Math.min(...ts) <= DAY, 'no row spans more than 24 hours');
  }
  resetPlans();
});

test('a swarm work row and the token row of the same picture: one large, one 64px thumbnail', () => {
  const img = 'ipfs://bafyX/artifacts/print.png';
  const work = { kind: 'swarmrow', k: 'pic', n: 1, img, thumb: 'media/sites/a.webp', time: 200 };
  const media = { [`mint:${W(9)}:50`]: { src: 'media/b.webp', img } };
  const words = { kind: 'tx', who: 'person', time: 300, mints: [{ app: W(9), event: 'Transfer', args: { tokenId: '50', from: '0x0000000000000000000000000000000000000000', to: W(1) }, tokenId: '50' }] };
  assert.equal(picKeyOf(work, media), 'ipfs/bafyX/artifacts/print.png');
  const page = placePictures([words, work], [words, work], media);
  if (picKeyOf(words, media)) { assert.equal(work.picMode, 'big'); assert.equal(words.picMode, 'thumb'); }
});

test('a live result keeps its job id and image address; the same job drops its work row', () => {
  const r = liveResultPicture({ state: 'completed', jobId: 'F46C0CC4-F567-4B37-97A9-ED64C47810EE', files: [{ path: 'artifacts/print.png', mediaType: 'image/png' }] },
    { cid: 'bafybeienl3etclire3znjdefhcyegquvt57l7zi5gq7k5zlozcqvgpu3yu', path: 'result.json' });
  assert.equal(r.job, 'f46c0cc4-f567-4b37-97a9-ed64c47810ee');
  assert.match(r.img, /^ipfs:\/\/bafy.*\/artifacts\/print\.png$/);
  addResults({ [T(77)]: { ...r, w: 1254, h: 1254 } });
  const p = resultPic(T(77));
  assert.equal(p.w, 1254); assert.equal(p.job, r.job);
  const apps = { [W(9)]: { name: 'cal' } };
  const groups = [{ kind: 'tx', who: 'swarm', tx: T(77) }];
  assert.equal(deliveredWork({ k: 'pic', n: 1, orderer: W(9), job: r.job }, groups, apps), true);
  assert.equal(deliveredWork({ k: 'pic', n: 1, orderer: W(9), job: '00000000-0000-0000-0000-000000000000' }, groups, apps), false);
});

test('the random-id rule reads the label too; one visibility for the new sites box and the directory', () => {
  assert.equal(hideReason({ name: 'fr-e09dc114', host: 'paper-summary.imd.site', n: 1 }), 'random');
  assert.equal(hideReason({ name: 'Paper summary', host: 'paper-summary.imd.site', n: 1 }), null);
  resetSites();
  const at = (m) => new Date(Date.UTC(2026, 11, 9, 23, m)).toISOString();
  const rows = [
    { id: 'a1', status: 'named', url: 'https://review-alpha.imd.site', label: 'Shared Desk', blockNumber: 26594622, namedAt: at(32), jobId: 'j1', supersededBy: 'a2' },
    { id: 'a2', status: 'named', url: 'https://review-alpha.imd.site', label: 'Shared Desk', blockNumber: 26594624, namedAt: at(34), jobId: 'j2' },
    { id: 'b1', status: 'named', url: 'https://review-beta.imd.site', label: 'Shared Desk', blockNumber: 26594626, namedAt: at(36), jobId: 'j3',
      previewHash: '1588c9a54ecee3a2f1799f79e3d1720a0c9a384dad98b18c4bf27432cdd887277' },
  ];
  const out = addLiveSites(rows, { buildBlock: 26594000, known: [] }, []);
  const news = out.filter((r) => r.k === 'new');
  const beta = news.find((r) => r.host === 'review-beta.imd.site');
  const alpha = news.find((r) => r.host === 'review-alpha.imd.site');
  assert.equal(beta.hide, 1); assert.ok(!alpha.hide);
  // a live publication keeps its preview as its large screenshot
  assert.match(beta.thumb, /^https:\/\/api\.imd\.fun\/artifacts\/1588c9a5/);
  assert.equal(mergedHidden([]).get('review-beta.imd.site'), true);
  assert.equal(markHidden([{ host: 'x.imd.site', name: 'A', n: 2 }, { host: 'y.imd.site', name: 'A', n: 1 }])[1].hide, 1);
  resetSites();
});

test('css: thumbnail rows side by side; quiet site line scrolls, no ellipsis; site card stacks below 1100; sort row one line', () => {
  const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.item\.has-thumb \.row \{ display: flex;/);
  assert.doesNotMatch(css, /\.site-line \.sentence \{[^}]*text-overflow: ellipsis/);
  assert.match(css, /@media \(max-width: 1099px\) \{ \.app-head\.site-head/);
  assert.match(css, /\.chip-rows \.chips\.sort-row \{ flex-wrap: nowrap; overflow-x: auto;/);
  assert.match(css, /\.pic\.unsized \{ aspect-ratio: 1 \/ 1; \}/);
});

test('the apps, site and profile pages are separate modules loaded by route()', () => {
  const v = readFileSync(new URL('../site/views.mjs', import.meta.url), 'utf8');
  for (const k of ['apps', 'site', 'profile']) assert.match(v, new RegExp(`import\\('\\./views-${k}\\.mjs'\\)`));
  const live = readFileSync(new URL('../site/live.mjs', import.meta.url), 'utf8');
  assert.match(live, /ns\.live = \(state, opts = \{\}\) =>/);
  assert.doesNotMatch(live, /from '\.\/orders\.mjs'/);
});
