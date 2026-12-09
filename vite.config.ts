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
    async closeBundle() {
      const site = resolve(__dirname, 'site');
      const dist = resolve(__dirname, 'dist');
      await mkdir(dist, { recursive: true });
      for (const f of DATA) if (existsSync(resolve(site, f))) await copyFile(resolve(site, f), resolve(dist, f));
      if (existsSync(resolve(site, 'media'))) await cp(resolve(site, 'media'), resolve(dist, 'media'), { recursive: true });
      // loaded at build time from its file (not bundled into the config)
      const { split } = await import(pathToFileURL(resolve(__dirname, 'scripts/split.mjs')).href);
      const r = await split({ out: resolve(dist, 'data'), site });
      console.log(`split: ${r.events} events · home ${r.home} B · ${r.pages} pages · ${r.appFiles} apps · ${r.walletFiles} wallets`);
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
