import postgres from 'postgres';
import { afterAll, afterEach, describe, expect, inject, it, vi } from 'vitest';
import { LOAD_TEST_MIN_USER_ID, POINT_PACKS } from '@archajon/shared';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
import { httpLedger } from '../src/http-ports.js';
import { BACKOFF, createPayWorker, memoryPayQueue, pgPayQueue } from '../src/pay-queue.js';
import type { LedgerPort, PaidInput, QueuedPayment } from '../src/ports.js';
import { HMAC_KEY, connect, setup, uid } from './helpers.js';

const lsql = postgres(inject('ledgerUrl'), { max: 5, onnotice: () => {} });
const ledgerApp = createLedgerApp({ sql: lsql, hmacKey: HMAC_KEY, telegram: { refundStarPayment: async () => {}, setSubscriptionCanceled: async () => {}, createInvoiceLink: async () => 'https://t.me/$x' } as never });
const viaApp = (async (url: string | URL | Request, init?: RequestInit) => ledgerApp.request(new URL(String(url)).pathname, init)) as typeof fetch;
const realLedger = httpLedger('http://ledger.test', HMAC_KEY, viaApp);

/** The real ledger app, but it can be made to fail the next N calls (transport error) and counts every call. */
class FlakyReal implements LedgerPort {
  fail = 0; calls = 0; seenInQueue: boolean[] = [];
  constructor(private check?: (i: PaidInput) => Promise<boolean>) {}
  async preCheckout(i: Parameters<LedgerPort['preCheckout']>[0]) { if (this.fail > 0) { this.fail--; throw new Error('ledger down'); } return realLedger.preCheckout(i); }
  async paid(i: PaidInput) {
    this.calls++;
    if (this.check) this.seenInQueue.push(await this.check(i));
    if (this.fail > 0) { this.fail--; throw new Error('ledger down'); }
    return realLedger.paid(i);
  }
}

const qsql = connect();
const queue = pgPayQueue(qsql);
const ledger = new FlakyReal(async (i) => (await qsql`select 1 from bot.pending_payments where key = ${`paid:${i.telegramChargeId}`}`).length === 1);
const h = setup({ payQueue: queue, ledger: ledger as never, payRetryDelaysMs: [0] });
afterAll(async () => { await h.sql.end(); await qsql.end(); await lsql.end(); });
const mine = new Set<number>();
afterEach(async () => { for (const id of mine) await qsql`delete from bot.pending_payments where user_id = ${id}`; mine.clear(); ledger.fail = 0; ledger.calls = 0; ledger.seenInQueue = []; h.tg.sent.length = 0; vi.restoreAllMocks(); });

const PACK = POINT_PACKS.find((p) => p.id === 'pack_10')!;
const person = () => { const id = uid(); mine.add(id); return { id, is_bot: false, first_name: 'A', language_code: 'en' }; };
const payment = (from: { id: number }, charge: string, updateId = uid()) => ({ update_id: updateId, message: { message_id: 1, date: 1, chat: { id: from.id, type: 'private', first_name: 'A' }, from,
  successful_payment: { currency: 'XTR', total_amount: PACK.stars, invoice_payload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: PACK.id, userId: from.id }), telegram_payment_charge_id: charge, provider_payment_charge_id: 'prov' } } });
const balance = async (id: number) => Number((await lsql`select balance from ledger.accounts where user_id = ${id}`)[0]?.balance ?? 0);
const row = async (charge: string) => (await qsql<{ status: string; attempts: number; last_error: string | null }[]>`select status, attempts, last_error from bot.pending_payments where key = ${`paid:${charge}`}`)[0];
const makeDue = (id: number) => qsql`update bot.pending_payments set next_attempt_at = now() - interval '1 second' where user_id = ${id}`;
const worker = (alert?: (i: QueuedPayment) => Promise<void>, q = queue) => createPayWorker({ queue: q, ledger, ...(alert ? { alert } : {}) });

describe('a payment the ledger takes at once', () => {
  it('is stored BEFORE the ledger is called, credited once and marked done', async () => {
    const me = person(); const c = `stxn_ok_${me.id}`;
    await h.deliver(payment(me, c));
    expect(ledger.seenInQueue).toEqual([true]);
    expect((await row(c))?.status).toBe('done');
    expect(await balance(me.id)).toBe(PACK.points);
    expect(h.tg.sent.at(-1)?.text).toContain('Payment received, thank you');
  });
});

