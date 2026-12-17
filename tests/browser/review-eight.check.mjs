// Browser check of the 17 dec review, on the built export, at 1280 and 390 px, no wallet. The node is mocked.
//  1. a click on the page margin while the skeleton shows does not put the known rows (ten newer events kept in
//     IndexedDB) behind "N new · show": the first row is the newest of them and no bar shows;
//  2. a click on the margin after the first draw keeps the first seconds open: an event read then joins the feed;
//     a click on a control that opens something (a thread) still ends them;
//  3. an About option pressed and released over the search field leaves the search working: a new query answers,
//     a reopened chooser answers its query, and Enter picks the right result.
// PW=/path/to/node_modules/playwright CHROME=/path/to/chrome BASE=http://127.0.0.1:4173/ node tests/browser/review-eight.check.mjs
import { readFileSync } from 'node:fs';
import { keccak256 } from '../../site/codec/keccak.mjs';
const pw = await import(`${process.env.PW || 'playwright'}/index.js`);
const { chromium } = pw.default || pw;
const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const results = []; let failed = 0;
const check = (name, ok, info = '') => { results.push(`${ok ? 'pass' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); if (!ok) failed++; };
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const home = JSON.parse(readFileSync(new URL('../../dist/data/home.json', import.meta.url), 'utf8'));
const SNAP = home.toBlock; const HASH = home.blockHash; const AS_OF = home.asOf;
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const WALLET = '0x030a3eeceb839031e8632b627bddefec50624a51';
const hex = (n) => `0x${n.toString(16)}`; const pad = (n) => `0x${BigInt(n).toString(16).padStart(64, '0')}`;
const txOf = (i) => `0x${(0xe0 + i).toString(16).repeat(32)}`;
// ten newer door events, as the live reader keeps them (home.mjs keepLive)
const kept = Array.from({ length: 10 }, (_, i) => ({ app: SV, block: SNAP + 1 + i, logIndex: 0, tx: txOf(i), time: AS_OF + 12 * (i + 1), event: 'Taken',
  args: { day: String(17 + i), wallet: WALLET, tokenId: String(900 + i) }, person: WALLET, tokenId: String(900 + i) }));
const RPC = /rpc\.mevblocker\.io|ethereum-rpc\.publicnode\.com|llamarpc|cloudflare-eth/;
// a node that knows blocks up to SNAP + 12 and one door 27 event at SNAP + 10, held until release()
async function mockNode(ctx, withEvent) {
  const B = SNAP + 10; const T_TAKEN = keccak256('Taken(uint256,address,uint256)');
  let open = false; const waiting = [];
  const answer = (m, p) => {
    if (m === 'eth_blockNumber') return hex(SNAP + 12);
    if (m === 'eth_chainId') return '0x1';
    if (m === 'eth_getBlockByNumber') { const n = p[0] === 'latest' || p[0] === 'finalized' || p[0] === 'safe' ? SNAP + 12 : Number(p[0]); return { number: hex(n), timestamp: hex(AS_OF + 12 * (n - SNAP)), hash: n === SNAP ? HASH : pad(n) }; }
    if (m === 'eth_getLogs') {
      const f = p[0] || {}; const from = Number(f.fromBlock); const to = f.toBlock === 'latest' ? SNAP + 12 : Number(f.toBlock);
      const addr = [].concat(f.address || []).map((a) => String(a).toLowerCase());
      if (withEvent && from <= B && B <= to && (!addr.length || addr.includes(SV))) {
        return [{ address: SV, topics: [T_TAKEN, pad(27), `0x${WALLET.slice(2).padStart(64, '0')}`], data: pad(927), blockNumber: hex(B), blockHash: pad(B),
          transactionHash: txOf(10), transactionIndex: '0x0', logIndex: '0x0', removed: false }];
      }
      return [];
    }
    if (m === 'eth_call') return '0x';
    if (m === 'eth_getCode') return '0x';
    return null;
  };
  await ctx.route(RPC, async (route) => {
    let body; try { body = JSON.parse(route.request().postData() || 'null'); } catch { body = null; }
    const one = (q) => ({ jsonrpc: '2.0', id: q?.id ?? 1, result: answer(q?.method, q?.params || []) });
    const res = Array.isArray(body) ? body.map(one) : one(body);
    const go = () => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(res) }).catch(() => {});
    const hasEvent = JSON.stringify(res).includes(T_TAKEN.slice(2, 20));
    if (hasEvent && !open) waiting.push(go); else go();
  });
  return { release: () => { open = true; for (const g of waiting.splice(0)) g(); }, held: () => waiting.length };
}
async function holdFile(ctx, pattern) {
  const held = []; let open = false;
  await ctx.route(pattern, (route) => { if (open) route.continue().catch(() => {}); else held.push(route); });
  return () => { open = true; for (const r of held.splice(0)) r.continue().catch(() => {}); };
}
const firstRow = (page) => page.evaluate(() => ({ text: document.querySelector('.feed li.item[data-key] .sentence')?.textContent?.trim().slice(0, 70) || '',
  bar: document.querySelector('.new-btn')?.textContent?.trim() || null, y: scrollY }));

for (const width of [1280, 390]) {
  // 1: ten known newer rows, a margin click before the first draw
  for (const click of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    await mockNode(ctx, false);
    const seed = await ctx.newPage(); await seed.goto(BASE); await seed.waitForSelector('.feed li.item[data-key]');
    await seed.evaluate(async ({ key, liveTo, events }) => {
      await new Promise((res) => { const o = indexedDB.open('appcaster', 1); o.onupgradeneeded = () => o.result.createObjectStore('live');
        o.onsuccess = () => { const tx = o.result.transaction('live', 'readwrite'); tx.objectStore('live').put({ key, liveTo, swarmTo: null, events, apps: {}, at: Date.now() / 1000 }, 'cursor'); tx.oncomplete = () => { o.result.close(); res(); }; }; });
    }, { key: `${SNAP}:${HASH.toLowerCase()}`, liveTo: SNAP + 12, events: kept });
    await seed.close();
    const release = await holdFile(ctx, /\/data\/home\.json/);
    const page = await ctx.newPage();
    await page.goto(BASE); await page.waitForSelector('.skel-items');
    if (click) await page.mouse.click(2, 100);
    release();
    await page.waitForSelector('.feed li.item[data-key]');
    const s = await firstRow(page);
    check(`${width}: ${click ? 'after a margin click on the skeleton, ' : ''}the first row is the newest known door and no bar shows`, /door 26\b/.test(s.text) && !s.bar, JSON.stringify(s));
    await ctx.close();
  }
  // 2: one event read in the first seconds; a margin click, a thread opened, or nothing before it
  for (const mode of ['none', 'margin', 'open']) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const node = await mockNode(ctx, true);
    const page = await ctx.newPage();
    await page.goto(BASE); await page.waitForSelector('.feed li.item[data-key]');
    const t0 = Date.now();
    for (let i = 0; i < 20 && !node.held(); i++) await page.waitForTimeout(100);
    if (mode === 'margin') await page.mouse.click(2, 100);
    if (mode === 'open') await page.locator('.feed li.item[data-key] [data-slot="talk"]').first().click();
    const y0 = await page.evaluate(() => scrollY);
    const heldBatch = node.held();
    node.release(); await page.waitForTimeout(1000);
    const s = await firstRow(page);
    const ms = Date.now() - t0;
    if (mode === 'open') check(`${width}: after a thread is opened, an event read then waits behind the bar`, Boolean(s.bar), `${JSON.stringify(s)}, ${ms} ms`);
    else check(`${width}: ${mode === 'margin' ? 'after a margin click, ' : ''}an event read in the first seconds joins with no bar`, heldBatch > 0 && /door 27\b/.test(s.text) && !s.bar && s.y === y0, `${JSON.stringify(s)}, batch held ${heldBatch}, ${ms} ms`);
    await ctx.close();
  }
  // 3: an About option pressed and released over the search field
  {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    await mockNode(ctx, false);
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(BASE); await page.waitForSelector('.feed li.item[data-key]');
    await page.click('.compose-open'); await page.click('.about-top .about-btn');
    await page.fill('.about-top .about-q', 'christmas');
    const opt = page.locator('.about-top .about-opt', { hasText: 'IMD Christmas Tree V3' }).first();
    await opt.waitFor({ timeout: 8000 });
    const ob = await opt.boundingBox(); const qb = await page.locator('.about-top .about-q').boundingBox();
    await page.mouse.move(ob.x + ob.width / 2, ob.y + ob.height / 2); await page.mouse.down();
    await page.mouse.move(qb.x + qb.width / 2, qb.y + qb.height / 2, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(850);
    await page.fill('.about-top .about-q', 'sidenotes'); await page.waitForTimeout(150);
    const opts = () => page.evaluate(() => [...document.querySelectorAll('.about-top .about-opt')].map((b) => b.textContent));
    const a = await opts();
    check(`${width}: after a release over the field, a new query answers`, a.some((x) => /sidenotes/i.test(x)) && !a.some((x) => /christmas/i.test(x)), a.join(' | '));
    // a release over the field right before a query (inside the 700 ms grace) answers once the grace ends
    await page.fill('.about-top .about-q', 'christmas'); await page.waitForTimeout(150);
    const ob2 = await opt.boundingBox();
    await page.mouse.move(ob2.x + ob2.width / 2, ob2.y + ob2.height / 2); await page.mouse.down();
    await page.mouse.move(qb.x + qb.width / 2, qb.y + qb.height / 2, { steps: 5 }); await page.mouse.up();
    await page.fill('.about-top .about-q', 'sidenotes'); await page.waitForTimeout(900);
    const a2 = await opts();
    check(`${width}: a query typed during the grace answers after it`, a2.some((x) => /sidenotes/i.test(x)) && !a2.some((x) => /christmas/i.test(x)), a2.join(' | '));
    // pressed, released over the field, closed at once and reopened: the reopened list answers its query
    await page.fill('.about-top .about-q', 'christmas'); await page.waitForTimeout(150);
    const ob3 = await opt.boundingBox();
    await page.mouse.move(ob3.x + ob3.width / 2, ob3.y + ob3.height / 2); await page.mouse.down();
    await page.mouse.move(qb.x + qb.width / 2, qb.y + qb.height / 2, { steps: 5 }); await page.mouse.up();
    await page.fill('.about-top .about-q', 'sidenotes');
    await page.keyboard.press('Escape'); await page.click('.about-top .about-btn'); await page.waitForTimeout(100);
    const b = await opts();
    check(`${width}: a reopened chooser answers its query`, b.some((x) => /sidenotes/i.test(x)) && !b.some((x) => /christmas/i.test(x)), b.join(' | '));
    await page.focus('.about-top .about-q'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
    const where = await page.evaluate(() => document.querySelector('.compose-where-t')?.textContent || '');
    check(`${width}: Enter picks the answered result`, /^posting on .*sidenotes/i.test(where), where);
    // a normal pick still works
    await page.click('.about-clear').catch(() => {});
    if (await page.locator('.about-top .about-pop[hidden]').count()) await page.click('.about-top .about-btn');
    await page.fill('.about-top .about-q', 'christmas'); await opt.waitFor();
    await opt.click(); await page.waitForTimeout(200);
    const where2 = await page.evaluate(() => document.querySelector('.compose-where-t')?.textContent || '');
    check(`${width}: a plain click still picks`, /^posting on IMD Christmas Tree V3/.test(where2), where2);
    check(`${width}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }
}
await browser.close();
console.log(results.join('\n'));
process.exit(failed ? 1 : 0);
