// site/feed-tables.json, worked out from the cached token pictures (site/media.json):
//   issues: { contract: { tokenId: printed issue number } } read from each issue token's own name
//           ("The IMD Daily | Issue #49 | …"), so every row about one issue prints one number
//   sizes:  { contract: [w, h] } the most common stored picture size of a contract's tokens, so a
//           token whose own size is not stored yet (read live) still reserves its space before it loads
// Run: node scripts/feed-tables.mjs (after scripts/cache-media.mjs). Bundled into the page (small).
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
const site = fileURLToPath(new URL('../site/', import.meta.url));
const media = JSON.parse(await readFile(`${site}media.json`, 'utf8'));
const ISSUE = /\bIssue\s*(?:#|no\.?)\s*(\d+)/i;
const issues = {}; const seen = {};
for (const [k, m] of Object.entries(media)) {
  const mm = /^mint:(0x[0-9a-f]{40}):(\d+)$/.exec(k);
  if (!mm || !m || typeof m !== 'object') continue;
  const n = typeof m.text === 'string' ? ISSUE.exec(m.text.split('\n')[0])?.[1] : null;
  if (n) (issues[mm[1]] ||= {})[mm[2]] = Number(n);
  if (typeof m.src === 'string' && /^media\/[\w.-]+$/.test(m.src)) {
    try {
      const md = await sharp(`${site}${m.src}`).metadata();
      if (md.width && md.height) { const s = (seen[mm[1]] ||= {}); const key = `${md.width}x${md.height}`; s[key] = (s[key] || 0) + 1; }
    } catch { /* not a readable picture */ }
  }
}
const sizes = {};
for (const [a, c] of Object.entries(seen)) sizes[a] = Object.entries(c).sort((x, y) => y[1] - x[1])[0][0].split('x').map(Number);
await writeFile(`${site}feed-tables.json`, `${JSON.stringify({ issues, sizes })}\n`);
console.log(`feed-tables: ${Object.keys(issues).length} issue apps, ${Object.keys(sizes).length} sized contracts`);
