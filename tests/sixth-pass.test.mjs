// Revision findings after the UX pass: sentence forms, empty screenshot slots, app page width,
// name baseline, quiet links. Offline. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten } from '../site/home.mjs';
import { formText, sentenceForms, appRow } from '../site/views.mjs';

const R = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(R('apps.json'), R('written.json'));
const CHANGEME = '0x23356e4960e00314949049ecf4651bd284294639';
const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');

test('a sentence form names no actor and no app and prints no placeholder stub', () => {
  assert.equal(formText('{contributor} made a wish: {wish}'), 'made a wish');
  assert.equal(formText('{app} sent round {round} of wishes to the swarm to rebuild the site'), 'sent a round of wishes to the swarm to rebuild the site');
  assert.equal(formText('version {version} of {app} was proven built'), 'a version was proven built');
  assert.equal(formText('the swarm rebuilt {app}: round {round} is version {version}'), 'the swarm rebuilt');
  assert.equal(formText('{subscriber} subscribed to {app}'), 'subscribed');
  assert.equal(formText('a swap went through the {app} pool'), 'a swap went through the pool');
  assert.equal(formText('{to} minted Keel Note #{noteId}'), 'minted a Keel Note');
  assert.equal(formText('{app} paid out day {day}'), 'paid out a day');
  for (const a of Object.values(apps)) for (const t of Object.values(a?.templates || {})) {
    const f = formText(t);
    assert.ok(f.length > 0, t);
    assert.doesNotMatch(f, /[{}…]|\.\.\.|:/, `${t} -> ${f}`);
  }
});

test('two events with the same form are one row, their counts summed', () => {
  const now = 1_800_000_000;
  const ev = (event, i) => ({ kind: 'event', event, time: now - 60 * i, app: CHANGEME });
  const feed = [ev('Contributed', 1), ev('Contributed', 2), ev('ReceiptMinted', 3), ev('RoundSent', 4)];
  const forms = sentenceForms({ apps, now }, CHANGEME, feed);
  assert.deepEqual(forms.map((f) => [f.text, f.n]), [['made a wish', 3], ['sent a round of wishes to the swarm to rebuild the site', 1]]);
});

function fakeDoc() {
  const doc = {
    createElement: (tag) => ({ tagName: tag, attrs: {}, kids: [], className: '',
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener() {}, appendChild(k) { this.kids.push(k); return k; } }),
    createTextNode: (t) => ({ data: t }),
  };
  return doc;
}

test('an app row without a site picture has no empty screenshot slot', () => {
  const doc = fakeDoc();
  const row = appRow(doc, { apps, media: {} }, { addr: '0x9999999999999999999999999999999999999999', name: 'No Site', app: {}, site: false, sentences: false, recent: 0 });
  // today: the picture slot carries the app's own icon (or its letter tile), never an empty box
  const slot = row.kids.find((k) => /shot-sm/.test(k.className || ''));
  assert.match(slot.className, /shot-icon/);
  assert.ok(slot.kids.length > 0, 'the slot is filled with the icon');
  assert.ok(!row.kids.some((k) => k.tagName === 'img' && !k.attrs.src), 'no empty screenshot image');
  assert.ok(row.kids.some((k) => /app-row-body/.test(k.className || '')));
});

test('css: the app page is wide enough for both columns; names keep the baseline; quiet links are not underlined', () => {
  assert.match(css, /\.home > \.view \{ grid-column: 1 \/ -1;/);
  assert.match(css, /\.home > \.view\.app-view(?:, \.home > \.view\.people-view)? \{ max-width: calc\(var\(--feed\) \+ var\(--side\) \+ 24px\); \}/);
  assert.match(css, /\.nm \{[^}]*align-items: baseline;[^}]*vertical-align: baseline;/);
  assert.match(css, /\.nm > \.mark \{ align-self: center; \}/);
  assert.doesNotMatch(css, /\.q \{[^}]*border-bottom: 1px/);
  assert.doesNotMatch(css, /shot-sm\.none/);
});