describe('a payment the ledger cannot take', () => {
  it('survives: the user is told it is delayed, the row stays pending, and the worker credits it once when the ledger is back', async () => {
    const me = person(); const c = `stxn_late_${me.id}`;
    ledger.fail = 99;
    await h.deliver(payment(me, c));
    expect(h.tg.sent.at(-1)?.text).toContain('a little delayed');
    expect((await row(c))?.status).toBe('pending');
    expect(await balance(me.id)).toBe(0);
    // inside the grace period the worker leaves it alone
    expect(await worker().drain()).toBe(0);
    ledger.fail = 0; ledger.calls = 0;
    expect(await worker().drain()).toBe(0);   // still in its grace period (60 s)
    expect(ledger.calls).toBe(0);
    await makeDue(me.id);
    expect(await worker().drain()).toBe(1);
    expect((await row(c))?.status).toBe('done');
    expect(await balance(me.id)).toBe(PACK.points);
    expect(await worker().drain()).toBe(0);   // nothing left to send
    expect(await balance(me.id)).toBe(PACK.points);
  });
  it('a failing worker backs off, and only the attempt cap marks it failed', async () => {
    const me = person(); const c = `stxn_backoff_${me.id}`;
    ledger.fail = 10_000;
    await h.deliver(payment(me, c));
    const w = worker();
    for (let n = 2; n <= 12; n++) {
      await makeDue(me.id);
      await w.drain();
      const r = (await row(c))!;
      expect(r.attempts).toBe(n - 1);
    }
    // attempts so far: the claims above (the inline attempt is not a claim)
    const [r0] = await qsql<{ attempts: number; status: string; wait: number }[]>`select attempts, status, extract(epoch from next_attempt_at - now())::int as wait from bot.pending_payments where user_id = ${me.id}`;
    const { attempts, status, wait } = r0!;
    expect(attempts).toBe(11);
    expect(status).toBe('pending');
    expect(wait).toBeGreaterThan(3590);   // attempt 11: 5 s * 2^10 is past the cap, so it waits exactly the cap (1 h), it does not hammer
    expect(wait).toBeLessThanOrEqual(3600);
    await makeDue(me.id); await w.drain();
    expect(await row(c)).toMatchObject({ status: 'failed', attempts: 12, last_error: 'Error' });
    await makeDue(me.id); ledger.calls = 0; await w.drain();
    expect(ledger.calls).toBe(0);   // failed items are never sent again by themselves
    expect(await balance(me.id)).toBe(0);
  }, 60_000);
  it('the owner is told once about a permanently failed item, and again after a failed alert, never after a successful one', async () => {
    const me = person(); const c = `stxn_alert_${me.id}`;
    ledger.fail = 10_000;
    await h.deliver(payment(me, c));
    await qsql`update bot.pending_payments set attempts = 11 where user_id = ${me.id}`;
    await makeDue(me.id);
    const alert = vi.fn<(i: QueuedPayment) => Promise<void>>().mockRejectedValueOnce(new Error('telegram down')).mockResolvedValue(undefined);
    const w = worker(alert);
    await w.drain();
    expect((await row(c))?.status).toBe('failed');
    expect(alert).toHaveBeenCalledTimes(1);
    await w.drain();   // the first alert failed: tried again
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls[1]![0]).toMatchObject({ key: `paid:${c}`, userId: me.id, input: { telegramChargeId: c, totalAmount: PACK.stars } });
    await w.drain();
    expect(alert).toHaveBeenCalledTimes(2);
  });
  it('an unreadable stored payload is retried like any failure and never reaches the ledger', async () => {
    const me = person(); const c = `stxn_bad_${me.id}`;
    await qsql`select bot.payment_enqueue(${`paid:${c}`}, 'paid', ${me.id}, '{"nope":1}'::jsonb, 0)`;
    ledger.calls = 0;
    await worker().drain();
    expect(ledger.calls).toBe(0);
    expect(await row(c)).toMatchObject({ status: 'pending', attempts: 1, last_error: 'Error' });
  });
});

