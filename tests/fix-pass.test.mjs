// The fix pass of 15 December: newer rows wait behind "N new · show"; one bar; site notes open their site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isNewer } from '../site/home.mjs';

const read = (p) => readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8');

test('isNewer: by block when both have one, else by time against the cut', () => {
  const cut = { block: 100, time: 1000, swarmTime: 1200 };
  assert.equal(isNewer({ block: 101 }, cut), true);
  assert.equal(isNewer({ block: 100 }, cut), false);
  assert.equal(isNewer({ t: 1100 }, cut), false, 'a site row up to the build\'s newest is not new');
  assert.equal(isNewer({ t: 1300 }, cut), true);
  assert.equal(isNewer({ block: 500 }, null), false);
});

test('a thread toggle repaints only its row (local), never the page', () => {
  const src = read('notes.mjs');
  assert.match(src, /function local\(el\)/);
  assert.doesNotMatch(src, /OPEN\.set\(key, subject\); changed\(\)/);
  assert.match(src, /li\.notesRepaint = \(\) => \{ rowBar\(doc, li, it, apps\); return li; \}/);
});

test('the bar icons are the two given paths, 18 px, stroke 1.8, square caps, mitred joins', () => {
  const src = read('feed.mjs');
  assert.match(src, /talk: 'M4 5h16v11H11l-4 4v-4H4z'/);
  assert.match(src, /like: 'M12 20l-7\.5-7\.3a4\.6 4\.6 0 0 1 6\.5-6\.5l1 1 1-1a4\.6 4\.6 0 0 1 6\.5 6\.5z'/);
  assert.match(src, /width: '18', height: '18', fill: 'none', stroke: 'currentColor', 'stroke-width': '1\.8', 'stroke-linecap': 'square', 'stroke-linejoin': 'miter'/);
});

test('a note about a site gets "site ↗" to that site; launch opens explorer.imd.fun/launch', () => {
  assert.match(read('notes.mjs'), /if \(RE_SITE\.test\(target\)\) return \{ site: safeUrl\(target\), siteWord: 'site' \}/);
  assert.match(read('index.html'), /href="https:\/\/explorer\.imd\.fun\/launch" class="launch" target="_blank"/);
});

test('a panel drops every message it owns when it closes', () => {
  assert.match(read('notes.mjs'), /f\.owner === key \|\| f\.owner\.startsWith\(`\$\{key\}\|`\)/);
});
