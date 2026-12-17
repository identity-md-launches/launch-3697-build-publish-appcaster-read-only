import { defineConfig, type Plugin } from 'vite';
import { cp, copyFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Runtime data is fetched, not imported, so it is copied into the export byte-for-byte.
// events.json, media.json and senders.json stay in site/ as the build's input: scripts/split.mjs turns
// them into small per-page files under dist/data/, and no page reads the large files any more.
const DATA = ['apps.json', 'written.json', 'intake.json', 'og.png'];
function copyData(): Plugin {
  return {
    name: 'appcaster-copy-data',
    apply: 'build',
    // the chain is read up to its newest finalized block before anything is built (the last export stays when it fails)
    async buildStart() {
      const { fresh } = await import(pathToFileURL(resolve(__dirname, 'scripts/fresh.mjs')).href);
      const r = await fresh();
      console.log(`snapshot: ${r.events} events up to block ${r.toBlock} (${new Date(r.toTime * 1000).toISOString()})`);
      // the sites are read again at every build (api.imd.fun/sites and the explorer), after the chain: their read time and
      // the chain block it saw are written into site/sites.json. A site read older than the chain snapshot stops the build.
      {
        const { sitesStep } = await import(pathToFileURL(resolve(__dirname, 'scripts/sites-step.mjs')).href);
        const s = await sitesStep({ root: __dirname, toBlock: r.toBlock, toTime: r.toTime });
        console.log(`sites: read ${s.readAt} at block ${s.readBlock} · ${s.sites} sites · newest site block ${s.buildBlock}`);
      }
      // hide lists: the pinned hidelists.js (sha-256 checked; any other file stops the build) and the note ids both
      // lists hide, written into site/notes.json so the first draw already leaves them out (scripts/hidelists.mjs)
      const { hidelistsStep } = await import(pathToFileURL(resolve(__dirname, 'scripts/hidelists.mjs')).href);
      await hidelistsStep();
      // each app's and site's icon is read again from its own page (its <link rel="icon">, then /favicon.ico, else the
      // letter tile); a site that cannot be reached keeps the file read from it last time
      const { spawnSync } = await import('node:child_process');
      for (const s of ['favicons', 'site-icons']) {
        const c = spawnSync(process.execPath, [resolve(__dirname, `scripts/${s}.mjs`)], { cwd: __dirname, stdio: 'inherit', timeout: 300000 });
        if (c.status !== 0) console.log(`${s}: icon discovery did not finish (exit ${c.status ?? c.signal}); the icons read last time stay`);
      }
    },
    async closeBundle() {
      const site = resolve(__dirname, 'site');
      const dist = resolve(__dirname, 'dist');
      await mkdir(dist, { recursive: true });
      for (const f of DATA) if (existsSync(resolve(site, f))) await copyFile(resolve(site, f), resolve(dist, f));
      // the pinned hide-list script, loaded by index.html from the page's own files; checked again byte for byte
      {
        const { checkPinned } = await import(pathToFileURL(resolve(__dirname, 'scripts/hidelists.mjs')).href);
        const { readFile, writeFile } = await import('node:fs/promises');
        await writeFile(resolve(dist, 'hidelists.js'), checkPinned(await readFile(resolve(site, 'hidelists.js'))));
      }
      if (existsSync(resolve(site, 'media'))) await cp(resolve(site, 'media'), resolve(dist, 'media'), { recursive: true });
      // loaded at build time from its file (not bundled into the config)
      const { split } = await import(pathToFileURL(resolve(__dirname, 'scripts/split.mjs')).href);
      const r = await split({ out: resolve(dist, 'data'), site });
      // the notes known at build time, beside the other per-page data
      if (existsSync(resolve(site, 'notes.json'))) await copyFile(resolve(site, 'notes.json'), resolve(dist, 'data/notes.json'));
      console.log(`split: ${r.events} events · home ${r.home} B · ${r.pages} pages · ${r.appFiles} apps · ${r.wallets} wallets in ${r.walletFiles} group files (largest ${r.walletMax} B, ${r.trimmed.length} trimmed)`);
      // the host refuses an export of more than 5000 files: the build fails above 4000 (scripts/count-files.mjs)
      const { checkFileCount, FILE_LIMIT } = await import(pathToFileURL(resolve(__dirname, 'scripts/count-files.mjs')).href);
      const c = await checkFileCount(dist);
      console.log(`file count: ${c.total} files in dist (limit ${FILE_LIMIT})`);
    },
  };
}

export default defineConfig({
  root: 'site',
  base: './',
  publicDir: false,
  plugins: [copyData()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
});
