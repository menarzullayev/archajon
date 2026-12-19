import { defineConfig } from 'vitest/config';

const workers = Number(process.env.API_TEST_WORKERS ?? 6);
export default defineConfig({
  test: {
    globalSetup: ['./test/globalSetup.ts'],
    // every worker gets its own copy of the migrated database (globalSetup.ts), so files run in parallel and still truncate freely
    maxWorkers: workers,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
