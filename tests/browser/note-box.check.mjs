// Browser check of the note box, the "about" choosers, posts and the 390 px layout, on the built export.
// Playwright is not a dependency of this site: run it with a Playwright from outside the repository, e.g.
//   PW=/path/to/node_modules/playwright BASE=http://127.0.0.1:4173/ SHOTS=/tmp/shots node tests/browser/note-box.check.mjs
// with `npx vite preview --port 4173` (or any static server on dist/) running. Nothing here sends a transaction:
// the stub wallet answers accounts and refuses, or answers a made-up hash whose receipt the check itself serves.
const pw = await import(`${process.env.PW || "playwright"}/index.js`);
const { chromium } = pw.default || pw;
const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const SHOTS = process.env.SHOTS || null;
const ME = '0x' + '4'.repeat(40);
const SIDENOTES = '0x6225e2eacdf209fa4c28c14e645135176b805898';
const TOPIC = '0x94d608d7839641065dab138f6f1de153b120f8e2ab086f1b58f7a91c50e0197c';
const results = []; let failed = 0;
const check = (name, ok, info = '') => { results.push(`${ok ? 'pass' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); if (!ok) failed++; };

/** The target string inside post(text, target, parent, kind) calldata. */
function targetOf(data) {
  const d = data.slice(10); const off = parseInt(d.slice(64, 128), 16) * 2;
  const len = parseInt(d.slice(off, off + 64), 16);
  return Buffer.from(d.slice(off + 64, off + 64 + len * 2), 'hex').toString('utf8');
}
const word = (x) => BigInt(x).toString(16).padStart(64, '0');
const str = (s) => { const b = Buffer.from(s, 'utf8'); let x = b.toString('hex'); while (x.length % 64) x += '0'; return word(b.length) + x; };
/** A Note log as the contract writes it (the fields decodeNote reads). */
function noteLog(id, author, target, text, block, tx) {
  const t = str(target); const head = 8 * 32;
  const data = '0x' + word(0) + word(0) + word(0) + word(0) + word(0) + word(0) + word(head) + word(head + t.length / 2) + t + str(text);
  return { address: SIDENOTES, topics: [TOPIC, id, '0x' + author.slice(2).padStart(64, '0')], data, blockNumber: '0x' + block.toString(16), logIndex: '0x0', transactionHash: tx };
}

/** A stub browser wallet: `mode` 'refuse' (code 4001) or 'send' (answers a hash). Every request is recorded. */
const walletScript = (mode) => `(() => {
  window.__asked = []; window.__sent = [];
  window.ethereum = { request: async ({ method, params }) => {
    window.__asked.push(method);
    if (method === 'eth_accounts') return [];
    if (method === 'eth_requestAccounts') return ['${ME}'];
    if (method === 'eth_chainId') return '0x1';
    if (method === 'eth_sendTransaction') {
      window.__sent.push(params[0]);
      if (window.__mode === 'refuse' || '${mode}' === 'refuse' && !window.__mode) { const e = new Error('User rejected'); e.code = 4001; throw e; }
      return '0x' + 'e'.repeat(64);
    }
    throw new Error('unexpected ' + method);
  }, on() {} };
})()`;

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function open(width, { wallet = null, hash = '#/' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errors.push(m.text()); });
  if (wallet) await page.addInitScript(walletScript(wallet));
  await page.goto(BASE + hash, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.compose, .col-main, .people-view', { timeout: 20000 });
  await page.waitForTimeout(1500);
  return { page, ctx, errors };
}
const tops = (page) => page.evaluate(() => {
  const out = {};
  for (const li of document.querySelectorAll('.feed > .items > li[data-key]')) out[li.getAttribute('data-key')] = li.getBoundingClientRect().top + window.scrollY;
  for (const sel of ['.top', '.strip', '.compose']) { const e = document.querySelector(sel); if (e) out[sel] = e.getBoundingClientRect().top + window.scrollY; }
  return out;
});

for (const width of [1280, 390]) {
  // ---- without a wallet ----
  {
    const { page, ctx, errors } = await open(width);
    const closed = await page.$eval('.compose', (e) => ({ h: e.getBoundingClientRect().height, t: e.textContent.trim(), w: e.getBoundingClientRect().width, cards: document.querySelector('.feed > .items > li')?.getBoundingClientRect().width, vw: document.documentElement.clientWidth, chipsBelow: e.nextElementSibling?.classList.contains('chips') }));
    check(`${width}: closed box is one line "write a note", above the chips`, closed.t === 'write a note' && closed.h < 60 && closed.chipsBelow, JSON.stringify(closed));
    check(`${width}: box is the cards' width`, Math.abs(closed.w - closed.cards) < 1.5 && (width > 680 || Math.abs(closed.w - closed.vw) < 1.5), `${closed.w} vs ${closed.cards} (viewport ${closed.vw})`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/feed-${width}-closed.png` });
    const before = await tops(page);
    await page.click('.compose-open');
    await page.waitForTimeout(300);
    const after = await tops(page);
    const deltas = Object.keys(before).filter((k) => k in after && !['.top', '.strip', '.compose'].includes(k)).map((k) => Math.round((after[k] - before[k]) * 10) / 10);
    const push = deltas[0];
    check(`${width}: opening pushes every row down by one same amount`, push > 0 && deltas.every((d) => Math.abs(d - push) < 0.6), `push ${push}, ${deltas.length} rows`);
    check(`${width}: nothing above the box moves`, ['.top', '.strip', '.compose'].every((k) => !(k in before) || Math.abs(after[k] - before[k]) < 0.6));
    const layout = await page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      return { about: r('.compose .about-btn'), where: r('.compose-where'), count: r('.compose .note-count'), post: r('.compose .note-post'), focus: document.activeElement?.id,
        whereT: document.querySelector('.compose-where')?.textContent, cost: document.querySelector('.compose .note-cost')?.textContent, ta: r('.compose textarea') };
    });
    check(`${width}: open box: text area, then about / where / counter / post, then the cost line`, layout.focus === 'compose-text' && layout.whereT === 'posting to your profile' && /public forever/.test(layout.cost) && layout.about.top > layout.ta.bottom, `${layout.whereT} · ${layout.cost}`);
    const oneLine = (a, b) => Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 4;
    if (width === 390) check('390: the chooser and "posting…" on one line, counter and "post" on the next', oneLine(layout.about, layout.where) && oneLine(layout.count, layout.post) && layout.count.top > layout.where.bottom - 1);
    else check('1280: about, where, counter and post on one line', oneLine(layout.about, layout.post) && oneLine(layout.where, layout.count));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/feed-${width}-open.png` });
    // no wallet: "post" says so and keeps the text
    await page.fill('.compose textarea', 'hello from a test');
    await page.click('.compose .note-post');
    await page.waitForTimeout(200);
    const said = await page.$eval('.compose-status', (e) => e.textContent);
    check(`${width}: without a wallet, post asks nothing and keeps the text`, /not posted/.test(said) && (await page.inputValue('.compose textarea')) === 'hello from a test', said);
    // Escape closes only an empty box; closing puts every row back
    await page.focus('.compose textarea'); await page.keyboard.press('Escape');
    check(`${width}: Escape does not close a box with text`, Boolean(await page.$('.compose textarea')));
    await page.fill('.compose textarea', ''); await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const back = await tops(page);
    const moved = Object.keys(before).filter((k) => k in back && Math.abs(back[k] - before[k]) > 0.6);
    check(`${width}: Escape closes the empty box and every row returns to its place`, !(await page.$('.compose textarea')) && moved.length === 0 && (await page.evaluate(() => document.activeElement?.className)) === 'compose-open', moved.join(','));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${width}: no sideways overflow on the feed`, over <= 0, String(over));
    check(`${width}: no script errors (no wallet)`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }
  // ---- with a wallet ----
  {
    const { page, ctx, errors } = await open(width, { wallet: 'refuse' });
    const asked0 = await page.evaluate(() => window.__asked.filter((m) => m !== 'eth_accounts').length);
    check(`${width}: the wallet is not asked on load`, asked0 === 0);
    await page.click('.compose-open');
    await page.fill('.compose textarea', 'a post about me');
    await page.click('.compose .note-post');
    await page.waitForFunction(() => /not posted/.test(document.querySelector('.compose-status')?.textContent || ''), null, { timeout: 5000 });
    const sent1 = await page.evaluate(() => window.__sent.at(-1));
    check(`${width}: nothing picked: the target is the poster's own address`, sent1 && targetOf(sent1.data) === `eip155:1:${ME}` && sent1.to === SIDENOTES && sent1.value === '0x0', sent1 && targetOf(sent1.data));
    check(`${width}: a refusal says "not posted" and keeps the text`, (await page.$eval('.compose-status', (e) => e.textContent)) === 'not posted' && (await page.inputValue('.compose textarea')) === 'a post about me');
    // pick an app with the chooser
    await page.click('.compose .about-btn');
    await page.keyboard.type('swarmvent');
    await page.waitForTimeout(150);
    const opts = await page.$$eval('.compose .about-opt', (b) => b.map((x) => [x.textContent, x.getAttribute('data-target')]));
    check(`${width}: the chooser finds apps by name`, opts.some(([, t]) => /^eip155:1:0x[0-9a-f]{40}$/.test(t)), JSON.stringify(opts.slice(0, 3)));
    const pick = opts.find(([, t]) => /^eip155:1:/.test(t));
    await page.click(`.compose .about-opt[data-target="${pick[1]}"]`);
    check(`${width}: a pick reads "posting on {name}"`, (await page.$eval('.compose-where-t', (e) => e.textContent)) === `posting on ${pick[0]}`);
    await page.click('.compose .note-post');
    await page.waitForFunction(() => window.__sent.length === 2, null, { timeout: 5000 });
    check(`${width}: a pick writes that app`, targetOf((await page.evaluate(() => window.__sent[1])).data) === pick[1]);
    // a site by name
    await page.click('.compose .about-btn');
    await page.keyboard.type('imd.site');
    await page.waitForTimeout(150);
    const site = (await page.$$eval('.compose .about-opt', (b) => b.map((x) => x.getAttribute('data-target')))).find((t) => /^https:\/\//.test(t));
    if (site) {
      await page.click(`.compose .about-opt[data-target="${site}"]`);
      await page.click('.compose .note-post');
      await page.waitForFunction(() => window.__sent.length === 3, null, { timeout: 5000 });
      check(`${width}: a site pick writes that site's address`, targetOf((await page.evaluate(() => window.__sent[2])).data) === site, site);
    } else check(`${width}: a site can be found by name`, false);
    await page.click('.about-clear');
    check(`${width}: × clears the pick`, (await page.$eval('.compose-where-t', (e) => e.textContent)) === 'posting to your profile');
    // a successful post: the hash answers, the receipt (served here) holds the new note; its row tops the feed
    const id = '0x' + 'f'.repeat(64); const hash = '0x' + 'e'.repeat(64);
    await page.route('**/*', async (route) => {
      const req = route.request();
      let body = null; try { body = req.method() === 'POST' ? JSON.parse(req.postData() || 'null') : null; } catch { body = null; }
      if (body && !Array.isArray(body) && body.method === 'eth_getTransactionReceipt' && body.params?.[0] === hash) {
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { status: '0x1', transactionHash: hash, blockNumber: '0x' + (99999999).toString(16), logs: [noteLog(id, ME, `eip155:1:${ME}`, 'a post about me', 99999999, hash)] } }) });
      }
      return route.continue();
    });
    await page.evaluate(() => { window.__mode = 'send'; });
    await page.click('.compose .note-post');
    await page.waitForFunction(() => document.querySelector('.feed > .items > li[data-key]')?.getAttribute('data-key')?.startsWith('note:0xffff'), null, { timeout: 15000 }).catch(() => {});
    const top = await page.evaluate(() => { const li = document.querySelector('.feed > .items > li[data-key]'); return { key: li?.getAttribute('data-key'), s: li?.querySelector('.sentence')?.textContent, st: li?.querySelector('.note-status')?.textContent, out: Boolean(li?.querySelector('[data-out]')), all: Boolean(li?.querySelector('.all-notes')), tx: Boolean(li?.querySelector('.tx-link')) }; });
    check(`${width}: after sending, the post is the first row: "{author} posted", "posted · view transaction"`, top.key === `note:${id}` && / posted$/.test(top.s || '') && top.st === 'posted · view transaction', JSON.stringify(top));
    check(`${width}: a post's bar has bubble, heart and tx, no "app ↗" and no "all notes on"`, top.tx && !top.out && !top.all);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/feed-${width}-posted.png` });
    await page.unroute('**/*');
    // a row about a painted door: the note goes to the door; the chooser switches it to the job
    await page.evaluate(() => { window.__mode = 'refuse'; });
    const rows = await page.$$('.feed > .items > li[data-key]');
    let found = false;
    for (const li of rows.slice(0, 80)) {
      const sentence = await li.$eval('.sentence', (e) => e.textContent).catch(() => '');
      if (!/the swarm painted door \d+/.test(sentence)) continue;
      const talk = await li.$('.bar [data-slot="talk"], .bar .act');
      if (!talk) continue;
      await talk.scrollIntoViewIfNeeded(); await talk.click(); await page.waitForTimeout(250);
      const chooser = await li.$('.thread-box > .about-row');
      if (!chooser) { await talk.click(); continue; }
      found = true;
      const day = sentence.match(/door (\d+)/)[1];
      const lab = await li.$eval('.thread-box .note-label', (e) => e.textContent);
      const ab = await li.$eval('.about-row .about-btn', (e) => e.textContent.trim());
      check(`${width}: a door row's note goes to the door by default`, lab === `add a note on door ${day} of Swarmvent Calendar` && ab === `about: door ${day} ▾`, `${lab} · ${ab}`);
      const hb = await page.evaluate((el) => [el.querySelector('.about-row .about-btn').getBoundingClientRect().height, el.querySelector('.bar .act').getBoundingClientRect().height], li);
      check(`${width}: the row chooser has the bar items' height`, Math.abs(hb[0] - hb[1]) < 0.6, hb.join(' vs '));
      await li.$eval('.thread-box textarea', (e) => e.focus()); await page.keyboard.type('door note');
      await li.$eval('.thread-box .note-post', (b) => b.click());
      await page.waitForTimeout(400);
      const t1 = targetOf((await page.evaluate(() => window.__sent.at(-1))).data);
      check(`${width}: the door row writes to the door's token`, /^eip155:1:0xa6c835f3791bea91820267155e1291b752128376\/\d+$/.test(t1), t1);
      await li.$eval('.about-row .about-btn', (b) => b.click());
      const opts2 = await li.$$eval('.about-row .about-opt', (b) => b.map((x) => x.textContent));
      check(`${width}: the row chooser has exactly the thing and "the swarm job that made it"`, opts2.length === 2 && opts2[1] === 'the swarm job that made it', JSON.stringify(opts2));
      await li.$$eval('.about-row .about-opt', (b) => b[1].click());
      await page.waitForTimeout(250);
      const lab2 = await li.$eval('.thread-box .note-label', (e) => e.textContent);
      check(`${width}: after choosing the job, the label names it`, /^add a note on this swarm job: \S/.test(lab2), lab2);
      await li.$eval('.thread-box textarea', (e) => e.focus()); await page.keyboard.type('job note');
      await li.$eval('.thread-box .note-post', (b) => b.click());
      await page.waitForTimeout(400);
      const t2 = targetOf((await page.evaluate(() => window.__sent.at(-1))).data);
      check(`${width}: after the chooser changed, it writes to the job`, /^imd:job:[0-9a-f-]+$/.test(t2), t2);
      if (width === 390) {
        const own = await page.evaluate((el) => { const a = el.querySelector('.about-row').getBoundingClientRect(); const f = el.querySelector('.thread-box .note-box').getBoundingClientRect(); return a.bottom <= f.top + 0.5; }, li);
        check('390: the row chooser sits on its own line above the box', own);
      }
      if (SHOTS) await li.screenshot({ path: `${SHOTS}/door-row-${width}.png` });
      break;
    }
    if (!found) check(`${width}: a painted-door row with a chooser is in the first rows`, false);
    check(`${width}: the wallet is asked only for posts (no signing, no approvals)`, (await page.evaluate(() => window.__asked)).every((m) => ['eth_accounts', 'eth_requestAccounts', 'eth_chainId', 'eth_sendTransaction'].includes(m)));
    check(`${width}: no script errors (wallet)`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }
  // ---- Sidenotes notes tab; app page and profile side boxes ----
  {
    const { page, ctx } = await open(width, { hash: `#/app/${SIDENOTES}` });
    await page.click('[data-focus="notes-tab:notes"]').catch(() => {});
    await page.waitForTimeout(500);
    const links = await page.$$eval('.notes-panel .all-notes', (b) => b.map((x) => x.textContent).filter((t) => /on Sidenotes$/.test(t)));
    check(`${width}: Sidenotes notes tab rows carry no "all N notes on Sidenotes"`, links.length === 0, links.join(','));
    await page.click('[data-focus="notes-tab:activity"]').catch(() => {});
    await page.waitForTimeout(400);
    if (width === 390) {
      const w = await page.evaluate(() => ({ rows: document.querySelector('.col-main .items > li, .col-main .head')?.getBoundingClientRect().width, boxes: [...document.querySelectorAll('.col-side .box, .side .box')].map((b) => b.getBoundingClientRect().width) }));
      check('390: app page side boxes are the rows\' width', w.boxes.length > 0 && w.boxes.every((x) => Math.abs(x - w.rows) < 1.5), JSON.stringify(w));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/sidenotes-390.png`, fullPage: false });
    }
    await ctx.close();
  }
  if (width === 390) {
    const { page, ctx } = await open(width, { hash: '#/people' });
    const prof = await page.$eval('a[href^="#/profile/0x"]', (a) => a.getAttribute('href')).catch(() => null);
    if (prof) {
      await page.goto(BASE + prof); await page.waitForTimeout(1500);
      const w = await page.evaluate(() => ({ rows: document.querySelector('.col-main .items > li')?.getBoundingClientRect().width, boxes: [...document.querySelectorAll('.side .box, .col-side .box')].map((b) => b.getBoundingClientRect().width) }));
      check('390: profile side boxes are the rows\' width', w.boxes.length > 0 && w.boxes.every((x) => Math.abs(x - w.rows) < 1.5), JSON.stringify(w));
    }
    await ctx.close();
  }
}
await browser.close();
console.log(results.join('\n'));
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
