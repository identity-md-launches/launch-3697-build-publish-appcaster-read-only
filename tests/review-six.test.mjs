// The sixth review's findings: the sent row names the wallet that sent it, a chosen name keeps its " · ", and the
// chooser keeps keyboard focus when the sites list arrives (that last one is checked in tests/browser/review-six.check.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayWritten } from '../site/home.mjs';
import { aboutSearch, sendPost } from '../site/notes.mjs';
import { loadSites } from '../site/sites-store.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../site/${f}`, import.meta.url)));
const apps = overlayWritten(read('apps.json'), read('written.json'));
globalThis.appcaster = { state: { apps, media: {}, names: {}, swarmRows: [], events: [] } };
const ME = `0x${'4'.repeat(40)}`; const FIVE = `0x${'5'.repeat(40)}`;

test('onSent gets the sender and target the wallet was asked with, even if the account changes before the hash', async () => {
  let onAcc = null; let got = null;
  const eth = {
    on: (ev, f) => { if (ev === 'accountsChanged') onAcc = f; },
    request: async ({ method }) => {
      if (method === 'eth_requestAccounts') return [ME];
      if (method === 'eth_chainId') return '0x1';
      if (method === 'eth_sendTransaction') { onAcc?.([FIVE]); return `0x${'e'.repeat(64)}`; }
      throw new Error(method);
    },
  };
  const stop = new Error('stop');
  await assert.rejects(sendPost({ ethereum: eth }, { text: 'hi', self: true, onSent: (hash, asked) => { got = { hash, ...asked }; throw stop; } }, () => {}), stop);
  assert.deepEqual(got, { hash: `0x${'e'.repeat(64)}`, from: ME, target: `eip155:1:${ME}` });
});

test('a site whose name holds " · " is offered with its whole name, apart from the words in the list', async () => {
  await loadSites(async () => ({ ok: true, json: async () => ({ sites: [{ host: 'og-swarm-map.sites.imd.fun', name: 'OG · Swarm map' }] }) }));
  const hit = aboutSearch('swarm map').find((x) => x[0] === 'https://og-swarm-map.sites.imd.fun');
  assert.ok(hit);
  assert.equal(hit[1], 'OG · Swarm map · og-swarm-map.sites.imd.fun');
  assert.equal(hit[2], 'OG · Swarm map');
  for (const r of aboutSearch('forecast')) assert.equal(r.length, 3);
});
