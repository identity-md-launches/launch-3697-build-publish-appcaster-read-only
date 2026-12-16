// Interaction check of the top note box and a row's "about" chooser in a DOM (jsdom), with the real modules.
// jsdom is not a dependency of this site: JSDOM=/path/to/node_modules/jsdom node tests/browser/note-box.dom.mjs
// No layout here: pixel positions are checked by note-box.check.mjs in a real browser. Nothing reaches a node.
import { readFileSync } from 'node:fs';
const { JSDOM } = await import(`${process.env.JSDOM || 'jsdom'}/lib/api.js`);
const dom = new JSDOM('<!doctype html><html><head></head><body><section class="feed"><h1>feed</h1><div class="chips"></div><ol class="items"><li data-key="a">a</li><li data-key="b">b</li></ol></section></body></html>', { pretendToBeVisual: true, url: 'http://127.0.0.1/' });
const win = dom.window; const doc = win.document;
const ME = `0x${'4'.repeat(40)}`;
const SV = '0xa6c835f3791bea91820267155e1291b752128376';
const JOB = '0d0b2b6f-1111-4222-8333-944455566677';
const DELIVERY = `0x${'b2'.repeat(32)}`;
const sent = []; const asked = [];
win.ethereum = { on() {}, request: async ({ method, params }) => {
  asked.push(method);
  if (method === 'eth_accounts') return [];
  if (method === 'eth_requestAccounts') return [ME];
  if (method === 'eth_chainId') return '0x1';
  if (method === 'eth_sendTransaction') { sent.push(params[0]); const e = new Error('rejected'); e.code = 4001; throw e; }
  throw new Error(method);
} };
// no node, no data files: every request fails at once (the notes read says so; nothing here needs it)
globalThis.fetch = win.fetch = async () => { throw new Error('offline in this check'); };
for (const k of ['HTMLElement', 'Node', 'Event', 'KeyboardEvent']) globalThis[k] = win[k];
const read = (f) => JSON.parse(readFileSync(new URL(`../../site/${f}`, import.meta.url)));
const { overlayWritten } = await import('../../site/home.mjs');
const apps = overlayWritten(read('apps.json'), read('written.json'));
const events = [
  { app: SV, block: 26639111, logIndex: 501, tx: `0x${'b1'.repeat(32)}`, time: 1797378707, event: 'Taken', args: { day: '15', wallet: ME, tokenId: '109' }, person: ME, tokenId: '109' },
  { app: SV, block: 26639044, logIndex: 752, tx: DELIVERY, time: 1797377903, event: 'DoorDelivered', args: { day: '15', requestId: `0x${'3'.repeat(64)}`, uri: 'ipfs://x/result.json' }, person: SV, tokenId: null },
];
globalThis.appcaster = win.appcaster = { state: { apps, media: {}, names: {}, swarmRows: [], events } };
const notes = await import('../../site/notes.mjs');
const { NOTES, rowBarOf } = await import('../../site/feed.mjs');
notes.install(win, { built: 'none' });
notes.setOwners({ sites: {}, jobs: { [JOB]: [SV, 'Swarmvent Calendar, door 15 of 24'] }, tx: { [DELIVERY]: JOB } });

