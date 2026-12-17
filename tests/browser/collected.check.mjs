// Browser check of the profile's collected tab, activity strip and start box, on the built export, at 1280 and 390 px.
// Every request off this machine is refused (the export's snapshot only). It serves dist/ itself on port 4199.
// PW=/path/to/node_modules/playwright-core CHROME=/path/to/chrome-headless-shell node tests/browser/collected.check.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const pw = await import(`${process.env.PW}/index.js`);
const { chromium } = pw.default || pw;
const DIST = path.resolve('dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.gif': 'image/gif', '.jpg': 'image/jpeg' };
const srv = http.createServer(async (req, res) => {
  const p = path.join(DIST, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(4199);
const BASE = 'http://127.0.0.1:4199/';
const browser = await chromium.launch({ executablePath: process.env.CHROME });
let failed = 0; const say = (n, ok, info = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${n}${info !== '' ? `  (${info})` : ''}`); if (!ok) failed++; };
const A = '0x887b86b6b6957f7bbea88b8cefd392f39236a88c', BIG = '0x7b8c742f2e1eeb3fb2c10d72967fa6d4a22f0479', EMPTY = '0x1234567890abcdef1234567890abcdef12345678';
async function pageAt(w) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w > 500 ? 900 : 844 }, deviceScaleFactor: 1 });
  // the chain is not read in this check: the export's snapshot only
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  // the Sidenotes index has nothing newer than the build: lastGlobal() answers 0, so the first walk ends at once (an
  // empty profile waits for that walk before its start box); every other chain call fails
  await ctx.route(/^https:\/\/(rpc\.mevblocker\.io|ethereum-rpc\.publicnode\.com)/, (r) => {
    let q; try { q = JSON.parse(r.request().postData() || 'null'); } catch { q = null; }
    // app events and orders: nothing new (the start box waits for that read too)
    const one = (x) => (x?.method === 'eth_getLogs' ? { jsonrpc: '2.0', id: x.id, result: [] }
      : x?.method === 'eth_getBlockByNumber' ? { jsonrpc: '2.0', id: x.id, result: { number: /^0x/.test(x.params[0]) ? x.params[0] : '0x1a00000', timestamp: `0x${Math.floor(Date.now() / 1000).toString(16)}` } }
      : x?.method === 'eth_call' && x.params?.[0]?.data === '0x4313c30f' ? { jsonrpc: '2.0', id: x.id, result: `0x${'0'.repeat(64)}` } : { jsonrpc: '2.0', id: x?.id, error: { code: -32000, message: 'not in this check' } });
    return q ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Array.isArray(q) ? q.map(one) : one(q)) }) : r.abort();
  });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  return { ctx, page, errs };
}
for (const w of [1280, 390]) {
  const { ctx, page, errs } = await pageAt(w);
  const t0 = Date.now();
  await page.goto(`${BASE}#/profile/${A}?view=collected`);
  await page.waitForSelector('.col-card', { timeout: 15000 });
  say(`${w}: first collected card drawn`, true, `${Date.now() - t0} ms incl. page load`);
  const r = await page.evaluate(() => {
    const vis = (e) => e && e.offsetParent !== null;
    const sum = [...document.querySelectorAll('.box-sum')].find(vis);
    const tabs = [...document.querySelectorAll('.col-main > .tabs .tab')];
    const grid = document.querySelector('.col-grid');
    return {
      tabs: tabs.map((t) => t.textContent), tabTops: new Set(tabs.map((t) => t.offsetTop)).size,
      cards: [...document.querySelectorAll('.col-card')].map((c) => [c.querySelector('.col-head .name').textContent, c.querySelector('.count').textContent, c.querySelectorAll('.tile').length]),
      cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      copies: document.querySelectorAll('.tile-copies').length, foot: document.querySelector('.col-foot')?.textContent,
      sumLine: sum?.querySelector('.counts')?.textContent, squares: sum?.querySelectorAll('.sq').length, ink: sum?.querySelectorAll('.sq.on').length,
      stripCount: sum?.querySelector('.act-count')?.textContent, stripFits: sum ? sum.querySelector('.act-strip').getBoundingClientRect().right <= sum.getBoundingClientRect().right + 0.5 : false,
      sumTop: sum?.getBoundingClientRect().top, tabsTop: document.querySelector('.col-main > .tabs')?.getBoundingClientRect().top,
      sumInMain: Boolean(sum?.closest('.col-main')), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      plain: document.querySelectorAll('.tile-plain').length, imgs: document.querySelectorAll('.tile-pic img').length,
      prices: /(\$|eth\b|worth|price|value)/i.test(document.querySelector('.col-cards').textContent),
    };
  });
  console.log(JSON.stringify(r));
  say(`${w}: tab reads collected · N`, r.tabs.some((t) => /^collected · \d+$/.test(t)), r.tabs.join(' | '));
  say(`${w}: tabs on one line`, r.tabTops === 1);
  say(`${w}: grid columns`, r.cols === (w > 680 ? 5 : 3), r.cols);
  say(`${w}: ×N shown for copies`, r.copies > 0, r.copies);
  say(`${w}: grey foot line`, r.foot === 'collected through apps on appcaster: minted by or delivered to this wallet. it may have moved since.');
  say(`${w}: 30 squares, count = ink`, r.squares === 30 && r.stripCount === `active on ${r.ink} of the last 30 days`, `${r.ink} ink`);
  say(`${w}: summary line ends with since`, / · since \d+ [a-z]{3}/.test(r.sumLine), r.sumLine);
  say(`${w}: strip fits the box`, r.stripFits);
  say(`${w}: no sideways overflow`, r.overflow <= 0, r.overflow);
  say(`${w}: no prices or values in collected`, !r.prices);
  if (w === 390) say('390: summary under the header, before the tabs', r.sumInMain && r.sumTop < r.tabsTop);
  else say('1280: summary in the side column', !r.sumInMain);
  await page.waitForTimeout(2500); await page.screenshot({ path: `${process.env.SHOTS || 'test/scratch'}/collected-${w}.png`, fullPage: false });
  // a tile opens that piece's thread; the page above it does not move
  const before = await page.evaluate(() => { const t = document.querySelector('.tile'); return t.getBoundingClientRect().top; });
  await page.click('.tile');
  await page.waitForSelector('.col-thread .thread-box', { timeout: 5000 }).catch(() => {});
  const after = await page.evaluate(() => ({ top: document.querySelector('.tile').getBoundingClientRect().top, open: Boolean(document.querySelector('.col-thread .thread-box')), exp: document.querySelector('.tile').getAttribute('aria-expanded'), head: document.querySelector('.col-thread-head')?.textContent }));
  say(`${w}: a tile opens its thread in place`, after.open && after.exp === 'true' && Math.abs(after.top - before) < 1, after.head);
  await page.screenshot({ path: `${process.env.SHOTS || 'test/scratch'}/thread-${w}.png`, fullPage: false });
  await page.click('.tile');
  say(`${w}: pressing it again closes the thread`, await page.evaluate(() => !document.querySelector('.col-thread .thread-box')));
  // more than 30 pieces: 30 and "show all N"
  await page.goto(`${BASE}#/profile/${BIG}?view=collected`); await page.reload();
  await page.waitForSelector('.col-card', { timeout: 15000 });
  const big = await page.evaluate(() => { const c = [...document.querySelectorAll('.col-card')].find((x) => x.querySelector('.col-more')); return c ? { tiles: c.querySelectorAll('.tile').length, more: c.querySelector('.col-more').textContent } : null; });
  say(`${w}: 30 tiles and "show all N"`, big && big.tiles === 30 && /^show all \d+$/.test(big.more), JSON.stringify(big));
  if (big) { await page.click('.col-more'); const n = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.col-card')].map((c) => c.querySelectorAll('.tile').length))); say(`${w}: show all shows every piece`, n === Number(big.more.split(' ')[2]), n); }
  await page.screenshot({ path: `${process.env.SHOTS || 'test/scratch'}/big-${w}.png`, fullPage: false });
  // the latest tab keeps its rows, with the summary box added
  await page.goto(`${BASE}#/profile/${A}`); await page.reload();
  await page.waitForSelector('.col-main .item', { timeout: 15000 }).catch(() => {});
  say(`${w}: latest tab still lists its rows`, await page.evaluate(() => document.querySelectorAll('.col-main .item').length > 0));
  await page.screenshot({ path: `${process.env.SHOTS || 'test/scratch'}/latest-${w}.png`, fullPage: false });
  // an empty wallet: header, "nothing yet", an all-grey strip, three ways to start, no tabs
  await page.goto(`${BASE}#/profile/${EMPTY}`); await page.reload();
  await page.waitForSelector('.start-box', { timeout: 15000 }).catch(() => {});
  const e = await page.evaluate(() => {
    const vis = (x) => x && x.offsetParent !== null; const sum = [...document.querySelectorAll('.box-sum')].find(vis);
    return { start: Boolean(document.querySelector('.start-box')), tabs: document.querySelectorAll('.col-main > .tabs').length, items: document.querySelectorAll('.col-main .items').length,
      line: sum?.querySelector('.counts')?.textContent, ink: sum?.querySelectorAll('.sq.on').length, sq: sum?.querySelectorAll('.sq').length, cnt: sum?.querySelector('.act-count')?.textContent,
      rows: [...document.querySelectorAll('.start-row')].map((r) => [r.querySelector('.start-title').textContent, r.querySelector('.start-line').textContent, r.querySelector('.btn').textContent, r.querySelector('a.btn')?.getAttribute('href') || 'button']),
      note: document.querySelector('.start-note')?.textContent, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  console.log(JSON.stringify(e));
  say(`${w}: empty wallet shows the start box and no tabs or rows`, e.start && e.tabs === 0 && e.items === 0);
  say(`${w}: empty summary`, e.line === 'nothing yet' && e.sq === 30 && e.ink === 0 && e.cnt === 'active on 0 of the last 30 days');
  say(`${w}: three ways, label`, e.rows.length === 3 && e.note === 'each one shows up here' && e.rows[2][3] === 'https://explorer.imd.fun/launch', e.rows.map((r) => r.join(' / ')).join(' || '));
  say(`${w}: empty page has no sideways overflow`, e.overflow <= 0);
  await page.screenshot({ path: `${process.env.SHOTS || 'test/scratch'}/empty-${w}.png`, fullPage: true });
  await page.click('.start-row button.btn');
  await page.waitForSelector('[data-compose] textarea', { timeout: 8000 }).catch(() => {});
  const wr = await page.evaluate(() => ({ hash: location.hash, ta: Boolean(document.querySelector('[data-compose] textarea')) }));
  say(`${w}: "write" goes to the feed with the note box open`, wr.ta && (wr.hash === '#/' || wr.hash === ''), JSON.stringify(wr));
  say(`${w}: no page errors`, errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close(); srv.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
