// Browser check of the review round on the profile (built export, Chromium): an empty-looking wallet waits for the
// first Sidenotes index walk before the start box (a newer note never flashes it, a failed walk says so and retries),
// IMD Daily counts issues, dated orders mark the activity strip, an open collected thread follows its row on resize.
// The chain is stubbed: the two RPC hosts answer from this script, every other request off this machine is refused.
// PW=/path/to/node_modules/playwright-core CHROME=/path/to/chrome-headless-shell node tests/browser/revision-collected.check.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const pw = await import(`${process.env.PW}/index.js`);
const { chromium } = pw.default || pw;
const DIST = path.resolve(process.env.DIST || 'dist'); // DIST: another export to check (an earlier commit's)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.gif': 'image/gif', '.jpg': 'image/jpeg' };
const PORT = 4198;
const srv = http.createServer(async (req, res) => {
  const p = path.join(DIST, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(PORT);
const BASE = `http://127.0.0.1:${PORT}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
let failed = 0; const say = (n, ok, info = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${n}${info !== '' ? `  (${info})` : ''}`); if (!ok) failed++; };

const SIDENOTES = '0x6225e2eacdf209fa4c28c14e645135176b805898';
const EMPTY = '0x1234567890abcdef1234567890abcdef12345678';
const BUILT = JSON.parse(readFileSync(path.join(DIST, 'data/notes.json'), 'utf8'));
const TOP = Math.max(...BUILT.logs.map((l) => parseInt(l.blockNumber, 16)));
const NEW = BUILT.toBlock + 1;
const hex = (n) => `0x${n.toString(16)}`;
const word = (n) => BigInt(n).toString(16).padStart(64, '0');
// a note newer than the build by EMPTY: the build's newest top-level note, moved to block NEW with its own id
function newerNote() {
  const l = JSON.parse(JSON.stringify(BUILT.logs.find((x) => parseInt(x.data.slice(2 + 64, 2 + 128), 16) === 0)));
  const w = l.data.slice(2).match(/.{64}/g);
  w[4] = word(TOP); // prevGlobalBlock: the build's newest note
  l.data = `0x${w.join('')}${l.data.slice(2 + w.length * 64)}`;
  l.blockNumber = hex(NEW); l.logIndex = '0x0';
  l.topics[1] = `0x${'ab'.repeat(32)}`; l.topics[2] = `0x${'0'.repeat(24)}${EMPTY.slice(2)}`;
  l.transactionHash = `0x${'cd'.repeat(32)}`;
  return l;
}
/**
 * The chain as this check wants it. opts.last(): lastGlobal's block, or throw for a failed read; opts.delay: ms before
 * lastGlobal answers; opts.logs(block): the Sidenotes logs of one block.
 */
async function page(w, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w > 500 ? 900 : 844 }, deviceScaleFactor: 1 });
  if (opts.clock) await ctx.clock?.setFixedTime?.(new Date(opts.clock));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const answer = async (q) => {
    const err = { jsonrpc: '2.0', id: q.id, error: { code: -32000, message: 'not in this check' } };
    if (q.method === 'eth_call' && q.params?.[0]?.to?.toLowerCase() === SIDENOTES && q.params[0].data === '0x4313c30f') {
      if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay));
      try { return { jsonrpc: '2.0', id: q.id, result: `0x${word(opts.last ? opts.last() : TOP)}` }; } catch { return err; }
    }
    if (q.method === 'eth_getLogs' && String(q.params?.[0]?.address || '').toLowerCase() === SIDENOTES) {
      const b = parseInt(q.params[0].fromBlock, 16);
      return { jsonrpc: '2.0', id: q.id, result: opts.logs ? opts.logs(b) : [] };
    }
    if (q.method === 'eth_getLogs') return { jsonrpc: '2.0', id: q.id, result: [] }; // the app events and the orders: nothing new
    if (q.method === 'eth_getBlockByNumber') return { jsonrpc: '2.0', id: q.id, result: { timestamp: hex(Math.floor(Date.now() / 1000)), number: /^0x/.test(q.params[0]) ? q.params[0] : hex(NEW + 1) } };
    return err;
  };
  await ctx.route(/^https:\/\/(rpc\.mevblocker\.io|ethereum-rpc\.publicnode\.com)/, async (r) => {
    let body; try { body = JSON.parse(r.request().postData() || 'null'); } catch { body = null; }
    if (!body) return r.abort();
    const out = Array.isArray(body) ? await Promise.all(body.map(answer)) : await answer(body);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  return { ctx, p, errs };
}
// watches the page from its first paint: every time the start box or the summary line changes, with its time
const WATCH = () => {
  const t0 = performance.now(); const seen = []; window.__seen = seen;
  const look = () => {
    const vis = (x) => x && x.offsetParent !== null;
    const sum = [...document.querySelectorAll('.box-sum')].find(vis);
    const s = `${document.querySelector('.start-box') ? 'START' : '-'} | ${sum?.querySelector('.counts')?.textContent || ''} | ${document.querySelector('.col-main .empty[role="status"]')?.textContent || ''}`;
    if (!seen.length || seen[seen.length - 1].s !== s) seen.push({ t: Math.round(performance.now() - t0), s });
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
};

for (const w of [390, 1280]) {
  // F1: a wallet whose only note is newer than the build; lastGlobal answers after 2.2 s
  {
    const { ctx, p, errs } = await page(w, { delay: 2200, last: () => NEW, logs: (b) => (b === NEW ? [newerNote()] : []) });
    await p.addInitScript(WATCH);
    await p.goto(`${BASE}#/profile/${EMPTY}`);
    await p.waitForTimeout(4500);
    const seen = await p.evaluate(() => window.__seen);
    const end = await p.evaluate(() => ({ start: Boolean(document.querySelector('.start-box')), rows: document.querySelectorAll('.col-main .item, .col-main .posts li').length, head: Boolean(document.querySelector('.profile-head')) }));
    say(`${w}: newer note: the start box never renders while checking`, !seen.some((x) => x.s.startsWith('START')) && !end.start, seen.map((x) => `${x.t}ms ${x.s}`).join(' → '));
    say(`${w}: newer note: header shown and the note drawn`, end.head && end.rows > 0, JSON.stringify(end));
    say(`${w}: newer note: "reading…" while checking`, seen.some((x) => /reading…/.test(x.s)));
    say(`${w}: no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
    await p.screenshot({ path: `${process.env.SHOTS || 'test/scratch'}/rev-newer-${w}.png` });
    await ctx.close();
  }
  // F1: the walk fails: "notes could not be read" and a retry; the retry succeeds with nothing newer: the start box
  {
    let fail = true;
    const { ctx, p } = await page(w, { last: () => { if (fail) throw new Error('down'); return TOP; } });
    await p.goto(`${BASE}#/profile/${EMPTY}`);
    await p.waitForSelector('.col-main .empty[role="status"] button', { timeout: 15000 }).catch(() => {});
    const a = await p.evaluate(() => ({ start: Boolean(document.querySelector('.start-box')), status: document.querySelector('.col-main .empty[role="status"]')?.textContent }));
    say(`${w}: failed walk: says so, offers a retry, no start box`, !a.start && /notes could not be read/.test(a.status || ''), a.status);
    fail = false;
    await p.click('.col-main .empty[role="status"] button');
    await p.waitForSelector('.start-box', { timeout: 8000 }).catch(() => {});
    const b = await p.evaluate(() => ({ start: Boolean(document.querySelector('.start-box')), line: [...document.querySelectorAll('.box-sum')].find((x) => x.offsetParent)?.querySelector('.counts')?.textContent }));
    say(`${w}: retry with nothing newer: start box and "nothing yet"`, b.start && b.line === 'nothing yet', JSON.stringify(b));
    await ctx.close();
  }
  // F2: IMD Daily's undated-number issues read "2 issues"
  {
    const { ctx, p } = await page(w);
    await p.goto(`${BASE}#/profile/0xe085327c5ad2f77147f10973fed45fb19d734f7e?view=collected`);
    await p.waitForSelector('.col-card', { timeout: 15000 });
    const cards = await p.evaluate(() => [...document.querySelectorAll('.col-card')].map((c) => [c.querySelector('.col-head .name').textContent, c.querySelector('.count').textContent, [...c.querySelectorAll('.tile-name')].map((x) => x.textContent).join(' / ')]));
    const daily = cards.find((c) => /IMD Daily/.test(c[0]));
    say(`${w}: IMD Daily card counts issues`, daily && daily[1] === '2 issues', JSON.stringify(daily));
    await ctx.close();
  }
  // F3: an order-only wallet, the clock at 17 Dec 2026 01:35 UTC: its orders mark the strip and its first day
  {
    const { ctx, p } = await page(w, { clock: '2026-12-17T01:35:00Z' });
    await p.goto(`${BASE}#/profile/0x00856bd495941f3b95da5b7e374c76d822c9059e?view=built`);
    await p.waitForSelector('.box-sum .sq', { timeout: 15000, state: 'attached' });
    await p.waitForTimeout(1500);
    const s = await p.evaluate(() => { const sum = [...document.querySelectorAll('.box-sum')].find((x) => x.offsetParent); const sq = [...sum.querySelectorAll('.sq')];
      return { line: sum.querySelector('.counts').textContent, n: sq.length, ink: sq.filter((x) => x.classList.contains('on')).length, last: sq[sq.length - 1].title, lastOn: sq[sq.length - 1].classList.contains('on'), cnt: sum.querySelector('.act-count').textContent }; });
    say(`${w}: order-only wallet: strip has ink, today on, count = ink`, s.n === 30 && s.ink > 0 && s.lastOn && s.last === '2026-12-17' && s.cnt === `active on ${s.ink} of the last 30 days`, JSON.stringify(s));
    say(`${w}: order-only wallet: summary has its jobs, no "0 events", and ends with since`, /^\d+ jobs? · since \d+ [a-z]{3}/.test(s.line), s.line);
    await ctx.close();
  }
}
// F4: an open thread at 390 follows its tile's row when the page is widened to 1280, keeping its focus
{
  const { ctx, p } = await page(390);
  await p.goto(`${BASE}#/profile/0x887b86b6b6957f7bbea88b8cefd392f39236a88c?view=collected`);
  await p.waitForSelector('.col-card .tile', { timeout: 15000 });
  await p.waitForTimeout(2500); // the notes walk has settled (its last answer redraws the page)
  const idx = await p.evaluate(() => [...document.querySelector('.col-grid').children].findIndex((li) => li.querySelector('.tile-name')?.textContent === 'door 15'));
  await p.evaluate((i) => document.querySelector('.col-grid').children[i].querySelector('.tile').click(), idx);
  await p.waitForSelector('.col-thread .thread-box', { timeout: 5000 }).catch(() => {});
  const pos = () => p.evaluate(() => { const g = document.querySelector('.col-grid'); const kids = [...g.children]; const th = kids.findIndex((x) => x.classList.contains('col-thread'));
    return { th, cols: getComputedStyle(g).gridTemplateColumns.split(' ').length, open: kids.findIndex((x) => x.querySelector('.tile[aria-expanded="true"]')), focusIn: Boolean(document.activeElement && document.querySelector('.col-thread')?.contains(document.activeElement)), text: document.querySelector('.col-thread-head')?.textContent }; });
  const a = await pos();
  const rowEnd = (at, cols) => Math.floor(at / cols) * cols + cols;
  say('390: thread after the tile\'s row of 3', a.cols === 3 && a.th === rowEnd(a.open, 3), JSON.stringify(a));
  await p.evaluate(() => document.querySelector('.col-thread button, .col-thread textarea, .col-thread a')?.focus());
  const f0 = await pos();
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.waitForTimeout(600);
  const b = await pos();
  say('390 → 1280: thread moves to the end of the tile\'s row of 5', b.cols === 5 && b.th === rowEnd(b.open, 5), JSON.stringify(b));
  say('390 → 1280: thread keeps its contents and focus', b.text === a.text && (!f0.focusIn || b.focusIn), `focus before ${f0.focusIn}, after ${b.focusIn}`);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(600);
  const c = await pos();
  say('1280 → 390: back after the row of 3', c.cols === 3 && c.th === rowEnd(c.open, 3), JSON.stringify(c));
  await p.screenshot({ path: `${process.env.SHOTS || 'test/scratch'}/rev-thread-390.png` });
  await ctx.close();
}
await browser.close(); srv.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
