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

test('a press or a click on nothing keeps the window open; scrolling and opening a thread end it', () => {
  const src = read('home.mjs');
  // no wheel, touch, key or any-button rule any more: only scrollY, a thread opening and typing (16 dec pass)
  assert.doesNotMatch(src, /const OPENS = /);
  assert.match(src, /win\.addEventListener\?\.\('click', \(e\) => \{ if \(opensThread\(e\?\.target\)\) endSettle\(\); \}, settleOpts\);/);
  assert.match(src, /win\.addEventListener\?\.\('input', endSettle, settleOpts\);/);
});

test('an About press is followed on the whole page and ends when the list closes', () => {
  const src = read('notes.mjs');
  assert.match(src, /doc\.addEventListener\('pointerup', onUp, true\); doc\.addEventListener\('pointercancel', onUp, true\);/);
  assert.doesNotMatch(src, /list\.addEventListener\('pointerup', later\)/);
  assert.match(src, /unwatch\(\); pressed = null; pending = false;/);
  // a completed pick still refills first (release), then closes
  assert.match(src, /pending = false; release\(\);\n\s+close\(false\); onPick/);
});