let failed = 0; const out = [];
const check = (name, ok, info = '') => { out.push(`${ok ? 'pass' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); if (!ok) failed++; };
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const targetOf = (data) => { const d = data.slice(10); const off = parseInt(d.slice(64, 128), 16) * 2; const len = parseInt(d.slice(off, off + 64), 16); return Buffer.from(d.slice(off + 64, off + 64 + len * 2), 'hex').toString('utf8'); };
const key = (el, k) => el.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const type = (el, v) => { el.value = v; el.dispatchEvent(new win.Event('input', { bubbles: true })); };
const submit = (form) => form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));

// ---- the top box, placed as home.mjs places it: above the chips ----
const sec = doc.querySelector('.feed'); const rows = [...sec.querySelectorAll('li')];
const box = NOTES.compose(doc); sec.insertBefore(box, sec.querySelector('.chips'));
check('closed: one control "write a note", above the chips', box.textContent === 'write a note' && box.nextElementSibling.classList.contains('chips'));
check('the wallet is not asked before "post"', asked.filter((m) => m !== 'eth_accounts').length === 0);
box.querySelector('.compose-open').click();
const ta = box.querySelector('textarea');
check('open: text area focused; about… ▾, "posting to your profile", "0 / 4,000 bytes", "post", cost line', doc.activeElement === ta
  && box.querySelector('.about-btn').textContent === 'about… ▾' && box.querySelector('.compose-where').textContent === 'posting to your profile'
  && box.querySelector('.note-count').textContent === '0 / 4,000 bytes' && box.querySelector('.note-post').textContent === 'post' && /public forever$/.test(box.querySelector('.note-cost').textContent));
check('opening changed only the box: the rows are the same elements, in place', [...sec.querySelectorAll('li')].every((li, i) => li === rows[i]) && box.parentNode === sec && box.nextElementSibling.classList.contains('chips'));
type(ta, 'my first post');
check('the counter counts bytes', box.querySelector('.note-count').textContent === '13 / 4,000 bytes');
submit(box.querySelector('form'));
check('while the wallet is asked, the button reads "waiting for wallet"', box.querySelector('.note-post').textContent === 'waiting for wallet');
await tick();
check('nothing picked: the target is the poster\'s own address (read from the wallet\'s answer)', sent.length === 1 && targetOf(sent[0].data) === `eip155:1:${ME}` && sent[0].to === notes.SIDENOTES && sent[0].value === '0x0', sent[0] && targetOf(sent[0].data));
check('a refusal says "not posted" and keeps the text', box.querySelector('.compose-status').textContent === 'not posted' && box.querySelector('textarea').value === 'my first post');
// the chooser: apps (and sites) by name
box.querySelector('.about-btn').click();
const q = box.querySelector('.about-q');
check('the chooser opens with its search field focused', doc.activeElement === q && box.querySelector('.about-btn').getAttribute('aria-expanded') === 'true');
type(q, 'swarmvent');
const opt = [...box.querySelectorAll('.about-opt')].find((b) => b.getAttribute('data-target') === `eip155:1:${SV}`);
check('typing a name lists the app', Boolean(opt), [...box.querySelectorAll('.about-opt')].map((b) => b.textContent).join(', '));
opt.click();
check('a pick reads "posting on {name}" with a ×', box.querySelector('.compose-where-t').textContent === `posting on ${opt.textContent}` && Boolean(box.querySelector('.about-clear')));
submit(box.querySelector('form')); await tick();
check('a pick writes that app', targetOf(sent[1].data) === `eip155:1:${SV}`);
box.querySelector('.about-clear').click();
check('× clears the pick', box.querySelector('.compose-where-t').textContent === 'posting to your profile');
// Escape: kept with text, closes when empty
key(box.querySelector('textarea'), 'Escape');
check('Escape keeps a box with text open', Boolean(box.querySelector('textarea')));
type(box.querySelector('textarea'), ''); key(box.querySelector('textarea'), 'Escape');
check('Escape closes the empty box; focus returns to "write a note"; the rows were never touched', !box.querySelector('textarea') && doc.activeElement === box.querySelector('.compose-open') && [...sec.querySelectorAll('li')].every((li, i) => li === rows[i]));

// ---- a row about a painted door, with the job that painted it ----
const it = { kind: 'tx', who: 'swarm', tx: DELIVERY, app: SV, events: [events[1]], mints: [], key: 'row-door' };
const li = doc.createElement('li'); li.setAttribute('data-key', 'door15'); li.rowSig = '';
li.appendChild(rowBarOf(doc, { tx: DELIVERY })); doc.querySelector('.items').appendChild(li);
NOTES.bar(doc, li, it, apps);
const talk = () => li.querySelector('.bar [data-slot="talk"]');
check('the bubble belongs to the door', /door 15 of Swarmvent Calendar$/.test(talk().getAttribute('aria-label')), talk().getAttribute('aria-label'));
talk().click(); await tick();
const label = () => li.querySelector('.thread-box .note-label')?.textContent;
check('by default the note goes to the door', label() === 'add a note on door 15 of Swarmvent Calendar', label());
check('above the box, "about: door 15 ▾"', li.querySelector('.thread-box > .about-row .about-btn')?.textContent === 'about: door 15 ▾');
type(li.querySelector('.thread-box textarea'), 'door note'); submit(li.querySelector('.thread-box form')); await tick();
check('the door row writes to the door\'s token', targetOf(sent.at(-1).data) === `eip155:1:${SV}/109`, targetOf(sent.at(-1).data));
li.querySelector('.about-row .about-btn').click();
const two = [...li.querySelectorAll('.about-row .about-opt')];
check('exactly two options: the thing and "the swarm job that made it"', two.length === 2 && two[0].textContent === 'door 15' && two[1].textContent === 'the swarm job that made it', two.map((b) => b.textContent).join(' | '));
two[1].click(); await tick();
check('choosing the job switches the label', label() === 'add a note on this swarm job: Swarmvent Calendar, door 15 of 24', label());
type(li.querySelector('.thread-box textarea'), 'job note'); submit(li.querySelector('.thread-box form')); await tick();
check('after the chooser changed, the note goes to the job', targetOf(sent.at(-1).data) === `imd:job:${JOB}`, targetOf(sent.at(-1).data));
check('the bubble still belongs to the door', /door 15/.test(talk().getAttribute('aria-label')));
// a row with only the job: no chooser, the label names the job
const onlyJob = { kind: 'swarmrow', job: JOB, key: 'job-only' };
const li2 = doc.createElement('li'); li2.setAttribute('data-key', 'jobonly'); li2.rowSig = '';
li2.appendChild(rowBarOf(doc, {})); doc.querySelector('.items').appendChild(li2);
NOTES.bar(doc, li2, onlyJob, {}); li2.querySelector('.bar [data-slot="talk"]').click(); await tick();
check('a row whose only target is a job has no chooser and names the job', !li2.querySelector('.about-row') && li2.querySelector('.thread-box .note-label')?.textContent === 'add a note on this swarm job: Swarmvent Calendar, door 15 of 24');
check('the wallet was asked only to send notes (no signing, no approvals)', asked.every((m) => ['eth_accounts', 'eth_requestAccounts', 'eth_chainId', 'eth_sendTransaction'].includes(m)), [...new Set(asked)].join(','));

console.log(out.join('\n'));
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
