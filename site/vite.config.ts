import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  // the package's own source, so the site always shows the code in this repository
  resolve: {
    alias: { '@imagescript/barcode': fileURLToPath(new URL('../src/index.ts', import.meta.url)) }
  },
  // A custom domain (barcode.imagescript.dev) is served from the root path.
  base: '/',
  worker: {
    format: 'es'
  },
  build: {
    target: 'es2022',
    sourcemap: true
  }
});
