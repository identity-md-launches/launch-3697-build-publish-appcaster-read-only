// polish pass (15 dec): "N new · show" accepts by id; update and upkeep rows share the row skeleton; icons are read as served
import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, feedId } from '../site/home.mjs';
import { iconKind } from '../scripts/favicons.mjs';

test('after "show", a batch read later from a lower block still waits', () => {
  const cut0 = { block: 100, time: 1000, swarmTime: 1000 };
  const a = { kind: 'tx', tx: '0xAA', block: 150 };
  assert.equal(isNewer(a, cut0), true);
  // the press accepts exactly what was read: a's id, not a block
  const cut1 = { ...cut0, ids: new Set([feedId(a)]) };
  assert.equal(isNewer(a, cut1), false);
  const late = { kind: 'tx', tx: '0xbb', block: 120 }; // the gap back to the snapshot, read after the press
  assert.equal(isNewer(late, cut1), true);
  assert.equal(isNewer({ kind: 'tx', tx: '0xcc', block: 90 }, cut1), false); // the build's own rows never wait
  // site and swarm rows by id and time
  assert.equal(isNewer({ t: 2000, id: 'swarm:7' }, { ...cut1, ids: new Set(['swarm:7']) }), false);
  assert.equal(isNewer({ t: 2000, id: 'swarm:8' }, { ...cut1, ids: new Set(['swarm:7']) }), true);
  assert.equal(feedId({ kind: 'launch', app: '0xAB' }), 'launch:0xab');
});

test('an icon is svg, png or ico by its bytes; an html page is not an icon', () => {
  assert.equal(iconKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml', '/favicon.svg'), 'svg');
  assert.equal(iconKind(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]), '', '/x'), 'png');
  assert.equal(iconKind(Buffer.from([0, 0, 1, 0, 1, 0]), 'image/x-icon', '/favicon.ico'), 'ico');
  assert.equal(iconKind(Buffer.from('<!doctype html><html><body>not found</body></html>'), 'text/html', '/favicon.ico'), null);
  assert.equal(iconKind(Buffer.from('<svg><script>x</script></svg>'), 'image/svg+xml', '/a.svg'), null);
});
