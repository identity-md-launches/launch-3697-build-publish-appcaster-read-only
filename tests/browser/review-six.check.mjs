// Browser check of the sixth review's findings, on the built export, at 1280 and 390 px:
//  1. a wallet that switches accounts while eth_sendTransaction is held: the sent row names the wallet that sent it;
//  2. choosing "OG · Swarm map" reads "posting on OG · Swarm map";
//  3. a delayed data/sites.json does not drop keyboard focus from the chooser's focused option.
// Run like note-box.check.mjs: PW=/path/to/node_modules/playwright BASE=http://127.0.0.1:4173/ node tests/browser/review-six.check.mjs
const pw = await import(`${process.env.PW || 'playwright'}/index.js`);
const { chromium } = pw.default || pw;
const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const ME = '0x' + '4'.repeat(40); const FIVE = '0x' + '5'.repeat(40);
const HASH = '0x' + 'e'.repeat(64);
const results = []; let failed = 0;
const check = (name, ok, info = '') => { results.push(`${ok ? 'pass' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); if (!ok) failed++; };
function targetOf(data) {
  const d = data.slice(10); const off = parseInt(d.slice(64, 128), 16) * 2;
  const len = parseInt(d.slice(off, off + 64), 16);
  return Buffer.from(d.slice(off + 64, off + 64 + len * 2), 'hex').toString('utf8');
}
// a wallet whose eth_sendTransaction is held until window.__release(); it switches to FIVE while held
const wallet = `(() => {
  window.__sent = []; const subs = [];
  let release; const held = new Promise((r) => { release = r; }); window.__release = () => release();
  window.ethereum = { on(ev, f) { if (ev === 'accountsChanged') subs.push(f); }, request: async ({ method, params }) => {
    if (method === 'eth_accounts') return [];
    if (method === 'eth_requestAccounts') return ['${ME}'];
    if (method === 'eth_chainId') return '0x1';
    if (method === 'eth_sendTransaction') { window.__sent.push(params[0]); await held; return '${HASH}'; }
    throw new Error('unexpected ' + method);
  } };
  window.__switch = (a) => subs.forEach((f) => f([a]));
})()`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const width of [1280, 390]) {
  // 1. account switch while the wallet holds the request; the receipt stays null
  {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(wallet);
    await page.route('**/*', async (route) => {
      const req = route.request(); let body = null;
      try { body = req.method() === 'POST' ? JSON.parse(req.postData() || 'null') : null; } catch { body = null; }
      if (body && !Array.isArray(body) && body.method === 'eth_getTransactionReceipt') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: body.id, result: null }) });
      return route.continue();
    });
    await page.goto(BASE + '#/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.compose-open', { timeout: 20000 });
    await page.click('.compose-open'); await page.fill('.compose textarea', 'switching wallets');
    await page.click('.compose .note-post');
    await page.waitForFunction(() => window.__sent.length === 1, null, { timeout: 5000 });
    await page.evaluate((a) => window.__switch(a), FIVE); await page.waitForTimeout(200);
    await page.evaluate(() => window.__release());
    await page.waitForFunction(() => document.querySelector('.feed > .items > li[data-key]')?.getAttribute('data-key')?.startsWith('note:sent-'), null, { timeout: 8000 }).catch(() => {});
    const sent = await page.evaluate(() => window.__sent[0]);
    const top = await page.evaluate(() => { const li = document.querySelector('.feed > .items > li[data-key]'); return { key: li?.getAttribute('data-key'), s: li?.querySelector('.sentence')?.textContent, st: li?.querySelector('.note-status')?.textContent, hrefs: Array.from(li?.querySelectorAll('.sentence a') || []).map((a) => a.getAttribute('href')) }; });
    check(`${width}: the wallet was asked from 0x4444… with target eip155:1:0x4444…`, sent.from.toLowerCase() === ME && targetOf(sent.data) === `eip155:1:${ME}`);
    check(`${width}: the sent row names 0x4444… after a switch to 0x5555…`, /^0x4444…4444 posted$/.test(top.s || '') && /^sent · view transaction/.test(top.st || ''), JSON.stringify(top));
    check(`${width}: the sent row's author link opens 0x4444…'s profile`, top.hrefs.some((h) => h && h.toLowerCase().includes(ME)) && !top.hrefs.some((h) => h && h.toLowerCase().includes(FIVE)), top.hrefs.join(' '));
    check(`${width}: no script errors (switch)`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  // 2 and 3. the sites list held back; keyboard focus through its arrival, then a middle-dot name
  {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } }); const page = await ctx.newPage();
    let releaseSites; const gate = new Promise((r) => { releaseSites = r; });
    await page.route('**/data/sites.json', async (route) => { await gate; return route.continue(); });
    await page.goto(BASE + '#/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.compose-open', { timeout: 20000 });
    await page.click('.compose-open');
    await page.focus('.compose .about-btn'); await page.keyboard.press('ArrowDown');
    await page.keyboard.type('Forecast Bounty'); await page.waitForTimeout(150);
    await page.keyboard.press('ArrowDown');
    const before = await page.evaluate(() => document.activeElement?.getAttribute('data-target'));
    releaseSites();
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.compose .about-opt')).some((b) => /^https:/.test(b.getAttribute('data-target'))), null, { timeout: 8000 }).catch(() => {});
    const after = await page.evaluate(() => ({ tag: document.activeElement?.tagName, t: document.activeElement?.getAttribute('data-target'), n: document.querySelectorAll('.compose .about-opt').length }));
    check(`${width}: focus stays on the app option when the sites list arrives`, /^eip155:1:0x/.test(before || '') && after.t === before && after.n >= 2, `${before} → ${JSON.stringify(after)}`);
    await page.keyboard.press('Enter');
    const line = await page.$eval('.compose-where-t', (e) => e.textContent);
    check(`${width}: Enter then picks it`, line.startsWith('posting on Forecast'), line);
    await page.click('.compose .about-btn'); await page.fill('.compose .about-q', 'Swarm map'); await page.waitForTimeout(150);
    const og = await page.$$eval('.compose .about-opt', (b) => b.map((x) => [x.textContent, x.getAttribute('data-target')]).find(([w]) => w.startsWith('OG · Swarm map')));
    if (og) await page.click(`.compose .about-opt[data-target="${og[1]}"]`);
    const line2 = await page.$eval('.compose-where-t', (e) => e.textContent);
    check(`${width}: "OG · Swarm map" reads "posting on OG · Swarm map"`, Boolean(og) && line2 === 'posting on OG · Swarm map', `${og?.[0]} → ${line2}`);
    await ctx.close();
  }
}
await browser.close();
console.log(results.join('\n'));
console.log(`\n${results.length - failed} pass, ${failed} fail`);
process.exit(failed ? 1 : 0);
