// Launches up to the build's newest block, before every build (scripts/fresh.mjs):
// 1. every app with a deploy block and no launch time gets its deploy block's time;
// 2. the Intake orders are read up to the chain's head (scripts/intake.mjs);
// 3. every launch with no maker yet is matched on the explorer (scripts/explorer.mjs --launches-only).
// A launch whose order the explorer does not list keeps no maker: nothing is guessed.
// node scripts/launches.mjs [--rpc URL]
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { rpcCall } from '../site/chain.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--rpc');
const rpcUrl = i > 0 ? process.argv[i + 1] : (process.env.RPC_URL || 'https://rpc.mevblocker.io');

/** Launch numbers deployed after block `after` that have no maker in makers.json (older ones were looked up by `npm run data`). */
export function unmatched(apps, makers, after = -1) {
  const L = makers?.launches || {};
  const out = new Set();
  for (const a of Object.values(apps || {})) if (a && a.launchNumber != null && Number.isSafeInteger(a.launchBlock) && a.launchBlock > after && !L[String(a.launchNumber)]) out.add(Number(a.launchNumber));
  return [...out].sort((x, y) => x - y);
}

/** Apps with a deploy block and no launch time. */
export function untimed(apps) {
  return Object.values(apps || {}).filter((a) => a && Number.isSafeInteger(a.launchBlock) && !Number.isFinite(a.launchTime)).map((a) => a.launchBlock);
}

async function ask(method, params) {
  for (let attempt = 0; ; attempt++) {
    try { return await rpcCall(rpcUrl, method, params); } catch (e) {
      if (attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
}

function step(script, args) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], { cwd: ROOT, stdio: 'inherit', timeout: 600000 });
  return r.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const appsFile = path.join(ROOT, 'site/apps.json');
  const apps = JSON.parse(await readFile(appsFile, 'utf8'));
  const blocks = [...new Set(untimed(apps))];
  if (blocks.length) {
    const times = {};
    for (const b of blocks) times[b] = parseInt((await ask('eth_getBlockByNumber', ['0x' + b.toString(16), false])).timestamp, 16);
    for (const a of Object.values(apps)) if (a && times[a.launchBlock] != null && !Number.isFinite(a.launchTime)) a.launchTime = times[a.launchBlock];
    await writeFile(appsFile, JSON.stringify(apps, null, 2) + '\n');
  }
  console.log(`launches: ${blocks.length} launch times read`);
  const prevIntake = JSON.parse(await readFile(path.join(ROOT, 'site/intake.json'), 'utf8').catch(() => '{}'));
  const after = Number.isSafeInteger(prevIntake.toBlock) ? prevIntake.toBlock : -1;
  if (step('intake.mjs', ['--rpc', rpcUrl]) !== 0) process.exit(1);
  const makers = JSON.parse(await readFile(path.join(ROOT, 'site/makers.json'), 'utf8').catch(() => '{}'));
  const todo = unmatched(apps, makers, after);
  if (todo.length) step('explorer.mjs', ['--launches-only', `--only=${todo.join(',')}`]);
  console.log(`launches: ${todo.length} launches without a maker looked up`);
}
