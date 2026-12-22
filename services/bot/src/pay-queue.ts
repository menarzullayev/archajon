import type { Sql } from 'postgres';
import { z } from 'zod';
import { LOAD_TEST_MIN_USER_ID, isLoadTestUser } from '@archajon/shared';
import type { LedgerPort, PaidInput, PayQueuePort, PayQueueStats, QueuedPayment } from './ports.js';

/** Backoff 5 s, 10 s, 20 s ... capped at 1 h; after 12 attempts (about 5 hours) an item is 'failed' and the owner is told. */
export const BACKOFF = { baseSeconds: 5, capSeconds: 3600, maxAttempts: 12, leaseSeconds: 120 } as const;

const PaidPayload = z.object({
  userId: z.number().int().positive(), telegramChargeId: z.string().min(1).max(256), providerChargeId: z.string().max(256).optional(),
  invoicePayload: z.string().max(4096), totalAmount: z.number().int().positive(),
  subscriptionExpirationDate: z.number().int().optional(), isRecurring: z.boolean().optional(),
});
const paidKey = (i: PaidInput) => `paid:${i.telegramChargeId}`;

interface Row { key: string; user_id: string; attempts: number; payload: unknown }
/** A row whose payload no longer parses can never be sent: it is returned as input=null so the caller fails it at once (and the owner hears about it). */
const toItem = (r: Row): QueuedPayment => {
  const p = PaidPayload.safeParse(r.payload);
  return { key: r.key, userId: Number(r.user_id), attempts: r.attempts, input: p.success ? (p.data as PaidInput) : (null as never) };
};

export function pgPayQueue(sql: Sql): PayQueuePort {
  return {
    async enqueuePaid(i, graceSeconds) {
      const [r] = await sql<{ ok: boolean }[]>`select bot.payment_enqueue(${paidKey(i)}, 'paid', ${i.userId}, ${sql.json(i as never)}, ${graceSeconds}) as ok`;
      return r!.ok;
    },
    async notePreCheckout(queryId, i) {
      await sql`select bot.payment_enqueue(${`pre:${queryId}`}, 'pre_checkout', ${i.userId}, ${sql.json(i as never)}, 0)`;
    },
    async done(key) { await sql`select bot.payment_done(${key})`; },
    async claim(n) { return (await sql<Row[]>`select key, user_id, attempts, payload from bot.payment_claim(${n}, ${BACKOFF.leaseSeconds})`).map(toItem); },
    async retry(key, error) {
      const [r] = await sql<{ s: 'pending' | 'failed' | null }[]>`select bot.payment_retry(${key}, ${error}, ${BACKOFF.baseSeconds}, ${BACKOFF.capSeconds}, ${BACKOFF.maxAttempts}) as s`;
      return r!.s;
    },
    async unalerted(n) { return (await sql<Row[]>`select key, user_id, attempts, payload from bot.payment_unalerted(${n})`).map(toItem); },
    async alerted(key) { await sql`select bot.payment_alerted(${key})`; },
    // Real people only: load-test (synthetic) rows must not move the health alerts. Same counts as bot.payment_queue_stats(), filtered.
    async stats() {
      const [r] = await sql<{ pending: number; failed: number; oldest_pending_seconds: number | null; expired_pre_checkout_24h: number }[]>`
        select count(*) filter (where status in ('pending', 'sending'))::int as pending,
               count(*) filter (where status = 'failed')::int as failed,
               (extract(epoch from now() - min(created_at) filter (where status in ('pending', 'sending'))))::int as oldest_pending_seconds,
               count(*) filter (where status = 'expired' and created_at > now() - interval '24 hours')::int as expired_pre_checkout_24h
          from bot.pending_payments where user_id < ${LOAD_TEST_MIN_USER_ID}`;
      return { pending: r!.pending, failed: r!.failed, oldestPendingSeconds: r!.oldest_pending_seconds, expiredPreCheckout24h: r!.expired_pre_checkout_24h };
    },
  };
}

