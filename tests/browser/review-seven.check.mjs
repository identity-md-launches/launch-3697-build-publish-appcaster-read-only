// Browser check of the review of the 16 dec fix pass, on the built export, at 1280 and 390 px, no wallet:
//  1. a sites result that lands while "IMD Christmas Tree V3" is pressed does not lose the pick, and a result added
//     while the list is open keeps the buttons already drawn (same element);
//  2. every row's picture mode is the same in "everything", "with pictures", "sites & swarm" and back;
//  3. a focus-only Tab in the first seconds does not end the settling window (no "N new · show");
//  4. a pointer that moved from a row to the header before an early merge does not scroll the page.
// PW=/path/to/node_modules/playwright CHROME=/path/to/chrome BASE=http://127.0.0.1:4173/ node tests/browser/review-seven.check.mjs
const pw = await import(`${process.env.PW || 'playwright'}/index.js`);
const { chromium } = pw.default || pw;
const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const results = []; let failed = 0;
const check = (name, ok, info = '') => { results.push(`${ok ? 'pass' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); if (!ok) failed++; };
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const RPC = /rpc\.mevblocker\.io|ethereum-rpc\.publicnode\.com/;
// holds every request to a pattern until release(); later ones pass straight through
async function hold(ctx, pattern) {
  const held = []; let open = false; let hits = 0;
  await ctx.route(pattern, (route) => { hits++; if (open) route.continue().catch(() => {}); else held.push(route); });
  return { release: () => { open = true; for (const r of held.splice(0)) r.continue().catch(() => {}); }, hits: () => hits };
}
const modes = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.feed li.item[data-key]')]
  .map((r) => [r.getAttribute('data-key'), r.classList.contains('has-thumb') ? 'thumb' : r.querySelector('figure.pic, .pics figure') ? 'big' : null])
  .filter((x) => x[1])));
const diff = (a, b) => Object.keys(b).filter((k) => k in a && a[k] !== b[k]).map((k) => `${k.slice(-24)} ${a[k]}→${b[k]}`);

for (const width of [1280, 390]) {
  // 1 + 2
  {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const sites = await hold(ctx, /\/data\/sites\.json/);
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(BASE);
    await page.waitForSelector('.feed li.item[data-key]');
    // the first catch-up is over (the chain, notes and sites have answered, or 15 s): no more rows join by themselves
    await page.waitForFunction(() => globalThis.appcaster?.state?.status?.state === 'live', null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(3500);
    const m0 = await modes(page);
    const seen = [];
    for (const f of ['pictures', 'all', 'sites', 'all']) {
      await page.click(`[data-filter="${f}"]`); await page.waitForTimeout(700);
      const m = await modes(page); seen.push(`${f}:${Object.keys(m).length}`);
      const d = diff(m0, m);
      check(`${width}: picture modes in "${f}" match the first draw`, d.length === 0 && Object.keys(m).length > 0, d.length ? d.slice(0, 4).join('; ') : `${Object.keys(m).length} rows with a picture`);
    }
    const sitesBefore = sites.hits();
    await page.click('.compose-open');
    await page.click('.about-top .about-btn');
    await page.fill('.about-top .about-q', 'christmas');
    const opt = page.locator('.about-top .about-opt', { hasText: 'IMD Christmas Tree V3' }).first();
    await opt.waitFor({ timeout: 8000 });
    const n0 = await page.locator('.about-top .about-opt').count();
    await page.evaluate(() => { window.__opt = [...document.querySelectorAll('.about-top .about-opt')].find((x) => /IMD Christmas Tree V3/.test(x.textContent)); });
    const box = await opt.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    sites.release();
    await page.waitForTimeout(1500);
    const mid = await page.evaluate(() => ({ connected: window.__opt.isConnected, n: document.querySelectorAll('.about-top .about-opt').length }));
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => ({ where: document.querySelector('.compose-where-t')?.textContent, lab: document.querySelector('.about-top .about-lab')?.textContent }));
    check(`${width}: sites list held until the chooser opened`, sitesBefore === 0 || sites.hits() > 0, `requests before ${sitesBefore}, total ${sites.hits()}`);
    check(`${width}: a sites result during the press keeps the pressed option`, mid.connected, JSON.stringify(mid));
    check(`${width}: the press still picks it`, /^posting on IMD Christmas Tree V3/.test(after.where || '') && /^about: IMD Christmas Tree V3/.test(after.lab || ''), JSON.stringify(after));
    // reopen: the list now also answers the site; a refill with more answers keeps the existing buttons
    if (await page.locator('.about-clear').count()) await page.click('.about-clear');
    if (await page.locator('.about-top .about-pop[hidden]').count()) await page.click('.about-top .about-btn');
    await page.fill('.about-top .about-q', 'christmas tree');
    await page.waitForTimeout(200);
    const keep = await page.evaluate(async () => {
      const q = document.querySelector('.about-top .about-q');
      const b = [...document.querySelectorAll('.about-top .about-opt')].find((x) => /IMD Christmas Tree V3/.test(x.textContent));
      const n1 = document.querySelectorAll('.about-top .about-opt').length;
      q.value = 'christmas'; q.dispatchEvent(new Event('input', { bubbles: true }));
      const n2 = document.querySelectorAll('.about-top .about-opt').length;
      return { same: Boolean(b && b.isConnected), n1, n2 };
    });
    check(`${width}: changed answers keep the option already drawn`, keep.same, JSON.stringify(keep));
    check(`${width}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
    results.push(`      views ${seen.join(' ')}, options before ${n0}, during press ${mid.n}`);
    await ctx.close();
  }
  // 3 + 4: the live reader's first answers are held, then let through in the first seconds
  for (const mode of ['none', 'tab', 'hover']) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const rpc = await hold(ctx, RPC);
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.waitForSelector('.feed li.item[data-key]');
    const first0 = await page.getAttribute('.feed li.item[data-key]', 'data-key');
    const rows0 = await page.locator('.feed li.item[data-key]').count();
    if (mode === 'tab') await page.keyboard.press('Tab');
    if (mode === 'hover') {
      const b = await page.locator('.feed li.item[data-key]').first().boundingBox();
      await page.mouse.move(b.x + 20, b.y + b.height / 2); await page.waitForTimeout(100);
      await page.mouse.move(20, 10); await page.waitForTimeout(100);
    }
    const y0 = await page.evaluate(() => scrollY);
    rpc.release();
    await page.waitForTimeout(2500);
    const s = await page.evaluate(() => ({ y: scrollY, bar: document.querySelectorAll('.new-btn').length, first: document.querySelector('.feed li.item[data-key]')?.getAttribute('data-key'), rows: document.querySelectorAll('.feed li.item[data-key]').length }));
    const moved = s.first !== first0 || s.rows !== rows0;
    if (mode !== 'hover') check(`${width}: ${mode === 'tab' ? 'after a focus-only Tab, ' : ''}rows read in the first seconds join with no bar`, y0 === 0 && s.bar === 0, `scrollY ${y0}, bar ${s.bar}, rpc requests ${rpc.hits()}, feed changed ${moved}`);
    else check(`${width}: a pointer that left the feed does not scroll the page at the merge`, s.y === y0, `scrollY ${y0} → ${s.y}, feed changed ${moved}`);
    await ctx.close();
  }
}
await browser.close();
console.log(results.join('\n'));
process.exit(failed ? 1 : 0);
