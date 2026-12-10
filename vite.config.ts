/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

/**
 * GitHub Pages serves the site from https://<user>.github.io/<repo>/.
 * The deploy workflow sets BASE_PATH=/<repo>/ so every asset URL is prefixed correctly.
 * Locally (and for any other static host) we fall back to a relative base ('./'),
 * which also works when the built site is opened from any sub-folder.
 */
const base = process.env.BASE_PATH || './';

export default defineConfig({
  base,
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
    sourcemap: false,
  },
  server: { host: true },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
