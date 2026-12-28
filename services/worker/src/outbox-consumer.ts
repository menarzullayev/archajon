import { EventSchemas, LOAD_TEST_MIN_USER_ID, consumeOutbox, type OutboxEvent, type OutboxSource } from '@archajon/shared';
import { alertOwner, type AlertCtx } from './alerts.js';
import { LedgerHttpError, type LedgerRefund } from './rewards.js';
import { pgMaintenance, type MaintenancePort, type Schema } from './scheduler.js';
import type postgres from 'postgres';

const CONSUMER = 'worker';

/**
 * The worker is the hub for events that need a reaction in ANOTHER schema (no service may touch a foreign schema, so each call goes
 * through that schema's own role). Every handler is idempotent: delivery is at-least-once.
 */
export interface OutboxDeps {
  /** gives the points of a failed job back (POST /v1/spend/refund); without it a failed paid job fails loudly instead of keeping the user's points */
  refund?: LedgerRefund | undefined;
  /** where owner alerts go; without it a failed job's alert fails loudly */
  alert?: AlertCtx | undefined;
  now?: () => number;
}

/** A job ended failed: give the points back (exactly once: the spend key is the ledger's idempotency key), tell the user, tell the owner. */
async function jobFailed(q: (schema: Schema, sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>, j: { jobId: string; userId: number }, d: OutboxDeps): Promise<void> {
  const [job] = await q('jobs', 'select kind, spend_key from jobs.jobs where id = $1', [j.jobId]);
  // idea 2+3: a failed result picture is not an alert and has nothing to refund (no spend key); the queue retries it
  if (job?.['kind'] === 'result_picture') return;
  const spendKey = job?.['spend_key'] ? String(job['spend_key']) : null;
  let refunded: { credited: number } | null = null;
  let refundNote = spendKey ? 'qaytarish kutilmoqda' : "to'lov olinmagan";
  if (spendKey) {
    if (!d.refund) throw new Error('LEDGER_URL / INTERNAL_HMAC_KEY not configured: a failed paid job cannot be refunded');
    try { refunded = await d.refund({ userId: j.userId, idempotencyKey: spendKey }); refundNote = 'ballar qaytarildi'; }
    catch (e) {
      // 404 = the ledger has no such charge: retrying cannot help, so the user is told the job failed and the owner is told why
      if (!(e instanceof LedgerHttpError && e.status === 404)) throw e;
      refundNote = "qaytarish imkonsiz: ledgerda bunday to'lov yo'q";
    }
  }
  const quiet = String(job?.['kind'] ?? '').startsWith('card_');   // ARCHA.61: the bot tells the person about a card job itself in the chat
  if (quiet) { /* no notification */ }
  else if (refunded) await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [j.userId, 'job_failed_refunded', JSON.stringify({ jobId: j.jobId, points: refunded.credited }), `job:${j.jobId}`]);
  else await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [j.userId, 'job_done', JSON.stringify({ jobId: j.jobId, ok: false }), `job:${j.jobId}`]);
  // names only: the kind and the outcome, never the prompt or the user
  const kind = String(job?.['kind'] ?? 'unknown');
  await alertOwner(d.alert ?? {}, `job_failed:${kind}`, `AI ish xato bilan tugadi: ${kind}`, { severity: 'degraded', service: 'ai_job', detail: `${kind} · ${refundNote}` });
}

/**
 * ARCHA.28 "your turn": a friend makes their FIRST tree. The owner of the first tree they answered (named answers only) gets one push
 * that invites them to answer the new tree. An anonymous answer never triggers it, so the push cannot reveal that person.
 */
export async function yourTurn(q: (schema: Schema, sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>, creatorId: number, treeId: string): Promise<void> {
  const [own] = await q('core', 'select count(*)::int as n from core.trees where owner_id = $1 and series_id is null', [creatorId]);
  if (Number(own?.['n'] ?? 0) !== 1) return;
  const [g] = await q('core', `select t.owner_id::bigint as owner_id, g.display_name as name from core.guesses g
    join core.trees t on t.id = g.tree_id
    where g.guesser_id = $1 and g.deleted_at is null and g.name_hidden = false and t.owner_id <> $1
    order by g.created_at, g.id limit 1`, [creatorId]);
  if (!g) return;
  const ownerId = Number(g['owner_id']);
  const [muted] = await q('core', 'select core.push_muted($1::bigint, $2, false) as m', [ownerId, 'your_turn']);
  if (muted?.['m'] === true) return;
  await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4)', [ownerId, 'your_turn', JSON.stringify({ treeId, name: String(g['name']) }), `your_turn:${ownerId}:${treeId}`]);
}

