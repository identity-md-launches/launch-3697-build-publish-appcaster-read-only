// Review of 17 dec: the first seconds of a load stay open for inert clicks, and an About option released outside
// its list does not freeze the search. Behaviour is checked in a browser by tests/browser/review-eight.check.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catchUp } from '../site/home.mjs';

const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');

test('the first feed draw takes every known row whatever happened before it', () => {
  let t = 0; const c = catchUp({ clock: () => t });
  c.end(); t = 60000; // a click on the skeleton, and a minute away from the feed
  assert.equal(c.open(), true);
  assert.equal(c.open(), false);
});

test('a press or a click on nothing keeps the window open; scrolling and opening a control end it', () => {
  const src = read('home.mjs');
  assert.match(src, /for \(const ev of \['wheel', 'touchmove', 'hashchange'\]\) win\.addEventListener\?\.\(ev, endSettle, settleOpts\);/);
  assert.doesNotMatch(src, /\['wheel', 'touchmove', 'pointerdown', 'click', 'hashchange'\]/);
  assert.match(src, /win\.addEventListener\?\.\('click', \(e\) => \{ if \(e\?\.target\?\.closest\?\.\(OPENS\)\) endSettle\(\); \}, settleOpts\);/);
  assert.match(src, /const OPENS = 'a\[href\], button, summary, \[role="button"\], \[data-full\]';/);
  // Enter no longer ends it by itself: on a link or button it arrives as the click
  const at = src.indexOf("win.addEventListener?.('keydown', (e) => {\n    const t = e?.target;");
  const rule = src.slice(at, src.indexOf('}, { capture: true });', at));
  assert.doesNotMatch(rule, /Enter/);
  assert.match(rule, /input, textarea, select/);
});

test('an About press is followed on the whole page and ends when the list closes', () => {
  const src = read('notes.mjs');
  assert.match(src, /doc\.addEventListener\('pointerup', onUp, true\); doc\.addEventListener\('pointercancel', onUp, true\);/);
  assert.doesNotMatch(src, /list\.addEventListener\('pointerup', later\)/);
  assert.match(src, /unwatch\(\); pressed = null; pending = false;/);
  // a completed pick still refills first (release), then closes
  assert.match(src, /pending = false; release\(\);\n\s+close\(false\); onPick/);
});
