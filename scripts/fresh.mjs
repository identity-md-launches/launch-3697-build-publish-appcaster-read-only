// Reads the chain up to its newest finalized block before a build: the events since the last snapshot, the swarm
// deliveries and the senders behind them. vite.config.ts runs it before every build; when no node answers it
// stops with a message and the build stops with it, so an old snapshot is never shipped without saying so.
// node scripts/fresh.mjs
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FRESH_STEPS = ['snapshot', 'swarm', 'senders --senders-only'];
// launch times, Intake orders and makers up to the newest block: read before the events, every build
export const LAUNCH_STEP = 'launches';
const MAX_AGE = 6 * 3600;
const MARK = /<!-- snapshot -->[\s\S]*?<!-- \/snapshot -->/;

/** The README's snapshot line: the block and its date. */
export function snapshotLine(snap) {
  return `<!-- snapshot -->block ${snap.toBlock}, ${new Date(snap.toTime * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC<!-- /snapshot -->`;
}

function runStep(step, root) {
  const [name, ...args] = step.split(' ');
  const r = spawnSync(process.execPath, ['--import', path.join(root, 'scripts/patient.mjs'), path.join(root, `scripts/${name}.mjs`), ...args],
    { cwd: root, stdio: 'inherit', timeout: 600000 });
  return r.status ?? 1;
}

export async function fresh({ root = ROOT, run = runStep, now = Date.now() / 1000 } = {}) {
  const eventsFile = path.join(root, 'site/events.json');
  const count = async () => JSON.parse(await readFile(eventsFile, 'utf8').catch(() => '{}')).events?.length ?? 0;
  const before = await count();
  for (const s of [LAUNCH_STEP]) {
    const code = run(s, root);
    if (code !== 0) throw new Error(`fresh: "${s}" could not read the chain (exit ${code}). No node answered, or its answer was cut short: nothing was built. Set RPC_URL to a node this machine can reach and build again.`);
  }
  for (const s of FRESH_STEPS) {
    // deliveries and senders belong to events: nothing new was logged, nothing to ask
    if (s !== FRESH_STEPS[0] && await count() === before) break;
    const code = run(s, root);
    if (code !== 0) throw new Error(`fresh: "${s}" could not read the chain (exit ${code}). No node answered, or its answer was cut short: nothing was built. Set RPC_URL to a node this machine can reach and build again.`);
  }
  const snap = JSON.parse(await readFile(eventsFile, 'utf8'));
  if (!Number.isSafeInteger(snap.toBlock) || !Number.isSafeInteger(snap.toTime)) throw new Error('fresh: the snapshot has no block or date: nothing was built');
  // the notes up to the same block, drawn with the first rows (site/notes.json)
  const nc = run(`notes-snapshot ${snap.toBlock}`, root);
  if (nc !== 0) throw new Error(`fresh: "notes-snapshot" could not read the chain (exit ${nc}): nothing was built. Set RPC_URL to a node this machine can reach and build again.`);
  const age = now - snap.toTime;
  if (age > MAX_AGE) throw new Error(`fresh: the snapshot still ends ${Math.round(age / 3600)} hours ago (block ${snap.toBlock}): nothing was built`);
  const readme = path.join(root, 'README.md');
  const text = await readFile(readme, 'utf8').catch(() => '');
  if (MARK.test(text)) await writeFile(readme, text.replace(MARK, snapshotLine(snap)));
  return { toBlock: snap.toBlock, toTime: snap.toTime, events: snap.events.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { const r = await fresh(); console.log(`fresh: ${r.events} events up to block ${r.toBlock}`); } catch (e) { console.error(e.message); process.exit(1); }
}
