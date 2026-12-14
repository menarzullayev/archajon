import { defineConfig } from 'vitest/config';

// Real-bot smoke test: no database, no global setup. Run only through `pnpm --filter @archajon/bot smoke`; never part of `pnpm check`.
export default defineConfig({ test: { include: ['smoke/**/*.smoke.ts'], testTimeout: 30_000 } });