/** Process memory only: tests and a bot started without a database. A restart loses it (production uses pgPayQueue). */
export function memoryPayQueue(now: () => number = Date.now): PayQueuePort {
  type M = { item: QueuedPayment; status: 'pending' | 'sending' | 'done' | 'failed'; at: number; created: number; alerted: boolean };
  const rows = new Map<string, M>(); let expired = 0;
  return {
    async enqueuePaid(i, graceSeconds) {
      const key = paidKey(i);
      if (rows.has(key)) return false;
      rows.set(key, { item: { key, userId: i.userId, attempts: 0, input: i }, status: 'pending', at: now() + graceSeconds * 1000, created: now(), alerted: false });
      return true;
    },
    async notePreCheckout() { expired++; },
    async done(key) { const r = rows.get(key); if (r && (r.status === 'pending' || r.status === 'sending')) r.status = 'done'; },
    async claim(n) {
      const due = [...rows.values()].filter((r) => (r.status === 'pending' || r.status === 'sending') && r.at <= now()).slice(0, n);
      for (const r of due) { r.status = 'sending'; r.item.attempts++; r.at = now() + BACKOFF.leaseSeconds * 1000; }
      return due.map((r) => ({ ...r.item }));
    },
    async retry(key) {
      const r = rows.get(key);
      if (!r || (r.status !== 'pending' && r.status !== 'sending')) return null;
      r.status = r.item.attempts >= BACKOFF.maxAttempts ? 'failed' : 'pending';
      r.at = now() + Math.min(BACKOFF.capSeconds, BACKOFF.baseSeconds * 2 ** Math.min(r.item.attempts - 1, 30)) * 1000;
      return r.status;
    },
    async unalerted(n) { return [...rows.values()].filter((r) => r.status === 'failed' && !r.alerted).slice(0, n).map((r) => ({ ...r.item })); },
    async alerted(key) { const r = rows.get(key); if (r?.status === 'failed') r.alerted = true; },
    async stats(): Promise<PayQueueStats> {
      const open = [...rows.values()].filter((r) => r.status === 'pending' || r.status === 'sending');
      return { pending: open.length, failed: [...rows.values()].filter((r) => r.status === 'failed').length,
        oldestPendingSeconds: open.length ? Math.floor((now() - Math.min(...open.map((r) => r.created))) / 1000) : null, expiredPreCheckout24h: expired };
    },
  };
}

/** Sends queued payments to the ledger. The ledger is idempotent on the Telegram charge id, so a payment sent twice (inline and from here, or after a crash) is credited once. */
export function createPayWorker(o: { queue: PayQueuePort; ledger: LedgerPort; /** told once per permanently failed item (message goes to the owner; never contains secrets) */ alert?: (i: QueuedPayment) => Promise<void>; log?: (m: string) => void; batch?: number }) {
  const log = o.log ?? (() => {});
  /** One pass; returns how many items were credited (or found already credited). */
  async function drain(): Promise<number> {
    let ok = 0;
    for (const it of await o.queue.claim(o.batch ?? 10)) {
      // load-test people never reach the ledger (or any Telegram call); their rows are left as they are
      if (isLoadTestUser(it.userId)) { log(`payment ${it.key} skipped (load-test user)`); continue; }
      try {
        if (!it.input) throw new Error('unreadable payload');
        await o.ledger.paid(it.input);
        await o.queue.done(it.key);
        ok++;
      } catch (e) {
        // class name only: messages from fetch can embed URLs
        const name = e instanceof Error ? e.name : 'error';
        const s = await o.queue.retry(it.key, name).catch(() => null);
        log(`payment ${it.key} attempt ${it.attempts} failed (${name}) -> ${s ?? 'unknown'}`);
      }
    }
    if (o.alert) {
      for (const it of await o.queue.unalerted(10)) {
        if (isLoadTestUser(it.userId)) continue;   // no owner incident for a load-test person
        try { await o.alert(it); await o.queue.alerted(it.key); } catch (e) { log(`owner alert for ${it.key} not sent (${e instanceof Error ? e.name : 'error'})`); }
      }
    }
    return ok;
  }
  let timer: ReturnType<typeof setInterval> | undefined; let busy = false;
  return {
    drain,
    start(everyMs = 5000) {
      const go = () => { if (busy) return; busy = true; drain().catch((e) => log(`payment worker pass failed (${e instanceof Error ? e.name : 'error'})`)).finally(() => { busy = false; }); };
      go(); timer = setInterval(go, everyMs);
    },
    stop() { if (timer) clearInterval(timer); },
  };
}
