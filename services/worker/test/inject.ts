import { inject as vitestInject } from 'vitest';

/** vitest's inject, pointed at this worker's copy of the test database (global-setup.ts makes archajon_w1..N; VITEST_POOL_ID is 1-based). */
export const inject: typeof vitestInject = (key) => {
  const v = vitestInject(key);
  return (typeof v === 'string' ? v.replace(/\/archajon$/, `/archajon_w${Number(process.env.VITEST_POOL_ID ?? 1)}`) : v) as never;
};
