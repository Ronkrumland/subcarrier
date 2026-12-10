import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const publicAssets = [
  'manifest.webmanifest',
  'noise-processor.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

export default defineConfig({
  base: './',
  plugins: [{
    name: 'subcarrier-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const worker = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8');
      const buildAssets = Object.keys(bundle).sort();
      const urls = [...buildAssets, ...publicAssets].map((file) => `./${file}`);
      const hash = createHash('sha256').update(worker).update(JSON.stringify(urls));

      for (const file of buildAssets) {
        const entry = bundle[file];
        hash.update(entry.type === 'asset' ? entry.source : entry.code);
      }
      for (const file of publicAssets) {
        hash.update(readFileSync(new URL(`./public/${file}`, import.meta.url)));
      }

      const version = hash.digest('hex').slice(0, 16);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: worker.replace('__BUILD_CONFIG__', JSON.stringify({ version, urls })),
      });
    },
  }],
  build: {
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: false,
  },
});
