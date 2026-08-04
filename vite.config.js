import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Base path is '/' for Cloudflare Pages (main branch).
// The GitHub Pages workflow (dev branch) sets VITE_BASE=/<repo-name>/.
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [svelte()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900
  }
});
