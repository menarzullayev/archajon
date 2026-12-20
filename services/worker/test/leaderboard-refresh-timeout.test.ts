import { describe, expect, it } from 'vitest';
import { HANDLERS, LEADERBOARD_REFRESH_TIMEOUT, type HandlerCtx, type MaintenancePort } from '../src/scheduler.js';

// 2026-12-21: the leaderboard refresh needs ~20 s at 1M answers, longer than the core role's 15 s statement_timeout.
describe('core.refresh_leaderboard schedule', () => {
  it('raises the statement limit for its own transaction only, then refreshes', async () => {
    const seen: { tx: boolean; sql: string }[] = [];
    const port: MaintenancePort = {
      query: async (_s, sql) => { seen.push({ tx: false, sql }); return []; },
      tx: async (_s, fn) => fn(async (sql) => { seen.push({ tx: true, sql }); return [{ scope_name: 'day', n_rows: 1 }]; }),
    };
    const h = HANDLERS['core.refresh_leaderboard']!;
    expect('run' in h).toBe(true);
    if (!('run' in h)) return;
    await h.run({ port } as unknown as HandlerCtx);
    expect(seen).toEqual([
      { tx: true, sql: `set local statement_timeout = '${LEADERBOARD_REFRESH_TIMEOUT}'` },
      { tx: true, sql: 'select * from core.refresh_leaderboard()' },
    ]);
    expect(LEADERBOARD_REFRESH_TIMEOUT).toBe('120s');
  });
  it('never touches the role-wide limit (no plain SET outside the transaction)', async () => {
    const plain: string[] = [];
    const port: MaintenancePort = { query: async (_s, sql) => { plain.push(sql); return []; }, tx: async (_s, fn) => fn(async () => []) };
    const h = HANDLERS['core.refresh_leaderboard']!;
    if ('run' in h) await h.run({ port } as unknown as HandlerCtx);
    expect(plain).toEqual([]);
  });
});
