import { EventSchemas, consumeOutbox, type OutboxEvent, type OutboxSource } from '@archajon/shared';
import type { MaintenancePort, Schema } from './scheduler.js';

const CONSUMER = 'worker';

/**
 * The worker is the hub for events that need a reaction in ANOTHER schema (no service may touch a foreign schema, so each call goes
 * through that schema's own role). Every handler is idempotent: delivery is at-least-once.
 */
export function outboxHandler(source: Schema, port: MaintenancePort) {
  const q = (schema: Schema, sql: string, params: unknown[]) => port.query(schema, sql, params);
  return async (e: OutboxEvent): Promise<void> => {
    if (source === 'core' && e.topic === 'user.deleted.v1') {
      // the account is gone from core; the same person must disappear from the other schemas and from disk
      const { userId } = EventSchemas['user.deleted.v1'].parse(e.payload);
      await q('bot', 'select bot.anonymize_user($1)', [userId]);
      await q('jobs', 'select jobs.erase_user_files($1)', [userId]);
      await q('ledger', 'select ledger.record_user_deletion($1)', [userId]);
    } else if (source === 'core' && e.topic === 'guess.submitted.v1') {
      const g = EventSchemas['guess.submitted.v1'].parse(e.payload);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4)', [g.ownerId, 'guess_received', JSON.stringify({ treeId: g.treeId, score: g.score }), `guess:${g.treeId}:${g.guesserId}`]);
    } else if (source === 'jobs' && e.topic === 'job.finished.v1') {
      const j = EventSchemas['job.finished.v1'].parse(e.payload);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [j.userId, 'job_done', JSON.stringify({ jobId: j.jobId, ok: j.ok }), `job:${j.jobId}`]);
    } else if (source === 'ledger' && e.topic === 'payment.refunded.v1') {
      const p = EventSchemas['payment.refunded.v1'].parse(e.payload);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [p.userId, 'payment_refunded', JSON.stringify({ kind: p.kind, stars: p.stars }), `refund:${p.chargeId}`]);
    } else if (source === 'ledger' && e.topic === 'refund.rejected.v1') {
      const p = EventSchemas['refund.rejected.v1'].parse(e.payload);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [p.userId, 'refund_rejected', '{}', `refund-rejected:${p.chargeId}`]);
    } else if (source === 'ledger' && e.topic === 'gift.refunded.v1') {
      const g = EventSchemas['gift.refunded.v1'].parse(e.payload);
      await q('core', 'select core.remove_gift($1)', [g.orderId]);
    } else if (source === 'ledger' && e.topic === 'gift.paid.v1') {
      const g = EventSchemas['gift.paid.v1'].parse(e.payload);
      await q('core', 'select core.record_gift($1, $2, $3, $4, $5)', [g.orderId, g.treeId, g.senderId, g.giftId, g.stars]);
    }
    // every other topic has no reaction here: it is acked by the batch and ignored
  };
}

export type OutboxSourceFactory = (schema: 'core' | 'ledger' | 'jobs') => OutboxSource | null;

/** One pass over the three producer outboxes. A source whose database URL is not configured is skipped, not failed. */
export async function pumpOutboxes(o: { sources: OutboxSourceFactory; port: MaintenancePort; log: (m: string) => void }) {
  const total = { handled: 0, failed: 0, deadLettered: 0 };
  for (const schema of ['core', 'jobs', 'ledger'] as const) {
    const source = o.sources(schema);
    if (!source) continue;
    try {
      const r = await consumeOutbox({ source, consumer: CONSUMER, handler: outboxHandler(schema, o.port), log: o.log });
      total.handled += r.handled; total.failed += r.failed; total.deadLettered += r.deadLettered;
    } catch (e) {
      o.log(`outbox ${schema}: pass failed (${e instanceof Error ? e.message.slice(0, 120) : 'error'})`);
    }
  }
  return total;
}

export function startOutboxLoop(o: Parameters<typeof pumpOutboxes>[0] & { everyMs?: number }) {
  let running = false;
  const go = () => { if (running) return; running = true; pumpOutboxes(o).catch(() => {}).finally(() => { running = false; }); };
  go();
  const t = setInterval(go, o.everyMs ?? 3000);
  return { stop: () => clearInterval(t) };
}
