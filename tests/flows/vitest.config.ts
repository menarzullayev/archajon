import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // all files share one throwaway Postgres
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
