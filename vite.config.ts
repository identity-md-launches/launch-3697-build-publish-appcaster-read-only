import { defineConfig, type Plugin } from 'vite';
import { cp, copyFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Runtime data is fetched, not imported, so it is copied into the export byte-for-byte.
const DATA = ['apps.json', 'events.json', 'first-screen.json', 'media.json', 'written.json', 'intake.json', 'senders.json', 'og.png'];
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
