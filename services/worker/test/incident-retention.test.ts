// The owner-alert incident retention handler: runs ops.incident_purge in batches until a pass deletes less than a full batch.
import { describe, expect, it } from 'vitest';
import { HANDLERS, type HandlerCtx, type MaintenancePort } from '../src/scheduler.js';

function ctxWithPurges(counts: number[]) {
  const calls: string[] = [];
  const port: MaintenancePort = {
    tx: async () => { throw new Error('unused'); },
    async query(schema, statement) {
      calls.push(`${schema}:${statement}`);
      return [{ n: counts.shift() ?? 0 }];
    },
  };
  const logs: string[] = [];
  const c = { port, sql: undefined as never, mediaDir: '', log: (m: string) => logs.push(m), botToken: undefined, ownerChatId: undefined } as unknown as HandlerCtx;
  return { c, calls, logs };
}

describe('ops.incident_purge handler', () => {
  it('loops in batches of 1000 while a pass is full, stops on the first short pass, and reports the total', async () => {
    const { c, calls, logs } = ctxWithPurges([1000, 1000, 3]);
    const total = await (HANDLERS['ops.incident_purge'] as { run: (x: HandlerCtx) => Promise<unknown> }).run(c);
    expect(total).toBe(2003);
    expect(calls).toEqual(Array(3).fill('jobs:select ops.incident_purge(1000) as n'));
    expect(logs).toEqual(['incident rows purged: 2003']);
  });

  it('nothing to purge: one short pass, no log line', async () => {
    const { c, calls, logs } = ctxWithPurges([0]);
    expect(await (HANDLERS['ops.incident_purge'] as { run: (x: HandlerCtx) => Promise<unknown> }).run(c)).toBe(0);
    expect(calls).toHaveLength(1);
    expect(logs).toEqual([]);
  });

  it('a run never goes beyond 50 batches (the next schedule run continues)', async () => {
    const { c, calls } = ctxWithPurges(Array(80).fill(1000));
    await (HANDLERS['ops.incident_purge'] as { run: (x: HandlerCtx) => Promise<unknown> }).run(c);
    expect(calls).toHaveLength(50);
  });
});
