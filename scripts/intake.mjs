// Snapshot of jobs ordered from the swarm through the imd Intake contract (site/orders.mjs).
// Writes site/intake.json: {contract, fromBlock, toBlock, toTime, orders:[{tx,block,i,time,payer,kind?,text?}],
// contracts:[payers that have code]}. Asset and amount are never decoded or stored.
// Usage: node scripts/intake.mjs [--rpc URL]
import { writeFileSync } from 'node:fs';
import { readOrders, uniqueOrders, INTAKE, INTAKE_BLOCK } from '../site/orders.mjs';
import { rpcCall } from '../site/chain.mjs';

const i = process.argv.indexOf('--rpc');
const rpcUrl = i > 0 ? process.argv[i + 1] : 'https://rpc.mevblocker.io';
// block times and code checks are many small calls: spread over two public endpoints, with backoff
const RPCS = [rpcUrl, 'https://ethereum-rpc.publicnode.com'];
let turn = 0;
async function ask(method, params) {
  for (let attempt = 0; ; attempt++) {
    try { return await rpcCall(RPCS[turn++ % RPCS.length], method, params, patientFetch); } catch (e) {
      if (attempt >= 6) throw e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
    }
  }
}
const head = await ask('eth_getBlockByNumber', ['latest', false]);
const toBlock = parseInt(head.number, 16);
// a fetch that waits and retries when the endpoint says 429 (too many requests)
async function patientFetch(url, opts) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, opts);
    if (res.status !== 429 || attempt >= 8) return res;
    await new Promise((r) => setTimeout(r, 1000 * 2 ** Math.min(attempt, 4)));
  }
}
const orders = uniqueOrders(await readOrders(INTAKE_BLOCK, toBlock, { rpcUrl, fetch: patientFetch }));
const blocks = [...new Set(orders.map((o) => o.block))];
const times = new Map();
for (let k = 0; k < blocks.length; k += 4) {
  await Promise.all(blocks.slice(k, k + 4).map(async (b) => {
    const blk = await ask( 'eth_getBlockByNumber', ['0x' + b.toString(16), false]);
    times.set(b, parseInt(blk.timestamp, 16));
  }));
}
const payers = [...new Set(orders.map((o) => o.payer))];
const contracts = [];
for (let k = 0; k < payers.length; k += 4) {
  await Promise.all(payers.slice(k, k + 4).map(async (p) => {
    const code = await ask( 'eth_getCode', [p, 'latest']);
    // EIP-7702 delegated EOAs (0xef0100…) stay wallets, like scripts/contracts.mjs
    if (code && code !== '0x' && !/^0xef0100/i.test(code)) contracts.push(p);
  }));
}
const out = {
  contract: INTAKE, fromBlock: INTAKE_BLOCK, toBlock, toTime: parseInt(head.timestamp, 16),
  orders: orders.map((o) => ({ ...o, time: times.get(o.block) })),
  contracts: contracts.sort(),
};
writeFileSync(new URL('../site/intake.json', import.meta.url), JSON.stringify(out));
console.log(`intake.json: ${out.orders.length} orders from ${payers.length} payers (${contracts.length} contracts), blocks ${INTAKE_BLOCK}-${toBlock}`);