describe('crash and restart', () => {
  it('a payment stored by a process that died before calling the ledger is credited by the next process', async () => {
    const me = person(); const c = `stxn_crash1_${me.id}`;
    const input: PaidInput = { userId: me.id, telegramChargeId: c, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: PACK.id, userId: me.id }), totalAmount: PACK.stars };
    await queue.enqueuePaid(input, 0);   // the old process stops right here
    const fresh = connect();   // the new process: new connection, new queue object, new worker
    try {
      expect(await createPayWorker({ queue: pgPayQueue(fresh), ledger }).drain()).toBe(1);
    } finally { await fresh.end(); }
    expect(await balance(me.id)).toBe(PACK.points);
    expect((await row(c))?.status).toBe('done');
  });
  it('a payment whose worker died in the middle of the ledger call is taken again after the lease and credited once', async () => {
    const me = person(); const c = `stxn_crash2_${me.id}`;
    const input: PaidInput = { userId: me.id, telegramChargeId: c, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: PACK.id, userId: me.id }), totalAmount: PACK.stars };
    await queue.enqueuePaid(input, 0);
    // the dead worker had claimed it and the ledger had already credited it (the answer never came back)
    expect((await queue.claim(10)).some((x) => x.key === `paid:${c}`)).toBe(true);
    await realLedger.paid(input);
    expect(await worker().drain()).toBe(0);   // still leased: nobody touches it
    await makeDue(me.id);
    expect(await worker().drain()).toBe(1);   // lease over: sent again, the ledger says duplicate
    expect(await balance(me.id)).toBe(PACK.points);
    expect((await row(c))?.status).toBe('done');
  });
});

describe('duplicate delivery', () => {
  it('the same charge in a second update (new update_id) stays one row and is credited once (the ledger call is idempotent)', async () => {
    const me = person(); const c = `stxn_dup_${me.id}`;
    await h.deliver(payment(me, c));
    await h.deliver(payment(me, c));
    expect(ledger.calls).toBe(2);
    expect(await qsql`select 1 from bot.pending_payments where user_id = ${me.id}`).toHaveLength(1);
    expect(await balance(me.id)).toBe(PACK.points);
  });
  it('the same update twice is dropped by the webhook and does not touch the queue', async () => {
    const me = person(); const c = `stxn_dup2_${me.id}`; const u = payment(me, c);
    await h.deliver(u); await h.deliver(u);
    expect(ledger.calls).toBe(1);
    expect(await balance(me.id)).toBe(PACK.points);
  });
  it('the inline attempt and the worker racing on one payment credit it once', async () => {
    const me = person(); const c = `stxn_race_${me.id}`;
    ledger.fail = 1;   // the inline call fails, the worker gets it
    await h.deliver(payment(me, c));
    await makeDue(me.id);
    await Promise.all([worker().drain(), realLedger.paid({ userId: me.id, telegramChargeId: c, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: PACK.id, userId: me.id }), totalAmount: PACK.stars })]);
    expect(await balance(me.id)).toBe(PACK.points);
  });
  it('two workers over one table never take the same item', async () => {
    const me = person();
    for (let n = 0; n < 6; n++) await queue.enqueuePaid({ userId: me.id, telegramChargeId: `stxn_two_${me.id}_${n}`, invoicePayload: 'x', totalAmount: 1 }, 0);
    const other = connect();
    try {
      const [a, b] = await Promise.all([queue.claim(3), pgPayQueue(other).claim(3)]);
      const keys = [...a, ...b].filter((x) => x.userId === me.id).map((x) => x.key);
      expect(new Set(keys).size).toBe(keys.length);
    } finally { await other.end(); }
  });
});

describe('pre_checkout_query', () => {
  it('a ledger failure is refused to the user, recorded as expired and never retried', async () => {
    const me = person(); const qid = `pcq_${me.id}`;
    ledger.fail = 1;
    await h.deliver({ update_id: uid(), pre_checkout_query: { id: qid, from: me, currency: 'XTR', total_amount: PACK.stars, invoice_payload: '{}' } });
    expect(h.tg.preCheckout.at(-1)).toMatchObject({ id: qid, ok: false });
    const r = (await qsql<{ status: string; kind: string }[]>`select status, kind from bot.pending_payments where key = ${`pre:${qid}`}`)[0];
    expect(r).toEqual({ status: 'expired', kind: 'pre_checkout' });
    ledger.calls = 0;
    await worker().drain();
    expect(ledger.calls).toBe(0);
    await qsql`delete from bot.pending_payments where key = ${`pre:${qid}`}`;
  });
});

