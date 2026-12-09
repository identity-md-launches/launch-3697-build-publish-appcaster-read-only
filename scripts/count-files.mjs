// Count the files in the export, per folder, and refuse an export the host would refuse.
// The IMD host takes at most 5000 files; the build fails above FILE_LIMIT so a later job
// cannot pass that again without noticing.
// node scripts/count-files.mjs [dist]   (also run by vite.config.ts after every build)
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const FILE_LIMIT = 4000;

/** Every file under dir: { total, folders: { 'data/wallet': n, '.': n, … } } (folders by their own files). */
export async function countFiles(dir) {
  const folders = {};
  let total = 0;
  async function walk(rel) {
    for (const e of await readdir(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(r);
      else { total++; const f = rel || '.'; folders[f] = (folders[f] || 0) + 1; }
    }
  }
  await walk('');
  return { total, folders: Object.fromEntries(Object.entries(folders).sort((a, b) => (a[0] < b[0] ? -1 : 1))) };
}

/** Throws when the export holds more than `limit` files. */
export async function checkFileCount(dir, limit = FILE_LIMIT) {
  const r = await countFiles(dir);
  if (r.total > limit) {
    const top = Object.entries(r.folders).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([f, n]) => `${f} ${n}`).join(', ');
    throw new Error(`file count: the export holds ${r.total} files; the build allows at most ${limit} (largest folders: ${top})`);
  }
  return r;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(process.argv[2] || 'dist');
  try {
    const r = await checkFileCount(dir);
    for (const [f, n] of Object.entries(r.folders)) console.log(`${String(n).padStart(6)}  ${f}`);
    console.log(`${String(r.total).padStart(6)}  total (limit ${FILE_LIMIT})`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
