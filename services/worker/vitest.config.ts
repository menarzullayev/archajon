import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // each worker has its own copy of the database (test/global-setup.ts, test/inject.ts)
    maxWorkers: Number(process.env.WORKER_TEST_WORKERS ?? 6),
  },
});
