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

// ---- review: a wallet the group cap trims to zero kept events still reaches its history pages ----
import { overlayWritten, overlayMakers, foldSites } from '../site/home.mjs';
import { renderProfile } from '../site/views-profile.mjs';

// a small DOM: enough for renderProfile to build and place a page, and for a test to read it
class El {
  constructor(doc, tag) { this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.childNodes = []; this.attrs = new Map(); this.className = ''; this.parentNode = null; this.on = {}; }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((k) => k.textContent).join(''); }
  setAttribute(k, v) { this.attrs.set(k, String(v)); } getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  removeAttribute(k) { this.attrs.delete(k); } hasAttribute(k) { return this.attrs.has(k); }
  addEventListener(t, f) { (this.on[t] ||= []).push(f); } click() { for (const f of this.on.click || []) f({ preventDefault() {} }); }
  appendChild(k) { k.parentNode?.removeChild?.(k); k.parentNode = this; this.childNodes.push(k); return k; }
  removeChild(k) { this.childNodes = this.childNodes.filter((x) => x !== k); k.parentNode = null; return k; }
  insertBefore(k, ref) { k.parentNode?.removeChild?.(k); const i = ref ? this.childNodes.indexOf(ref) : -1; k.parentNode = this; if (i < 0) this.childNodes.push(k); else this.childNodes.splice(i, 0, k); return k; }
  replaceChild(n, o) { const i = this.childNodes.indexOf(o); if (i >= 0) { n.parentNode?.removeChild?.(n); this.childNodes[i] = n; n.parentNode = this; o.parentNode = null; } return o; }
  replaceChildren(...ks) { for (const k of this.childNodes) k.parentNode = null; this.childNodes = []; for (const k of ks) if (k != null) this.appendChild(typeof k === 'string' ? this.ownerDocument.createTextNode(k) : k); }
  all(pred, out = []) { for (const k of this.childNodes) if (k instanceof El) { if (pred(k)) out.push(k); k.all(pred, out); } return out; }
  querySelector() { return null; } querySelectorAll() { return []; } contains(x) { return x === this || this.all((k) => k === x).length > 0; } focus() {}
}
function domDoc() {
  const doc = { title: '', activeElement: null, createElement: (t) => new El(doc, t), createElementNS: (_ns, t) => new El(doc, t), createTextNode: (data) => ({ data, textContent: data, nodeType: 3 }) };
  return doc;
}
const SITE = (f) => readJson(path.join(process.cwd(), 'site', f));
const ZERO = '0x0055faf2379f2462137f909065a1829af29825e4';
const SWARM_PEG = '0x04d3acf2ddfa87418ba1b2ab99a1301f33135065';
async function zeroKeptState() {
  const out = await mkdtemp(path.join(tmpdir(), 'split-zero-'));
  await split({ out, groupMax: 300_000 });
  const entry = (await readJson(path.join(out, 'wallet/00.json')))[ZERO];
  const apps = foldSites(overlayMakers(overlayWritten(await SITE('apps.json'), await SITE('written.json'))));
  const pre = { wallet: { [ZERO]: entry }, app: {}, jobs: {}, pages: new Set([0]) };
  const asked = [];
  const olderOf = (view) => (view?.wallet ? pre.wallet[String(view.wallet).toLowerCase()] : null)?.older?.find((n) => !pre.pages.has(n)) ?? null;
  const state = { apps, events: [], media: {}, names: null, pre, snapTo: entry.toBlock ?? null, olderOf,
    loadOlder: (view) => { const n = olderOf(view); asked.push(n); return Promise.resolve(n != null); } };
  return { out, entry, state, asked };
}
const draw = (state, ...args) => { const doc = domDoc(); const root = doc.createElement('main'); renderProfile(root, state, ZERO, 1, ...args); return root; };

test('a wallet trimmed to zero kept events: latest view offers "show older", never the empty-snapshot claim', async () => {
  const { entry, state, asked } = await zeroKeptState();
  assert.equal(entry.events.length, 0, 'the 300 KB cap keeps none of this wallet\'s events');
  assert.ok(entry.total > 0 && entry.older.length > 0);
  const root = draw(state, null, 'latest');
  const t = root.textContent;
  assert.match(t, new RegExp(`${entry.total} events`));
  assert.doesNotMatch(t, /nothing made or done in this snapshot/);
  assert.match(t, /older activity not loaded yet/);
  const btn = root.all((k) => k.tagName === 'BUTTON' && k.textContent === 'show older');
  assert.equal(btn.length, 1);
  btn[0].click();
  assert.deepEqual(asked, [entry.older[0]], 'the click reads the first listed history page');
  assert.equal(root.all((k) => k.tagName === 'A' && /by app/.test(k.textContent)).length, 1, 'by-app tab from the snapshot counts');
  // once every listed page is read and nothing matched, the honest empty text returns
  for (const n of entry.older) state.pre.pages.add(n);
  assert.match(draw(state, null, 'latest').textContent, /nothing made or done in this snapshot/);
});

test('a wallet trimmed to zero kept events: by app links each unread group, one app\'s history offers "show older"', async () => {
  const { entry, state, asked } = await zeroKeptState();
  const apps = draw(state, null, 'apps').textContent;
  assert.match(apps, /all events in Swarm Peg/);
  assert.match(apps, /older activity not loaded yet/);
  assert.doesNotMatch(apps, /nothing yet/);
  const one = draw(state, SWARM_PEG, 'latest');
  assert.doesNotMatch(one.textContent, /nothing in Swarm Peg in this snapshot/);
  const btn = one.all((k) => k.tagName === 'BUTTON' && k.textContent === 'show older');
  assert.equal(btn.length, 1);
  btn[0].click();
  assert.deepEqual(asked, [entry.older[0]], 'the wallet\'s own history pages, not the app file');
});

test('a group file that fails to load is a load error with "try again", never an empty profile', async () => {
  const src = await readFile(path.join(process.cwd(), 'site/home.mjs'), 'utf8');
  assert.match(src, /if \(!d \|\| typeof d !== 'object' \|\| Array\.isArray\(d\)\) \{ fail\(\); return; \}/);
  assert.match(src, /const fail = \(\) => \{ pre\.failed\.add\(rel\); pre\.flights\.delete\(rel\);/);
  assert.match(src, /waiting\('could not load this page', true\)/);
  assert.match(src, /'data-retry-route': ''[^\n]*state\.retryRoute\(\)/);
});

test('npm run data: digest runs every step in order and ends with the split into dist/data', async () => {
  const { STEPS } = await import('../scripts/digest.mjs');
  const { existsSync } = await import('node:fs');
  assert.equal(STEPS[STEPS.length - 1][0], 'split');
  for (const [name] of STEPS) assert.ok(existsSync(new URL(`../scripts/${name}.mjs`, import.meta.url)), name);
});