export function outboxHandler(source: Schema, port: MaintenancePort, deps: OutboxDeps = {}) {
  const q = (schema: Schema, sql: string, params: unknown[]) => port.query(schema, sql, params);
  return async (e: OutboxEvent): Promise<void> => {
    if (source === 'core' && e.topic === 'user.deleted.v1') {
      // the account is gone from core; the same person must disappear from the other schemas and from disk
      const { userId } = EventSchemas['user.deleted.v1'].parse(e.payload);
      await q('bot', 'select bot.anonymize_user($1)', [userId]);
      await q('jobs', 'select jobs.erase_user_files($1)', [userId]);
      await q('ledger', 'select ledger.record_user_deletion($1)', [userId]);
    } else if (source === 'core' && e.topic === 'tree.created.v1') {
      // FLOWS-1 (option A): first_tree. The row is idempotent; ledger.pay_rewards pays it (key ach:<user>:<code>)
      const t = EventSchemas['tree.created.v1'].parse(e.payload);
      await q('core', 'select core.grant_achievements($1, $2::bigint, $3::uuid, null)', [e.topic, t.ownerId, t.treeId]);
      await yourTurn(q, t.ownerId, t.treeId);
    } else if (source === 'core' && e.topic === 'guess.submitted.v1') {
      const g = EventSchemas['guess.submitted.v1'].parse(e.payload);
      await q('core', 'select core.grant_achievements($1, $2::bigint, $3::uuid, $4::bigint)', [e.topic, g.ownerId, g.treeId, g.guesserId]);
      // idea 47: a synthetic (load-test) guesser never makes a push or a digest line for a real owner
      if (g.guesserId < LOAD_TEST_MIN_USER_ID) {
        // B3: the push says the score and how many balls the tree has now (answers not deleted)
        // idea 1: the score is out of the tree's own question count (10, or 8 on a quick tree)
        const [cnt] = await q('core', 'select count(*)::int as n, (select count(*)::int from core.tree_questions where tree_id = $1::uuid) as total from core.guesses where tree_id = $1::uuid and deleted_at is null', [g.treeId]);
        await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4)', [g.ownerId, 'guess_received', JSON.stringify({ treeId: g.treeId, score: g.score, total: Number(cnt?.['total'] ?? 10), count: Number(cnt?.['n'] ?? 0) }), `guess:${g.treeId}:${g.guesserId}`]);
        // idea 2+3: the owner's picture of the tree, one job per tree per 5-minute window (a burst of answers shares one picture); muted with the friend-answer switch
        // idea 47: in digest mode the picture would be one more push per burst, so it is skipped like a muted one
        const [mute] = await q('core', "select core.push_muted($1::bigint, $2, false) or coalesce((select us.guess_mode from core.user_settings us where us.user_id = $1::bigint), 'each') = 'digest' as m", [g.ownerId, 'result_picture']);
        if (mute?.['m'] !== true) await q('core', 'select job_id from jobs.enqueue($1, $2, $3::text::jsonb, $4, null, gen_random_uuid())', [g.ownerId, 'result_picture', JSON.stringify({ treeId: g.treeId }), `rp:${g.treeId}:${Math.floor(Date.now() / (5 * 60_000))}`]);
      }
    } else if (source === 'jobs' && e.topic === 'job.finished.v1') {
      const j = EventSchemas['job.finished.v1'].parse(e.payload);
      if (!j.ok) return jobFailed(q, j, deps);
      const [row] = await q('jobs', 'select kind from jobs.jobs where id = $1', [j.jobId]);
      // idea 2+3: the owner's result picture is a push of its own (a failed one: see jobFailed)
      if (String(row?.['kind'] ?? '') === 'result_picture') {
        await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4)', [j.userId, 'result_picture', JSON.stringify({ jobId: j.jobId }), `rp-push:${j.jobId}`]);
        return;
      }
      if (String(row?.['kind'] ?? '').startsWith('card_')) return;   // ARCHA.61: a card job is answered in the chat by the bot, no extra "order ready" push
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [j.userId, 'job_done', JSON.stringify({ jobId: j.jobId, ok: j.ok }), `job:${j.jobId}`]);
    } else if (source === 'ledger' && e.topic === 'payment.paid.v1') {
      // marketing report: a purchase of a person who has a source (core.source_purchases; other people store nothing)
      const p = EventSchemas['payment.paid.v1'].parse(e.payload);
      await q('core', 'select core.record_source_purchase($1::bigint, $2, $3::integer)', [p.userId, p.chargeId, p.stars]);
    } else if (source === 'ledger' && e.topic === 'payment.refunded.v1') {
      const p = EventSchemas['payment.refunded.v1'].parse(e.payload);
      await q('core', 'select core.refund_source_purchase($1)', [p.chargeId]);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [p.userId, 'payment_refunded', JSON.stringify({ kind: p.kind, stars: p.stars }), `refund:${p.chargeId}`]);
    } else if (source === 'ledger' && e.topic === 'refund.rejected.v1') {
      const p = EventSchemas['refund.rejected.v1'].parse(e.payload);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [p.userId, 'refund_rejected', '{}', `refund-rejected:${p.chargeId}`]);
    } else if (source === 'ledger' && e.topic === 'gift.refunded.v1') {
      const g = EventSchemas['gift.refunded.v1'].parse(e.payload);
      await q('core', 'select core.remove_gift($1)', [g.orderId]);
    } else if (source === 'ledger' && e.topic === 'gift_link.claimed.v1') {
      // decision 102 B: the sender learns that the gift was taken; the claimer is never named (one push per link)
      const g = EventSchemas['gift_link.claimed.v1'].parse(e.payload);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, false)', [g.fromUserId, 'gift_claimed', '{}', `gift:claimed:${g.code}`]);
    } else if (source === 'ledger' && e.topic === 'gift_link.refunded.v1') {
      const g = EventSchemas['gift_link.refunded.v1'].parse(e.payload);
      await q('core', 'select core.enqueue_notification($1, $2, $3::text::jsonb, $4, true)', [g.fromUserId, 'gift_refunded', JSON.stringify({ amount: g.amount }), `gift:refunded:${g.code}`]);
    } else if (source === 'ledger' && e.topic === 'gift.paid.v1') {
      const g = EventSchemas['gift.paid.v1'].parse(e.payload);
      await q('core', 'select core.record_gift($1, $2, $3, $4, $5)', [g.orderId, g.treeId, g.senderId, g.giftId, g.stars]);
    } else if (source === 'ledger' && e.topic === 'letter.unlock_paid.v1') {
      // ARCHA.63 M9: a letter (or the whole box) was paid for with Stars: open it for its owner
      const u = EventSchemas['letter.unlock_paid.v1'].parse(e.payload);
      await q('core', u.link ? 'select core.unlock_link_letters_paid($1::bigint, $2::bigint)' : 'select core.unlock_letters_paid($1::bigint, $2::bigint, $3)', u.link ? [u.ownerId, u.letterId] : [u.ownerId, u.letterId, `stars:${u.chargeId}`]);
    }
    // every other topic has no reaction here: it is acked by the batch and ignored
  };
}

