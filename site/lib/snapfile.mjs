// Compact on-disk form of the event snapshot (site/events.json).
// The full form is {fromBlock, toBlock, blockHash, events:[{app, block, logIndex, tx, time, event,
// args, person, tokenId}]}. The compact form keeps every field of every event but stores repeated
// strings (apps, event names, people, transaction hashes, argument names) once in tables, so the
// file a browser downloads is several times smaller. expandSnapshot() restores the full form.

export const FORMAT = 'appcaster-events/2';

/** @param {any} snap full snapshot */
export function compactSnapshot(snap) {
  const tables = { apps: [], names: [], people: [], txs: [] };
  const maps = { apps: new Map(), names: new Map(), people: new Map(), txs: new Map() };
  const put = (k, v) => {
    let i = maps[k].get(v);
    if (i === undefined) { i = tables[k].length; tables[k].push(v); maps[k].set(v, i); }
    return i;
  };
  const shapes = [];
  const shapeIdx = new Map();
  const events = [];
  for (const e of snap.events || []) {
    const keys = Object.keys(e.args || {});
    const a = put('apps', e.app);
    const n = put('names', e.event);
    const sk = `${a}|${n}|${keys.join(',')}`;
    let s = shapeIdx.get(sk);
    if (s === undefined) { s = shapes.length; shapes.push([a, n, keys]); shapeIdx.set(sk, s); }
    events.push([s, e.block, e.logIndex, put('txs', e.tx), e.time ?? null, put('people', e.person),
      e.tokenId ?? null, keys.map((k) => e.args[k])]);
  }
  return {
    format: FORMAT,
    fromBlock: snap.fromBlock ?? null,
    toBlock: snap.toBlock ?? null,
    blockHash: snap.blockHash ?? null,
    count: events.length,
    ...tables,
    shapes,
    events,
  };
}

/** Accepts either form and returns the full form. */
export function expandSnapshot(c) {
  if (!c || typeof c !== 'object') return { fromBlock: null, toBlock: null, blockHash: null, events: [] };
  if (c.format !== FORMAT) return { fromBlock: c.fromBlock ?? null, toBlock: c.toBlock ?? null, blockHash: c.blockHash ?? null, events: Array.isArray(c.events) ? c.events : [] };
  const events = [];
  for (const r of c.events) {
    const [a, n, keys] = c.shapes[r[0]];
    const args = {};
    keys.forEach((k, i) => { args[k] = r[7][i]; });
    events.push({ app: c.apps[a], block: r[1], logIndex: r[2], tx: c.txs[r[3]], time: r[4], event: c.names[n],
      args, person: c.people[r[5]], tokenId: r[6] });
  }
  return { fromBlock: c.fromBlock, toBlock: c.toBlock, blockHash: c.blockHash, events };
}
