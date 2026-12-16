// Browser check of the 16 dec fix pass on the built export, at 1280 and 390 px, no wallet:
//  1. an "input" event fired between pointerdown and click on an option still picks it (the phone case);
//  2. the top button reads "about: {name} ▾" after a pick and "about… ▾" after ×; the field is 16 px at 390;
//  3. a row's switch from "the swarm job that made it" to "door 15" keeps the typed words and focuses the box;
//  4. door 15 rows keep their picture modes after "with pictures" → "everything";
//  5. no "N new · show" in the first seconds of a load.
// PW=/path/to/node_modules/playwright CHROME=/path/to/chrome BASE=http://127.0.0.1:4173/ node tests/browser/fix-seven.check.mjs
const pw = await import(`${process.env.PW || 'playwright'}/index.js`);
const { chromium } = pw.default || pw;
const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const results = []; let failed = 0;
const check = (name, ok, info = '') => { results.push(`${ok ? 'pass' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); if (!ok) failed++; };
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const width of [1280, 390]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.feed li.item[data-key]');
  const bars = [];
  for (const ms of [0, 1000, 2500]) { await page.waitForTimeout(ms ? 1000 : 0); bars.push(await page.locator('.new-btn').count()); }
  check(`${width}: no "N new · show" in the first seconds`, bars.every((n) => n === 0), `bars ${bars.join(',')}`);
  const modes = () => page.evaluate(() => [...document.querySelectorAll('.feed li.item')].filter((r) => /door 15 of/.test(r.querySelector('.sentence')?.textContent || ''))
    .map((r) => `${r.getAttribute('data-key')}=${r.classList.contains('has-thumb') ? 'thumb' : r.querySelector('figure.pic, .pics figure') ? 'big' : 'none'}`).join(' '));
  await page.waitForTimeout(1500);
  const m1 = await modes();
  await page.click('[data-filter="pictures"]'); await page.waitForTimeout(600); await page.click('[data-filter="all"]'); await page.waitForTimeout(800);
  const m2 = await modes();
  check(`${width}: door 15 picture modes unchanged by a redraw`, m1 === m2 && /=big/.test(m2), `${m1} → ${m2}`);
  // 1 + 2: the top box
  await page.click('.compose-open');
  await page.click('.about-top .about-btn');
  await page.fill('.about-top .about-q', 'christmas');
  await page.waitForSelector('.about-top .about-opt', { timeout: 8000 }).catch(() => {});
  const f = await page.evaluate(() => { const q = document.querySelector('.about-top .about-q'); return { ac: q.getAttribute('autocorrect'), cap: q.getAttribute('autocapitalize'), sp: q.getAttribute('spellcheck'), fs: getComputedStyle(q).fontSize }; });
  check(`${width}: field attributes`, f.ac === 'off' && f.cap === 'off' && f.sp === 'false', JSON.stringify(f));
  if (width === 390) check('390: search field is 16 px', f.fs === '16px', f.fs);
  const pick = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.about-top .about-opt')].find((x) => /Christmas Tree/i.test(x.textContent)) || document.querySelector('.about-top .about-opt');
    if (!b) return null;
    const name = b.textContent;
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    document.querySelector('.about-top .about-q').dispatchEvent(new Event('input', { bubbles: true }));
    const still = b.isConnected; b.click();
    return { name, still, where: document.querySelector('.compose-where-t').textContent, lab: document.querySelector('.about-top .about-lab').textContent };
  });
  check(`${width}: input between pointerdown and click still picks`, Boolean(pick && pick.still && /^posting on /.test(pick.where)), JSON.stringify(pick));
  check(`${width}: top button names the pick`, Boolean(pick && /^about: /.test(pick.lab)), pick?.lab);
  const lab = await page.evaluate(() => { const b = document.querySelector('.about-top .about-btn'); const l = b.querySelector('.about-lab'); return { fits: b.getBoundingClientRect().right <= document.documentElement.clientWidth, cut: l.scrollWidth > l.clientWidth }; });
  check(`${width}: the button stays inside the page`, lab.fits, JSON.stringify(lab));
  await page.click('.about-clear');
  check(`${width}: × puts back "about…"`, (await page.textContent('.about-top .about-lab')) === 'about…');
  // 3: a row's chooser
  const row = page.locator('.feed li.item', { hasText: 'the swarm painted door 15' }).first();
  if (await row.count()) {
    await row.locator('[data-slot="talk"]').click();
    await row.locator('.about-row .about-btn').click();
    await row.locator('.about-opt', { hasText: 'the swarm job that made it' }).click();
    await row.locator('.thread-box > form.note-box textarea').fill('kept words');
    await row.locator('.about-row .about-btn').click();
    await row.locator('.about-opt', { hasText: 'door 15' }).click();
    const r = await row.evaluate((li) => { const t = li.querySelector('.thread-box > form.note-box textarea'); return { v: t?.value, focus: document.activeElement === t, lab: li.querySelector('.about-row .about-lab')?.textContent }; });
    check(`${width}: a row switch keeps the draft and focuses the box`, r.v === 'kept words' && r.focus && /door 15/.test(r.lab || ''), JSON.stringify(r));
  } else check(`${width}: the swarm painted door 15 row is on the page`, false);
  check(`${width}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
}
await browser.close();
console.log(results.join('\n'));
process.exit(failed ? 1 : 0);
