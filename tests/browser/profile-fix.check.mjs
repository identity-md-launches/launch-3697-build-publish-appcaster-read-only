// Browser check of the fix pass after the profile pass, on the built export at 1280 and 390 px, no wallet.
// The chain, the sites list and the pictures are answered by this script; every other request off this machine is refused.
//  1. the job count in the summary is the built tab's number, "built · N", and no summary line in the header;
//  2. collected: a piece with no stored picture gets its token's current picture in place, nothing moves; a token with no
//     image stays a text tile with its wish (60 characters) and "#id"; no label is only the app's name;
//  3. an empty-looking wallet says "reading…" until both first reads answer; a failed one is named and "retry" asks again;
//  4. home: the chain's answer at 8 s with two rows joins in place with no bar; after a wheel, or after 15 s, the bar shows.
// PW=/path/to/node_modules/playwright CHROME=/path/to/chrome-headless-shell node tests/browser/profile-fix.check.mjs [part]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { keccak256 } from '../../site/codec/keccak.mjs';
const pw = await import(`${process.env.PW || 'playwright'}/index.js`);
const { chromium } = pw.default || pw;
const DIST = path.resolve(process.env.DIST || 'dist'); const SHOTS = process.env.SHOTS || 'test/scratch';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.gif': 'image/gif', '.jpg': 'image/jpeg' };
const srv = http.createServer(async (req, res) => {
  const p = path.join(DIST, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const out = []; let failed = 0;
const say = (n, ok, info = '') => { out.push(`${ok ? 'pass' : 'FAIL'}  ${n}${info !== '' ? `  (${info})` : ''}`); if (!ok) failed++; };

const PEG = '0xb9aae5df8205c0393e58782cd437bdeb94f1421d'; const EMPTY = '0x1234567890abcdef1234567890abcdef12345678';
const SV = '0xa6c835f3791bea91820267155e1291b752128376'; const CHANGEME = '0x23356e4960e00314949049ecf4651bd284294639';
const SIDENOTES = '0x6225e2eacdf209fa4c28c14e645135176b805898';
const home = JSON.parse(readFileSync(path.join(DIST, 'data/home.json'), 'utf8'));
const notes = JSON.parse(readFileSync(path.join(DIST, 'data/notes.json'), 'utf8'));
const NOTE_TOP = Math.max(...notes.logs.map((l) => parseInt(l.blockNumber, 16)));
const SNAP = home.toBlock; const HEAD = SNAP + 40;
const hex = (n) => `0x${n.toString(16)}`; const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const abiString = (s) => { const b = Buffer.from(s); let h = b.toString('hex'); while (h.length % 64) h += '0'; return `0x${word(32)}${word(b.length)}${h}`; };
const tokenJson = (j) => abiString(`data:application/json;base64,${Buffer.from(JSON.stringify(j)).toString('base64')}`);
const T_TAKEN = keccak256('Taken(uint256,address,uint256)');
const taken = (block, day, id) => ({ address: SV, topics: [T_TAKEN, `0x${word(day)}`, `0x${PEG.slice(2).padStart(64, '0')}`], data: `0x${word(id)}`, blockNumber: hex(block), blockHash: `0x${word(block)}`,
  transactionHash: `0x${(0xd000 + id).toString(16).padStart(4, '0').repeat(16)}`, transactionIndex: '0x0', logIndex: '0x0', removed: false });
const PNG = readFileSync(path.join(DIST, 'og.png'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** o.token(to, id): a tokenURI's json, answered after o.tokenAfter ms (else the defaults below); o.logs: app events; o.logsAfter / o.noteAfter: ms their read takes; o.logsFail() / o.noteFail(): it fails now; o.sites: ms. */
async function open(width, hash, o = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/api\.imd\.fun\/(sites|launches)/, async (r) => { await sleep(o.sites || 50); await r.fulfill({ status: 200, contentType: 'application/json', body: '{"sites":[],"launches":[]}' }).catch(() => {}); });
  await ctx.route(/\/ipfs\/.*\.(png|jpg|webp)/, async (r) => { await sleep(300); await r.fulfill({ status: 200, contentType: 'image/png', body: PNG }).catch(() => {}); });
  const asked = [];
  const answer = async (q) => {
    const ok = (result) => ({ jsonrpc: '2.0', id: q.id, result }); const bad = { jsonrpc: '2.0', id: q.id, error: { code: -32000, message: 'down' } };
    const p = q.params || [];
    if (q.method === 'eth_getLogs') {
      const addr = [].concat(p[0].address || []).map((a) => String(a).toLowerCase()); const from = parseInt(p[0].fromBlock, 16); const to = parseInt(p[0].toBlock, 16);
      if (addr.length === 1 && addr[0] === SIDENOTES && from === to) return ok(notes.logs.filter((l) => parseInt(l.blockNumber, 16) === from));
      if (JSON.stringify(p[0]).includes(T_TAKEN.slice(2)) || addr.includes(SV) || !addr.length) {
        if (o.logsAfter) await sleep(o.logsAfter);
        if (o.logsFail?.()) return bad;
        return ok((o.logs || []).filter((l) => parseInt(l.blockNumber, 16) >= from && parseInt(l.blockNumber, 16) <= to));
      }
      return ok([]);
    }
    if (q.method === 'eth_getBlockByNumber') { const n = /^0x/.test(p[0]) ? parseInt(p[0], 16) : HEAD; return ok({ number: hex(n), timestamp: hex(home.asOf + 12 * (n - SNAP)), hash: n === SNAP ? home.blockHash : `0x${word(n)}` }); }
    if (q.method === 'eth_blockNumber') return ok(hex(HEAD));
    if (q.method === 'eth_getCode') return ok('0x');
    if (q.method === 'eth_call') {
      const to = String(p[0].to).toLowerCase(); const data = String(p[0].data);
      if (to === SIDENOTES && data === '0x4313c30f') { if (o.noteAfter) await sleep(o.noteAfter); return o.noteFail?.() ? bad : ok(`0x${word(NOTE_TOP)}`); }
      if (data.startsWith('0xc87b56dd')) {
        const id = Number(BigInt(`0x${data.slice(10, 74)}`)); asked.push(`${to}:${id}`);
        if (o.token) { const j = o.token(to, id); if (j) { if (o.tokenAfter) await sleep(o.tokenAfter); return ok(tokenJson(j)); } }
        if (to === SV) return ok(tokenJson({ name: `Swarmvent Calendar door 16 #${id}`, image: 'ipfs://bafybeig5hsrunnrjvvpew4yg2fimjgepsiu23ibgdg5xwiearnc3rynzfa/artifacts/print.png' }));
        if (to === CHANGEME) return ok(tokenJson({ name: 'changeme', description: 'a wish' }));
      }
    }
    return bad;
  };
  await ctx.route(/rpc\.mevblocker\.io|ethereum-rpc\.publicnode\.com/, async (r) => {
    let b; try { b = JSON.parse(r.request().postData() || 'null'); } catch { b = null; }
    if (!b) return r.abort();
    const res = Array.isArray(b) ? await Promise.all(b.map(answer)) : await answer(b);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(res) }).catch(() => {});
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  const t0 = Date.now();
  // every state the profile goes through, from its first paint
  await p.addInitScript(() => { window.__seen = []; const look = () => { const vis = (x) => x && x.offsetParent !== null; const s = `${document.querySelector('.start-box') ? 'START' : '-'}|${[...document.querySelectorAll('.col-main .empty[role="status"], .box-sum .counts')].filter(vis).map((x) => x.textContent).join('|')}`; if (window.__seen.at(-1) !== s) window.__seen.push(s); }; new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true }); });
  await p.goto(BASE + hash);
  return { ctx, p, errs, asked, since: () => Date.now() - t0 };
}
const rowsNow = (p) => p.evaluate(() => ({ rows: [...document.querySelectorAll('.feed li.item[data-key]')].slice(0, 5).map((x) => x.getAttribute('data-tx') || x.getAttribute('data-key')), bar: document.querySelector('.new-btn')?.textContent || null }));

async function profile(w) {
  const { ctx, p, errs } = await open(w, `#/profile/${PEG}`);
  await p.waitForSelector('.box-sum .counts', { state: 'attached' }); await p.waitForSelector('.col-main .item'); await sleep(1500);
  const read = () => p.evaluate(() => { const vis = (x) => x.offsetParent !== null; return { sum: [...document.querySelectorAll('.box-sum .counts')].find(vis)?.textContent, head: document.querySelector('.profile-head').innerText, tabs: [...document.querySelectorAll('.col-main > .tabs .tab')].map((t) => t.textContent), over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
  const a = await read();
  await p.screenshot({ path: `${SHOTS}/fix-profile-${w}.png` });
  say(`${w}: summary has the jobs after the apps`, /^made 3 apps · \d+ jobs · \d+ events · \d+ mints · in \d+ apps · since \d+ [a-z]{3}$/.test(a.sum), a.sum);
  say(`${w}: no summary line in the header`, !/event|mint|made/.test(a.head), JSON.stringify(a.head));
  say(`${w}: the built tab has its number`, a.tabs[3] === 'built · 3', a.tabs.join(' | '));
  say(`${w}: no sideways overflow`, a.over <= 0, a.over);
  await p.click('.tabs a:nth-child(4)'); await p.waitForSelector('.jobs .job');
  const n = await p.evaluate(() => [...document.querySelectorAll('.section-title')].find((x) => /jobs ordered/.test(x.textContent))?.querySelector('.label')?.textContent);
  say(`${w}: the same number as above "jobs ordered"`, a.sum.includes(` · ${n} · `), n);
  say(`${w}: no page errors (profile)`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
async function collected(w) {
  // the pieces the build stored no picture for are made here too, whatever the last build holds
  const { ctx, p, errs, asked } = await open(w, '');
  await ctx.route(/\/data\/wallet\/b9\.json/, async (r) => {
    const f = JSON.parse(readFileSync(path.join(DIST, 'data/wallet/b9.json'), 'utf8'));
    for (const x of f[PEG].collected) if (x.c === SV && x.id === '115') delete f[PEG].media[`mint:${SV}:115`];
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f) });
  });
  await ctx.route(/\/data\/home\.json/, (r) => r.continue());
  await p.goto(`${BASE}?c#/profile/${PEG}?view=collected`);
  await p.waitForSelector('.col-card .tile');
  const read = () => p.evaluate(() => [...document.querySelectorAll('.col-card')].flatMap((c) => [...c.querySelectorAll('.tile')].map((t) => { const b = t.querySelector('.tile-pic').getBoundingClientRect(); const q = t.getBoundingClientRect(); const s = t.querySelector('.tile-plain-name');
    return { app: c.querySelector('.name').textContent, label: t.querySelector('.tile-name').textContent, text: s?.textContent ?? null, img: Boolean(t.querySelector('img')), box: [b.x, b.y + scrollY, b.width, b.height, q.height].map((v) => Math.round(v * 10) / 10), clip: s ? s.getBoundingClientRect().bottom > b.bottom + 0.5 : false }; })));
  const a = await read();
  const door = (l) => l.find((x) => x.label === 'door 16');
  say(`${w}: door 16 is drawn as a text tile first`, door(a) && !door(a).img, JSON.stringify(door(a)));
  await until(p, () => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'door 16')?.querySelector('img')?.naturalWidth > 0, null, 9000);
  const b = await read();
  say(`${w}: then its token's picture is in place`, door(b)?.img, asked.filter((x) => x.startsWith(SV)).join(','));
  say(`${w}: nothing moved`, JSON.stringify(a.map((x) => x.box)) === JSON.stringify(b.map((x) => x.box)), `${b.length} tiles`);
  const c = b.filter((x) => /changeme/i.test(x.app));
  say(`${w}: a wish tile has its text and "#id"`, c.length === 4 && c.every((x) => /^#\d+$/.test(x.label) && !x.img && x.text && Array.from(x.text).length <= 60 && !x.clip), JSON.stringify(c.map((x) => [x.label, x.text])));
  say(`${w}: labels in the card differ`, new Set(c.map((x) => x.label)).size === c.length);
  say(`${w}: no label is only the app's name`, b.every((x) => x.label.toLowerCase() !== x.app.toLowerCase()));
  // a redraw keeps the picture and the sizes
  await p.evaluate(() => window.appcaster.redraw()); await sleep(300);
  const d = await read();
  say(`${w}: a redraw keeps the picture and every size`, door(d)?.img && JSON.stringify(d.map((x) => x.box)) === JSON.stringify(b.map((x) => x.box)));
  await p.evaluate(() => [...document.querySelectorAll('.col-card')].find((x) => /changeme/i.test(x.textContent)).scrollIntoView({ block: 'center' })); await sleep(300);
  await p.screenshot({ path: `${SHOTS}/fix-collected-${w}.png`, fullPage: true });
  await p.click('.col-card .tile'); await p.waitForSelector('.col-thread .thread-box', { timeout: 5000 }).catch(() => {});
  say(`${w}: a tile still opens its thread`, await p.evaluate(() => Boolean(document.querySelector('.col-thread .thread-box'))));
  say(`${w}: no page errors (collected)`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
async function empty(w) {
  // the app events answer 2.5 s in with a mint of this wallet: the start box is never drawn
  const mine = (b, id) => { const l = taken(b, 17, id); l.topics[2] = `0x${EMPTY.slice(2).padStart(64, '0')}`; return l; };
  const x = await open(w, `#/profile/${EMPTY}`, { logsAfter: 2500, logs: [mine(SNAP + 5, 901)] });
  await x.p.waitForSelector('.col-main .empty[role="status"]', { timeout: 8000 }); await x.p.screenshot({ path: `${SHOTS}/fix-reading-${w}.png` });
  await x.p.waitForSelector('.col-main .item', { timeout: 12000 }).catch(() => {});
  const s = await x.p.evaluate(() => ({ seen: window.__seen, items: document.querySelectorAll('.col-main .item').length }));
  say(`${w}: a newer mint: no start box at any time`, s.items > 0 && !s.seen.some((v) => v.startsWith('START')), s.seen.join(' → '));
  say(`${w}: "reading…" until then`, s.seen.some((v) => v === '-|reading…'));
  await x.ctx.close();
  // both answer with nothing: the start box, once
  const y = await open(w, `#/profile/${EMPTY}`, { logsAfter: 1200, noteAfter: 600 });
  await y.p.waitForSelector('.start-box', { timeout: 15000 }).catch(() => {}); await sleep(500);
  const t = await y.p.evaluate(() => window.__seen);
  say(`${w}: nothing found: "reading…", then the start box`, t.at(-1) === 'START|nothing yet' && t.filter((v) => v.startsWith('START')).length === 1, t.join(' → '));
  await y.p.screenshot({ path: `${SHOTS}/fix-start-${w}.png` });
  await y.ctx.close();
  // each read fails, then answers on "retry"
  for (const which of ['logsFail', 'noteFail']) {
    let down = true; const z = await open(w, `#/profile/${EMPTY}`, { [which]: () => down });
    await z.p.waitForSelector('.col-main .empty[role="status"] button', { timeout: 20000 }).catch(() => {});
    const f = await z.p.evaluate(() => ({ text: document.querySelector('.col-main .empty[role="status"]')?.textContent, start: Boolean(document.querySelector('.start-box')) }));
    say(`${w}: ${which}: says so, offers "retry", no start box`, !f.start && f.text === `${which === 'logsFail' ? 'app events' : 'notes'} could not be read. retry`, f.text);
    if (which === 'logsFail') await z.p.screenshot({ path: `${SHOTS}/fix-failed-${w}.png` });
    down = false; await z.p.click('.col-main .empty[role="status"] button').catch(() => {});
    await z.p.waitForSelector('.start-box', { timeout: 15000 }).catch(() => {});
    say(`${w}: ${which}: "retry" answers: the start box`, await z.p.evaluate(() => Boolean(document.querySelector('.start-box'))));
    await z.ctx.close();
  }
}
async function catchUpRows(w) {
  const logs = [taken(SNAP + 10, 23, 910), taken(SNAP + 20, 24, 920)];
  const want = [logs[1].transactionHash, logs[0].transactionHash];
  const quiet = await open(w, '', { logs, logsAfter: 8000, sites: 3000 });
  await quiet.p.waitForSelector('.feed li.item[data-key]'); const before = await rowsNow(quiet.p);
  await until(quiet.p, (t) => Boolean(document.querySelector(`li[data-tx="${t}"]`) || document.querySelector('.new-btn')), want[0], 13000);
  const at = quiet.since(); await sleep(1200); const a = await rowsNow(quiet.p);
  say(`${w}: home: two rows read at 8 s are in place, newest first, no bar`, at >= 8000 && a.bar === null && JSON.stringify(a.rows.slice(0, 2)) === JSON.stringify(want) && a.rows[2] === before.rows[0], `${at} ms, bar ${a.bar}, first rows ${a.rows.map((x) => x.slice(0, 8))}, before ${before.rows.map((x) => x.slice(0, 8))}`);
  await quiet.p.screenshot({ path: `${SHOTS}/fix-home-${w}.png` });
  await quiet.ctx.close();
}
async function barRows(w, what) {
  const logs = [taken(SNAP + 10, 23, 910), taken(SNAP + 20, 24, 920)];
  const s = await open(w, '', { logs, logsAfter: what === 'late' ? 16500 : 4000 });
  await s.p.waitForSelector('.feed li.item[data-key]');
  if (what === 'scroll') { await s.p.mouse.move(w / 2, 500); await s.p.mouse.wheel(0, 200); }
  if (what === 'type') { await s.p.click('.compose-open, [data-compose] button').catch(() => {}); await s.p.fill('[data-compose] textarea', 'hello').catch(() => {}); }
  await s.p.waitForSelector('.new-btn', { timeout: 24000 }).catch(() => {});
  const r = await rowsNow(s.p);
  say(`${w}: home: after ${what === 'late' ? '15 s without an answer' : what === 'scroll' ? 'a scroll' : 'typing a note'}, rows wait behind the bar`, r.bar === '2 new · show', `${s.since()} ms, ${r.bar}`);
  await s.ctx.close();
}
// the revision's findings: a frame with no stored size keeps its square when the picture arrives; a picture read from a
// later gateway is shown from that gateway again; text read live fills its tile; a Tab that scrolls ends the catch-up
/** Polls fn(arg) in the page until it is true or ms pass (waitForFunction is refused by the page's script-src). */
async function until(p, fn, arg, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await sleep(150); } return false; }
const INHAB = '0x096a35b1137d2e81ae2beaeacfe94fc51951e1f3';
const frames = (p) => p.evaluate(() => [...document.querySelectorAll('.col-card .tile')].map((t) => { const b = t.querySelector('.tile-pic').getBoundingClientRect(); const im = t.querySelector('img');
  return { label: t.querySelector('.tile-name').textContent, text: t.querySelector('.tile-plain-name')?.textContent ?? null, box: [b.x, b.y + scrollY, b.width, b.height].map((v) => Math.round(v * 10) / 10), img: im ? im.naturalWidth : null, ar: getComputedStyle(t.querySelector('.tile-pic')).aspectRatio }; }));
async function unsized(w) {
  const uri = `data:image/png;base64,${PNG.toString('base64')}`;
  const { ctx, p, errs, asked } = await open(w, '', { token: (to, id) => ({ name: `Inhabitant #${id}`, image: uri }), tokenAfter: 3500 });
  await p.goto(`${BASE}?u#/profile/${INHAB}?view=collected`); await p.waitForSelector('.col-card .tile');
  const a = await frames(p);
  await until(p, () => [...document.querySelectorAll('.col-card .tile img')].some((x) => x.naturalWidth > 0), null, 12000);
  await sleep(500); const b = await frames(p);
  say(`${w}: no stored size: the picture arrives in a square frame`, b.some((x) => x.img > 0) && b.every((x) => x.box[3] > 20 && x.ar !== 'auto'), JSON.stringify(b.slice(0, 2)) + asked.join());
  say(`${w}: no stored size: nothing moved`, JSON.stringify(a.map((x) => x.box)) === JSON.stringify(b.map((x) => x.box)), JSON.stringify([a[0]?.box, b[0]?.box, a.at(-1)?.box, b.at(-1)?.box]));
  await p.evaluate(() => window.appcaster.redraw()); await sleep(400); const c = await frames(p);
  say(`${w}: no stored size: a redraw keeps it`, c.some((x) => x.img > 0) && JSON.stringify(c.map((x) => x.box)) === JSON.stringify(b.map((x) => x.box)));
  say(`${w}: no page errors (unsized)`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
async function gateway(w) {
  const { ctx, p, errs } = await open(w, '');
  await ctx.route(/\/data\/wallet\/b9\.json/, async (r) => {
    const f = JSON.parse(readFileSync(path.join(DIST, 'data/wallet/b9.json'), 'utf8'));
    delete f[PEG].media[`mint:${SV}:115`];
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f) });
  });
  await ctx.route(/imd-ipfs\.xyz\/ipfs\//, (r) => r.abort());
  await p.goto(`${BASE}?g#/profile/${PEG}?view=collected`); await p.waitForSelector('.col-card .tile');
  await p.evaluate(() => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'door 16')?.scrollIntoView({ block: 'center' }));
  const door = () => p.evaluate(() => { const im = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'door 16')?.querySelector('img'); return im ? { w: im.naturalWidth, src: im.currentSrc.slice(0, 40), h: im.parentElement.getBoundingClientRect().height } : null; });
  await until(p, () => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'door 16')?.querySelector('img')?.naturalWidth > 0, null, 20000);
  const a = await door();
  say(`${w}: door 16 is read from a later gateway`, a?.w > 0 && !a.src.includes('imd-ipfs'), JSON.stringify(a));
  await p.click('.tabs a:nth-child(1)'); await p.waitForSelector('.col-main .item'); await p.click('.tabs a:nth-child(2)'); await p.waitForSelector('.col-card .tile');
  await sleep(1500); const b = await door();
  say(`${w}: back on the tab it shows from that gateway`, b?.w > 0 && b.src === a?.src && b.h > 20, JSON.stringify(b));
  await p.evaluate(() => window.appcaster.redraw()); await sleep(1500); const c = await door();
  say(`${w}: a redraw keeps it`, c?.w > 0, JSON.stringify(c));
  say(`${w}: no page errors (gateway)`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
async function liveWords(w) {
  const desc = 'start fresh: a 3d island drawn in ascii characters, drag to orbit. the smiley is the sun, no box around it. no headline.';
  const { ctx, p, errs } = await open(w, '', { token: (to) => (to === CHANGEME ? { name: 'changeme', description: desc } : null), tokenAfter: 3500 });
  await ctx.route(/\/data\/wallet\/b9\.json/, async (r) => {
    const f = JSON.parse(readFileSync(path.join(DIST, 'data/wallet/b9.json'), 'utf8'));
    for (const x of f[PEG].collected) if (x.c === CHANGEME) { delete x.txt; delete f[PEG].media[`mint:${CHANGEME}:${x.id}`]; }
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f) });
  });
  await p.goto(`${BASE}?w#/profile/${PEG}?view=collected`); await p.waitForSelector('.col-card .tile');
  await p.evaluate(() => [...document.querySelectorAll('.col-card')].find((x) => /changeme/i.test(x.querySelector('.name').textContent)).scrollIntoView({ block: 'center' }));
  const card = () => p.evaluate(() => [...[...document.querySelectorAll('.col-card')].find((x) => /changeme/i.test(x.querySelector('.name').textContent)).querySelectorAll('.tile')].map((t) => ({ label: t.querySelector('.tile-name').textContent, text: t.querySelector('.tile-plain-name')?.textContent, h: Math.round(t.querySelector('.tile-pic').getBoundingClientRect().height * 10) / 10, aria: t.getAttribute('aria-label') })));
  const a = await card();
  // every changeme piece's tokenURI answered (each tile asks its own when it comes near the screen)
  const ids = JSON.parse(readFileSync(path.join(DIST, 'data/wallet/b9.json'), 'utf8'))[PEG].collected.filter((x) => x.c === CHANGEME).map((x) => `mint:${CHANGEME}:${x.id}`);
  await until(p, (ks) => ks.every((k) => window.appcaster.state.media?.[k]?.resolved), ids, 15000);
  await sleep(300); const b = await card();
  const want = Array.from(desc).slice(0, 60).join('');
  say(`${w}: text read live fills its tile at once`, b.length > 0 && b.every((x) => /^#\d+$/.test(x.label) && x.text === want && x.aria.includes(want)), JSON.stringify(b.map((x) => [x.label, x.text])));
  say(`${w}: and keeps the tile's size`, JSON.stringify(a.map((x) => x.h)) === JSON.stringify(b.map((x) => x.h)), JSON.stringify([a.map((x) => x.h), b.map((x) => x.h)]));
  say(`${w}: no page errors (live words)`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}
async function tabRows(w) {
  const logs = [taken(SNAP + 10, 23, 910), taken(SNAP + 20, 24, 920)];
  const s = await open(w, '', { logs, logsAfter: 9500 });
  await s.p.waitForSelector('.feed li.item[data-key]'); await sleep(500);
  let n = 0; while (n < 80 && await s.p.evaluate(() => scrollY) <= 0) { await s.p.keyboard.press('Tab'); n++; }
  const y = await s.p.evaluate(() => scrollY);
  await s.p.waitForSelector('.new-btn', { timeout: 16000 }).catch(() => {});
  const r = await rowsNow(s.p);
  say(`${w}: home: after Tab scrolled the page (${n} presses, y ${y}), rows wait behind the bar`, y > 0 && r.bar === '2 new · show', `${s.since()} ms, ${r.bar}`);
  // Tab that only moves focus on screen keeps the catch-up open
  const q = await open(w, '', { logs, logsAfter: 6000 });
  await q.p.waitForSelector('.feed li.item[data-key]'); await sleep(300);
  await q.p.keyboard.press('Tab'); await q.p.keyboard.press('Tab');
  const y2 = await q.p.evaluate(() => scrollY);
  await until(q.p, (t) => Boolean(document.querySelector(`li[data-tx="${t}"]`) || document.querySelector('.new-btn')), logs[1].transactionHash, 12000);
  await sleep(800); const r2 = await rowsNow(q.p);
  say(`${w}: home: two Tabs on screen (y ${y2}) keep rows going in place`, y2 === 0 && r2.bar === null && r2.rows[0] === logs[1].transactionHash, `${r2.bar} ${r2.rows[0]?.slice(0, 10)}`);
  await s.ctx.close(); await q.ctx.close();
}
// each part opens its own pages; three run at a time
const jobs = [1280, 390].flatMap((w) => [() => profile(w), () => collected(w), () => empty(w), () => catchUpRows(w), () => barRows(w, 'scroll'), () => barRows(w, 'late'), () => unsized(w), () => gateway(w), () => liveWords(w), () => tabRows(w)]).concat(() => barRows(390, 'type'));
const only = process.argv[2]; const list = only ? jobs.filter((j) => String(j).includes(only)) : jobs; let at = 0;
await Promise.all([0, 1, 2].map(async () => { while (at < list.length) { const j = list[at++]; try { await j(); } catch (e) { say(String(j), false, String(e).slice(0, 300)); } } }));
await browser.close(); srv.close();
console.log(out.join('\n')); console.log(failed ? `${failed} FAILED of ${out.length}` : `all ${out.length} passed`);
process.exit(failed ? 1 : 0);
