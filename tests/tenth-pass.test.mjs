// Tenth pass: the export fits the host's file limit. Wallet files are grouped by the first two hex
// characters after 0x (data/wallet/00.json … ff.json, each keyed by the full lowercase address),
// a group stays under 500 KB by moving a wallet's older events to its history pages, and the
// build fails above 4000 files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { split, GROUP_MAX, PAGE_SIZE } from '../scripts/split.mjs';
import { countFiles, checkFileCount, FILE_LIMIT } from '../scripts/count-files.mjs';
import { walletGroup } from '../site/home.mjs';

const HEX2 = Array.from({ length: 256 }, (_, k) => k.toString(16).padStart(2, '0'));
const PEGZEUS = '0xb9aae5df8205c0393e58782cd437bdeb94f1421d';
const readJson = async (f) => JSON.parse(await readFile(f, 'utf8'));

let full; // one split of the real snapshot, shared by the tests below
const fullSplit = async () => {
  if (!full) {
    const out = await mkdtemp(path.join(tmpdir(), 'split-'));
    full = { out, r: await split({ out }) };
  }
  return full;
};

test('a profile reads data/wallet/{first two hex characters}.json', () => {
  assert.equal(walletGroup(PEGZEUS), 'wallet/b9.json');
  assert.equal(walletGroup('0x00856BD495941F3B95DA5B7E374C76D822C9059E'), 'wallet/00.json');
  assert.equal(walletGroup('0xff00000000000000000000000000000000000001'), 'wallet/ff.json');
});

test('256 wallet group files, keyed by full lowercase address, each under 500 KB', async () => {
  const { out, r } = await fullSplit();
  const files = (await readdir(path.join(out, 'wallet'))).sort();
  assert.deepEqual(files, HEX2.map((h) => `${h}.json`));
  assert.equal(r.walletFiles, 256);
  let wallets = 0;
  for (const f of files) {
    const buf = await readFile(path.join(out, 'wallet', f));
    assert.ok(buf.length < GROUP_MAX, `${f} is ${buf.length} bytes`);
    const g = JSON.parse(buf);
    for (const [k, v] of Object.entries(g)) {
      assert.match(k, /^0x[0-9a-f]{40}$/);
      assert.equal(k.slice(2, 4), f.slice(0, 2));
      assert.equal(v.wallet, k);
      assert.ok(Array.isArray(v.events) && Array.isArray(v.older) && Number.isInteger(v.total));
      assert.ok(v.events.length <= PAGE_SIZE);
      assert.ok(v.older.every((n) => Number.isInteger(n) && n >= 1 && n < v.pages), 'older pages are history pages');
      assert.ok(v.toBlock != null && v.blockHash, 'every entry carries the cutoff');
      wallets++;
    }
  }
  assert.equal(wallets, r.wallets);
});

test('the wallet with many events: newest events in its group file, the rest on listed history pages', async () => {
  const { out } = await fullSplit();
  const w = (await readJson(path.join(out, 'wallet/b9.json')))[PEGZEUS];
  assert.ok(w, 'pegzeus.eth wallet is in group b9');
  assert.ok(w.total > 0 && w.events.length === Math.min(w.total, PAGE_SIZE));
  assert.ok(w.stats.events > 0);
});

test('a group over the cap moves its largest wallets\' older events to history pages', async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'split-cap-'));
  const cap = 300_000; // a group's share of the newest 300 events (the home file) always fits under this
  const r = await split({ out, groupMax: cap });
  assert.ok(r.trimmed.length > 0, 'a small cap trims some wallets');
  const pages = new Map();
  const page = async (n) => { if (!pages.has(n)) pages.set(n, await readJson(path.join(out, `page/${n}.json`))); return pages.get(n); };
  for (const h of HEX2) {
    const buf = await readFile(path.join(out, 'wallet', `${h}.json`));
    assert.ok(buf.length <= cap, `${h}.json is ${buf.length} bytes`);
  }
  for (const t of r.trimmed.slice(0, 3)) {
    const w = (await readJson(path.join(out, 'wallet', `${t.wallet.slice(2, 4)}.json`)))[t.wallet];
    assert.equal(w.events.length, t.kept);
    assert.ok(t.kept < Math.min(PAGE_SIZE, t.total));
    assert.ok(!w.older.includes(0), 'never the home file');
    // the events the group no longer holds are on the history pages its entry lists
    const kept = new Set(w.events.map((e) => `${e.tx}:${e.logIndex}`));
    const onPages = new Set();
    for (const n of w.older) for (const e of (await page(n)).events) onPages.add(`${e.tx}:${e.logIndex}`);
    const full = (await readJson(path.join(fullOut(), 'wallet', `${t.wallet.slice(2, 4)}.json`)))[t.wallet];
    for (const e of full.events) {
      const k = `${e.tx}:${e.logIndex}`;
      assert.ok(kept.has(k) || onPages.has(k), `event ${k} is reachable`);
    }
  }
});
const fullOut = () => full.out;

test('the export stays under the file limit; the build step fails above 4000', async () => {
  assert.equal(FILE_LIMIT, 4000);
  const { out } = await fullSplit();
  const c = await countFiles(out);
  assert.ok(c.total < 3000, `data holds ${c.total} files`);
  assert.equal(c.folders.wallet, 256);
  const dir = await mkdtemp(path.join(tmpdir(), 'count-'));
  await mkdir(path.join(dir, 'a/b'), { recursive: true });
  for (const f of ['x', 'a/y', 'a/b/z', 'a/b/w']) await writeFile(path.join(dir, f), '1');
  assert.deepEqual(await countFiles(dir), { total: 4, folders: { '.': 1, a: 1, 'a/b': 2 } });
  assert.equal((await checkFileCount(dir, 4)).total, 4);
  await assert.rejects(checkFileCount(dir, 3), /holds 4 files; the build allows at most 3/);
});