describe('/health shows the queue', () => {
  it('reports pending and failed counts and the age of the oldest waiting payment', async () => {
    const me = person(); const c = `stxn_health_${me.id}`;
    ledger.fail = 99;
    await h.deliver(payment(me, c));
    const j = (await (await h.app.request('/health')).json()) as { ok: boolean; db: string; paymentQueue: { pending: number; failed: number; oldestPendingSeconds: number | null; expiredPreCheckout24h: number } };
    expect(j).toMatchObject({ ok: true, db: 'up' });
    expect(j.paymentQueue.pending).toBeGreaterThanOrEqual(1);
    expect(j.paymentQueue.oldestPendingSeconds).toBeGreaterThanOrEqual(0);
    expect(j.paymentQueue.failed).toBeGreaterThanOrEqual(0);
  });
});

describe('load-test (synthetic) people never reach the ledger or the owner alerts, and never count in /health', () => {
  const synth = () => { const id = LOAD_TEST_MIN_USER_ID + uid(); mine.add(id); return id; };
  it('the retry worker does not call the ledger for a synthetic row and leaves it unfinished', async () => {
    const id = synth(); const c = `synth_retry_${id}`;
    await queue.enqueuePaid({ userId: id, telegramChargeId: c, invoicePayload: 'x', totalAmount: 1 }, 0);
    expect(await worker().drain()).toBe(0);
    expect(ledger.calls).toBe(0);
    expect((await row(c))?.status).not.toBe('done');
  });
  it('a failed synthetic row raises no owner alert and stays unalerted', async () => {
    const id = synth(); const c = `synth_alert_${id}`;
    await queue.enqueuePaid({ userId: id, telegramChargeId: c, invoicePayload: 'x', totalAmount: 1 }, 0);
    await qsql`update bot.pending_payments set status = 'failed' where key = ${`paid:${c}`}`;
    const alert = vi.fn(async () => {});
    await worker(alert).drain();
    expect(alert).not.toHaveBeenCalledWith(expect.objectContaining({ userId: id }));
    expect((await qsql<{ alerted_at: Date | null }[]>`select alerted_at from bot.pending_payments where key = ${`paid:${c}`}`)[0]?.alerted_at).toBeNull();
  });
  it('/health counts (stats) ignore synthetic rows and still count real ones', async () => {
    const before = await queue.stats();
    const sid = synth(); await queue.enqueuePaid({ userId: sid, telegramChargeId: `synth_stat_${sid}`, invoicePayload: 'x', totalAmount: 1 }, 0);
    expect(await queue.stats()).toEqual(before);
    const me = person(); await queue.enqueuePaid({ userId: me.id, telegramChargeId: `real_stat_${me.id}`, invoicePayload: 'x', totalAmount: 1 }, 0);
    expect((await queue.stats()).pending).toBe(before.pending + 1);
  });
});

describe('memoryPayQueue (tests and a bot without a database)', () => {
  const input = (n: number): PaidInput => ({ userId: 1, telegramChargeId: `m${n}`, invoicePayload: 'x', totalAmount: 1 });
  it('dedupes, leases, backs off, fails at the cap and alerts once', async () => {
    let now = 1_000_000; const q = memoryPayQueue(() => now);
    expect(await q.enqueuePaid(input(1), 0)).toBe(true);
    expect(await q.enqueuePaid(input(1), 0)).toBe(false);
    expect((await q.claim(5)).map((x) => x.attempts)).toEqual([1]);
    expect(await q.claim(5)).toEqual([]);   // leased
    now += BACKOFF.leaseSeconds * 1000 + 1;
    expect((await q.claim(5)).map((x) => x.attempts)).toEqual([2]);
    for (let n = 2; n < BACKOFF.maxAttempts; n++) { expect(await q.retry('paid:m1', 'E')).toBe('pending'); now += BACKOFF.capSeconds * 1000 + 1; await q.claim(5); }
    expect(await q.retry('paid:m1', 'E')).toBe('failed');
    expect(await q.claim(5)).toEqual([]);
    expect((await q.unalerted(5)).map((x) => x.key)).toEqual(['paid:m1']);
    await q.alerted('paid:m1');
    expect(await q.unalerted(5)).toEqual([]);
    await q.notePreCheckout('q', { userId: 1, invoicePayload: 'x', totalAmount: 1, currency: 'XTR' });
    expect(await q.stats()).toEqual({ pending: 0, failed: 1, oldestPendingSeconds: null, expiredPreCheckout24h: 1 });
    expect(await q.enqueuePaid(input(2), 0)).toBe(true);
    await q.claim(5); await q.done('paid:m2');
    expect(await q.retry('paid:m2', 'E')).toBeNull();
  });
});
