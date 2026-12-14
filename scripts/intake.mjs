// Snapshot of jobs ordered from the swarm through the imd Intake contract (site/orders.mjs).
// Writes site/intake.json: {contract, fromBlock, toBlock, toTime,
//   orders:[{tx,block,i,time,payer,kind?,text?}] (one per Requested or Paid event, keyed by tx and log index),
//   contracts:[payers that are not wallets]}.
// Payers are classified like scripts/contracts.mjs (classifyList): no code, an EIP-7702 delegation,
// a Safe or an ERC-4337 account is a wallet; any other code is a contract. Asset and amount are
// never decoded or stored. Read-only JSON-RPC.
// Usage: node scripts/intake.mjs [--rpc URL]
import { readFileSync, writeFileSync } from 'node:fs';
import { readOrders, distinctOrders, INTAKE, INTAKE_BLOCK } from '../site/orders.mjs';
import { rpcCall } from '../site/chain.mjs';
import { classifyList } from './contracts.mjs';

const i = process.argv.indexOf('--rpc');
const rpcUrl = i > 0 ? process.argv[i + 1] : 'https://rpc.mevblocker.io';
// a fetch that waits and retries when the endpoint says 429 (too many requests)
async function patientFetch(url, opts) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, opts);
    if (res.status !== 429 || attempt >= 8) return res;
    await new Promise((r) => setTimeout(r, 1000 * 2 ** Math.min(attempt, 4)));
  }
}
async function ask(method, params) {
  for (let attempt = 0; ; attempt++) {
    try { return await rpcCall(rpcUrl, method, params, patientFetch); } catch (e) {
      if (attempt >= 6) throw e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
    }
  }
}
const head = await ask('eth_getBlockByNumber', ['latest', false]);
const toBlock = parseInt(head.number, 16);
// only the blocks after the last run's cutoff are read; --full reads the whole history again
const FILE = new URL('../site/intake.json', import.meta.url);
let prev = null; try { prev = process.argv.includes('--full') ? null : JSON.parse(readFileSync(FILE, 'utf8')); } catch { /* first run */ }
const had = Number.isSafeInteger(prev?.toBlock) && Array.isArray(prev.orders) ? prev : { toBlock: INTAKE_BLOCK - 1, orders: [], contracts: [] };
const events = had.toBlock < toBlock ? await readOrders(had.toBlock + 1, toBlock, { rpcUrl, fetch: patientFetch }) : [];
const fresh = distinctOrders(events);
const orders = distinctOrders([...fresh, ...had.orders]);
const blocks = [...new Set(fresh.map((o) => o.block))];
const times = new Map(had.orders.map((o) => [o.block, o.time]));
for (let k = 0; k < blocks.length; k += 8) {
  await Promise.all(blocks.slice(k, k + 8).map(async (b) => {
    const blk = await ask('eth_getBlockByNumber', ['0x' + b.toString(16), false]);
    times.set(b, parseInt(blk.timestamp, 16));
  }));
}
const payers = [...new Set(fresh.map((o) => o.payer))].sort();
const { contracts, wallets, smart } = await classifyList(payers, '0x' + toBlock.toString(16), { rpcUrl, fetch: patientFetch });
const out = {
  contract: INTAKE, fromBlock: INTAKE_BLOCK, toBlock, toTime: parseInt(head.timestamp, 16),
  orders: orders.map((o) => ({ ...o, time: times.get(o.block) })),
  contracts: [...new Set([...(had.contracts || []), ...contracts])].sort(),
};
writeFileSync(FILE, JSON.stringify(out));
console.log(`intake.json: ${events.length} events read, ${out.orders.length} orders in ${new Set(orders.map((o) => o.tx)).size} transactions from ${payers.length} payers (${wallets} plain wallets, ${smart} smart wallets, ${contracts.length} contracts), blocks ${INTAKE_BLOCK}-${toBlock}`);
