import { defineConfig } from 'vitest/config';

// The API serves the built page at / and its files under /l/ (services/api LANDING_DIST_DIR). `scripts/build-pages.ts` turns the manifest into one HTML file per language.
export default defineConfig({
  base: '/l/',
  build: {
    target: 'es2022',
    manifest: true,
    chunkSizeWarningLimit: 700,   // the lazy 3D chunk (three.js) is about 600 kB raw, 150 kB gzip; scripts/check-bundle.mjs holds the real budget
    rollupOptions: { input: 'src/main.ts' },
  },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
