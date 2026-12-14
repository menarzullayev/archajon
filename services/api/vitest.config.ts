import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/globalSetup.ts'],
    // all files share one throwaway Postgres and truncate tables between tests
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
