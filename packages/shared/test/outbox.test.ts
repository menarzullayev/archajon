import { describe, expect, it } from 'vitest';
import { consumeOutbox, type OutboxSource, type Query } from '../src/outbox.js';

/** A scripted database: a claim returns the given rows once; fail counts attempts per event. */
function fake(rows: { id: number; topic: string; payload: unknown }[]) {
  const calls: { sql: string; params: unknown[] }[] = []; const attempts = new Map<number, number>();
  const q: Query = async (sql, params = []) => {
    calls.push({ sql, params });
    if (sql.includes('outbox_claim')) return rows;
    if (sql.includes('outbox_fail')) { const id = Number(params[1]); attempts.set(id, (attempts.get(id) ?? 0) + 1); return [{ n: attempts.get(id) }]; }
    return [];
  };
  const source: OutboxSource = { schema: 'core', tx: (fn) => fn(q) };
  return { source, calls, attempts };
}

describe('consumeOutbox', () => {
  it('claims one batch, handles every event and acks them all in the same transaction', async () => {
    const f = fake([{ id: 1, topic: 'a', payload: {} }, { id: 2, topic: 'b', payload: {} }]);
    const seen: string[] = [];
    const r = await consumeOutbox({ source: f.source, consumer: 'worker', handler: async (e) => { seen.push(e.topic); } });
    expect(r).toEqual({ handled: 2, failed: 0, deadLettered: 0 });
    expect(seen).toEqual(['a', 'b']);
    expect(f.calls.map((c) => c.sql.match(/core\.(\w+)/)![1])).toEqual(['outbox_claim', 'outbox_ack']);
    expect(f.calls[1]!.params).toEqual(['worker', [1, 2]]);
  });
  it('a failing event is recorded, not acked, and does not stop the others', async () => {
    const f = fake([{ id: 1, topic: 'bad', payload: {} }, { id: 2, topic: 'ok', payload: {} }]);
    const r = await consumeOutbox({ source: f.source, consumer: 'worker', handler: async (e) => { if (e.topic === 'bad') throw new Error('boom'); } });
    expect(r).toEqual({ handled: 1, failed: 1, deadLettered: 0 });
    expect(f.calls.find((c) => c.sql.includes('outbox_fail'))!.params).toEqual(['worker', 1, 'boom']);
    expect(f.calls.at(-1)!.params).toEqual(['worker', [2]]);
  });
  it('after maxAttempts failures the event is dead-lettered: acked so the stream moves on', async () => {
    const f = fake([{ id: 7, topic: 'poison', payload: {} }]);
    const run = () => consumeOutbox({ source: f.source, consumer: 'worker', maxAttempts: 3, handler: async () => { throw new Error('always'); } });
    expect((await run()).deadLettered).toBe(0);
    expect((await run()).deadLettered).toBe(0);
    const third = await run();
    expect(third).toEqual({ handled: 0, failed: 1, deadLettered: 1 });
    expect(f.calls.at(-1)!.sql).toContain('outbox_ack');
    expect(f.calls.at(-1)!.params).toEqual(['worker', [7]]);
  });
  it('nothing to claim means no ack call', async () => {
    const f = fake([]);
    expect(await consumeOutbox({ source: f.source, consumer: 'worker', handler: async () => {} })).toEqual({ handled: 0, failed: 0, deadLettered: 0 });
    expect(f.calls).toHaveLength(1);
  });
});
