// node --test tests/catalogue-overlay.test.mjs
// Offline: checks the committed site/apps.json, site/written.json, site/events.json, site/abis.json
// and the overlay step of scripts/catalogue.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyWritten, applyReviewed, PLAYABLE_LINES, MAKERS } from '../scripts/catalogue.mjs';

const load = (f) => JSON.parse(fs.readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8'));
const apps = load('apps.json');
const written = load('written.json');
const abis = load('abis.json');
const events = load('events.json');
const MAKER = '0xb9aae5df8205c0393e58782cd437bdeb94f1421d';
const ZERO = /^0x0{40}$/i;

function visibleCounts() {
  const c = {};
  for (const e of events.events || []) {
    if (e.event === 'Approval' || e.event === 'ApprovalForAll') continue;
    if (e.event === 'Transfer' && !ZERO.test(String(e.args?.from ?? Object.values(e.args || {})[0] ?? ''))) continue;
    c[e.app] = (c[e.app] || 0) + 1;
  }
  return c;
}

test('written.json keys are the top 8 apps by visible events in events.json', () => {
  const c = visibleCounts();
  const top = Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 8);
  assert.deepEqual(Object.keys(written).sort(), top.sort());
});

test('templates only name ABI arguments, plus renderer fields {app} {id} {tokenId} {person}', () => {
  for (const [addr, w] of Object.entries({ ...written, ...Object.fromEntries(Object.entries(apps).map(([k, a]) => [k, a])) })) {
    for (const [ev, t] of Object.entries(w.templates || {})) {
      const def = (abis[addr] || []).find((x) => x.type === 'event' && x.name === ev);
      assert.ok(def, `${addr} ${ev} in ABI`);
      const names = new Set(def.inputs.map((i) => i.name));
      for (const [, arg] of t.matchAll(/\{(\w+)\}/g)) assert.ok(['app', 'id', 'tokenId', 'person'].includes(arg) || names.has(arg), `${addr} ${ev} {${arg}}`);
      assert.doesNotMatch(t, /<|>/);
    }
  }
});

test('apps.json carries the written overlay', () => {
  for (const [addr, w] of Object.entries(written)) {
    const a = apps[addr];
    assert.ok(a, addr);
    if (w.description) assert.equal(a.description, w.description);
    if (w.siteUrl) assert.equal(a.siteUrl, w.siteUrl);
    for (const [ev, t] of Object.entries(w.templates || {})) assert.equal(a.templates[ev], t);
  }
});

test('every playable app (with a site) has a one-line description', () => {
  const playable = Object.entries(apps).filter(([, a]) => a.siteUrl);
  assert.ok(playable.length >= 5);
  for (const [addr, a] of playable) {
    assert.equal(typeof a.description, 'string', addr);
    assert.ok(a.description.length > 10 && !a.description.includes('\n'), addr);
  }
  const names = playable.map(([, a]) => a.name.toLowerCase());
  assert.ok(names.includes('changeme') && names.includes('fivewords'));
  for (const k of Object.keys(PLAYABLE_LINES)) assert.ok(apps[k], k);
});

test('changeme wish template', () => {
  const [, a] = Object.entries(apps).find(([, x]) => x.name === 'Changeme');
  assert.equal(a.templates.Contributed, '{contributor} made a wish: {wish}');
});

test('maker only for changeme and fivewords', () => {
  assert.deepEqual(Object.values(MAKERS), [MAKER, MAKER]);
  for (const a of Object.values(apps)) {
    if (['changeme', 'fivewords'].includes(a.name.toLowerCase())) assert.equal(a.maker, MAKER, a.name);
    else assert.equal(a.maker, null, a.name);
  }
  // A different app sharing changeme's repo slug gets no maker.
  const t = { x: { name: 'Ponziramid', launchSlug: 'workflow-contract-stage-context', templates: {}, maker: null } };
  applyReviewed(t, {});
  assert.equal(t.x.maker, null);
});

test('null overlay fields keep previews, templates and site; unknown sites stay null', () => {
  const A = '0x' + 'a'.repeat(40), B = '0x' + 'b'.repeat(40);
  const t = {
    [A]: { siteUrl: 'https://x.imd.site', previewUrl: 'https://api.imd.fun/artifacts/ab', description: 'old', templates: { E: 'kept {app}' } },
    [B]: { siteUrl: null, description: null, templates: {} },
  };
  applyWritten(t, { [A]: { description: null, siteUrl: null, templates: { F: 'new {app}' } }, [B]: { siteUrl: null, siteUrl2: 'javascript:x' }, ['0x' + 'c'.repeat(40)]: { description: 'ghost' } }, {});
  assert.equal(t[A].siteUrl, 'https://x.imd.site');
  assert.equal(t[A].previewUrl, 'https://api.imd.fun/artifacts/ab');
  assert.equal(t[A].description, 'old');
  assert.deepEqual(t[A].templates, { E: 'kept {app}', F: 'new {app}' });
  assert.equal(t[B].siteUrl, null);
  applyWritten(t, { [B]: { siteUrl: 'javascript:alert(1)' } }, {});
  assert.equal(t[B].siteUrl, null);
  assert.equal(Object.keys(t).length, 2);
});
