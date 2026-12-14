/**
 * Consumer side of the transactional outbox (migrations 0009/0010: X.outbox_claim / outbox_ack / outbox_fail).
 * One transaction per batch: the claim locks the rows (SKIP LOCKED), the handler runs, the ack commits. Delivery is
 * at-least-once, so every handler must be idempotent (use a dedupe key). A handler that keeps failing is dead-lettered
 * after `maxAttempts` so one bad event cannot block the stream.
 */
export type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
export interface OutboxSource { schema: 'core' | 'ledger' | 'jobs'; tx<T>(fn: (q: Query) => Promise<T>): Promise<T> }
export interface OutboxEvent { id: number; topic: string; payload: unknown }

export async function consumeOutbox(o: {
  source: OutboxSource; consumer: string; handler: (e: OutboxEvent) => Promise<void>; batch?: number; maxAttempts?: number; log?: (m: string) => void;
}): Promise<{ handled: number; failed: number; deadLettered: number }> {
  const max = o.maxAttempts ?? 5;
  const s = o.source.schema;
  return o.source.tx(async (q) => {
    const rows = await q(`select id, topic, payload from ${s}.outbox_claim($1, $2)`, [o.consumer, o.batch ?? 20]);
    const done: number[] = []; let failed = 0; let dead = 0;
    for (const r of rows) {
      const id = Number(r['id']);
      try {
        await o.handler({ id, topic: String(r['topic']), payload: r['payload'] });
        done.push(id);
      } catch (e) {
        failed++;
        const msg = e instanceof Error ? e.message : String(e);
        const attempts = Number((await q(`select ${s}.outbox_fail($1, $2, $3) as n`, [o.consumer, id, msg]))[0]?.['n'] ?? 1);
        o.log?.(`outbox ${s}#${id} ${r['topic']} failed (attempt ${attempts}): ${msg.slice(0, 120)}`);
        if (attempts >= max) { done.push(id); dead++; }   // stays in dead_letters for a human; the stream moves on
      }
    }
    if (done.length) await q(`select ${s}.outbox_ack($1, $2::bigint[])`, [o.consumer, done]);
    return { handled: done.length - dead, failed, deadLettered: dead };
  });
}
