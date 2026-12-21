// The daily report refresh runs in its own transaction with a 10-minute statement timeout, then computes the snapshot (0088).
import { expect, it } from 'vitest';
import { HANDLERS, type HandlerCtx, type MaintenancePort } from '../src/scheduler.js';

it('sets the longer statement timeout first, inside the same transaction, then refreshes the snapshot', async () => {
  const seen: string[] = [];
  const port: MaintenancePort = {
    query: async () => { throw new Error('unused'); },
    tx: async (schema, fn) => { expect(schema).toBe('core'); return fn(async (sql) => { seen.push(sql); return []; }); },
  };
  await (HANDLERS['core.refresh_daily_report'] as { run: (c: HandlerCtx) => Promise<unknown> }).run({ port } as unknown as HandlerCtx);
  expect(seen).toEqual(["set local statement_timeout = '600s'", 'select core.refresh_daily_report()']);
});
