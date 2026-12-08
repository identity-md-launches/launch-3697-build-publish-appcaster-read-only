import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (p) => JSON.parse(readFileSync(new URL(`../site/${p}`, import.meta.url), 'utf8'));
const written = load('written.json');
const abis = load('abis.json');
const apps = load('apps.json');
const GENERIC = new Set(['person', 'app', 'id']);
const MONEY = /\b(price|balance|eth|usd|\$|cost|paid|amount|worth)\b/i;

test('written.json covers 8 apps', () => {
  assert.equal(Object.keys(written).length, 8);
});

for (const [contract, w] of Object.entries(written)) {
  test(`${apps[contract]?.name ?? contract} (${contract})`, () => {
    assert.match(contract, /^0x[0-9a-f]{40}$/);
    assert.ok(apps[contract], 'in apps.json');
    assert.ok(Array.isArray(abis[contract]), 'has ABI');
    assert.equal(typeof w.description, 'string');
    assert.ok(w.description.length > 10 && !/[<>]/.test(w.description));
    assert.ok(w.siteUrl === null || /^https:\/\/[^\s<>]+$/.test(w.siteUrl));
    assert.ok(!/maker|made by|creator of/i.test(w.description));
    const events = new Map(abis[contract].filter((e) => e.type === 'event').map((e) => [e.name, e]));
    assert.ok(Object.keys(w.templates).length > 0);
    for (const [name, tpl] of Object.entries(w.templates)) {
      const ev = events.get(name);
      assert.ok(ev, `${name} is an ABI event`);
      assert.ok(!['Approval', 'ApprovalForAll'].includes(name));
      const args = new Set(ev.inputs.map((i) => i.name));
      const holes = [...tpl.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]);
      assert.ok(holes.length > 0);
      for (const h of holes) assert.ok(args.has(h) || GENERIC.has(h), `${name}: {${h}} not in (${[...args]})`);
      assert.ok(!/[<>]/.test(tpl), 'plain text');
      assert.ok(!MONEY.test(tpl.replace(/\{[^}]*\}/g, '')), `${name}: no price/balance words`);
      assert.match(tpl, /^\{[^}]+\}/, 'starts with the person');
      const firstAddr = ev.inputs.find((i) => i.type === 'address')?.name;
      const lead = tpl.match(/^\{([^}]+)\}/)[1];
      if (name === 'Transfer') assert.equal(lead, 'to');
      else assert.equal(lead, firstAddr ?? 'app', `${name}: leads with the event's person`);
    }
  });
}