export type OutboxSourceFactory = (schema: 'core' | 'ledger' | 'jobs') => OutboxSource | null;

/** One pass over the three producer outboxes. A source whose database URL is not configured is skipped, not failed. */
export async function pumpOutboxes(o: { sources: OutboxSourceFactory; port: MaintenancePort; log: (m: string) => void; deps?: OutboxDeps | undefined }) {
  const total = { handled: 0, failed: 0, deadLettered: 0 };
  for (const schema of ['core', 'jobs', 'ledger'] as const) {
    const source = o.sources(schema);
    if (!source) continue;
    try {
      const r = await consumeOutbox({ source, consumer: CONSUMER, handler: outboxHandler(schema, o.port, o.deps), log: o.log });
      total.handled += r.handled; total.failed += r.failed; total.deadLettered += r.deadLettered;
    } catch (e) {
      o.log(`outbox ${schema}: pass failed (${e instanceof Error ? e.message.slice(0, 120) : 'error'})`);
    }
  }
  return total;
}

/**
 * The outbox claim transaction holds its connection while the handler runs, and the handler queries the same schema through the shared
 * maintenance port. With one-connection pools that was a self-deadlock: every core pass sat idle in its transaction until Postgres killed it
 * (idle_in_transaction_session_timeout 30 s), so core events were never handled. The claim therefore gets its own pools.
 */
export function createOutboxSources(urls: Partial<Record<Schema, string>>, jobs: postgres.Sql, connect: (url: string) => postgres.Sql): { sources: OutboxSourceFactory; close(): Promise<void> } {
  const own = pgMaintenance(urls, jobs, connect);
  return { sources: (schema) => (schema === 'jobs' || urls[schema] ? { schema, tx: (fn) => own.tx(schema, fn) } : null), close: () => own.close() };
}

export function startOutboxLoop(o: Parameters<typeof pumpOutboxes>[0] & { everyMs?: number }) {
  let running = false;
  const go = () => { if (running) return; running = true; pumpOutboxes(o).catch(() => {}).finally(() => { running = false; }); };
  go();
  const t = setInterval(go, o.everyMs ?? 3000);
  return { stop: () => clearInterval(t) };
}
