import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { admin, balanceOf, call, count, post, sql, tg, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(() => { tg.fail = false; tg.calls.length = 0; });

const pack = (u: number, charge: string) => post('/v1/stars/paid', { userId: u, telegramChargeId: charge, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u }), totalAmount: 19 });
const ask = (u: number, charge: string, reason?: string) => post('/v1/refund-requests', { userId: u, telegramChargeId: charge, ...(reason ? { reason } : {}) });
const decide = (id: number, decision: 'approve' | 'reject', by = 7) => post(`/v1/refund-requests/${id}/decision`, { decidedBy: by, decision });
const statusOf = async (id: number) => (await sql`select status from ledger.refund_requests where id = ${id}`)[0]!.status as string;
async function paid(): Promise<{ u: number; ch: string }> { const u = uid(); const ch = `rq-${u}`; await pack(u, ch); return { u, ch }; }

describe('asking for a refund (D7)', () => {
  it('an unspent pack inside the window can be requested, once', async () => {
    const { u, ch } = await paid();
    const r = await ask(u, ch, 'bosildi xato');
    expect(r.status).toBe(201); expect(r.json.status).toBe('requested');
    expect((await sql`select reason, user_id from ledger.refund_requests where id = ${r.json.id}`)[0]).toMatchObject({ reason: 'bosildi xato', user_id: String(u) });
    const again = await ask(u, ch);
    expect(again.status).toBe(409); expect(again.json).toEqual({ error: 'ALREADY_REQUESTED', id: r.json.id });
    expect(await balanceOf(u)).toBe(5);   // asking changes nothing
  });
  it("somebody else's payment, an unknown payment and a bad body look the same or are rejected", async () => {
    const { u, ch } = await paid();
    expect((await ask(u + 1000, ch)).json).toEqual({ error: 'PAYMENT_NOT_FOUND' });
    expect((await ask(u, 'no-such')).status).toBe(404);
    expect((await post('/v1/refund-requests', { userId: u, telegramChargeId: ch, reason: 'x'.repeat(501) })).status).toBe(400);
    expect((await post('/v1/refund-requests', { userId: u, telegramChargeId: ch, extra: 1 })).status).toBe(400);
  });
  it('points that were spent after the purchase make it unrefundable', async () => {
    const { u, ch } = await paid();
    await post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `s-${u}` });
    expect((await ask(u, ch)).json).toEqual({ error: 'POINTS_USED' });
  });
  it('the window is 7 days; a payment of another kind or already refunded is not refundable', async () => {
    const old = await paid();
    await admin`update ledger.stars_payments set created_at = now() - interval '7 days 1 minute' where telegram_charge_id = ${old.ch}`;
    expect((await ask(old.u, old.ch)).json).toEqual({ error: 'REFUND_WINDOW_CLOSED' });
    const edge = await paid();
    await admin`update ledger.stars_payments set created_at = now() - interval '6 days 23 hours' where telegram_charge_id = ${edge.ch}`;
    expect((await ask(edge.u, edge.ch)).status).toBe(201);
    const sub = uid();
    await post('/v1/stars/paid', { userId: sub, telegramChargeId: `sub-${sub}`, invoicePayload: JSON.stringify({ v: 1, kind: 'subscription', itemId: 'pro', userId: sub }), totalAmount: 59, isRecurring: false });
    expect((await ask(sub, `sub-${sub}`)).json).toEqual({ error: 'NOT_REFUNDABLE' });
    const done = await paid(); await post('/v1/stars/refund', { telegramChargeId: done.ch });
    expect((await ask(done.u, done.ch)).json).toEqual({ error: 'NOT_REFUNDABLE' });
  });
});

describe('W1-4: the refund picker names payments by id; the charge id stays in the ledger', () => {
  const payIdOf = async (ch: string) => Number((await sql`select id from ledger.stars_payments where telegram_charge_id = ${ch}`)[0]!.id);
  const list = (u: number, qs = '') => call('GET', `/v1/payments/${u}${qs}`);
  it('lists the own paid, not refunded points packs newest first with points and the open-request flag; pages with the cursor; no charge id', async () => {
    const u = uid(); const c1 = `pl-a-${u}`, c2 = `pl-b-${u}`, c3 = `pl-c-${u}`;
    for (const c of [c1, c2, c3]) await pack(u, c);
    await ask(u, c3);                                                            // open request: listed, flagged
    await post('/v1/stars/refund', { telegramChargeId: c1 });                  // refunded: not listed
    await post('/v1/stars/paid', { userId: u, telegramChargeId: `pl-sub-${u}`, invoicePayload: JSON.stringify({ v: 1, kind: 'subscription', itemId: 'pro', userId: u }), totalAmount: 59, isRecurring: false });   // not a pack: not listed
    const r = await list(u);
    expect(r.status).toBe(200);
    expect(r.json.payments.map((p: { id: number; points: number; stars: number; requested: boolean }) => [p.id, p.points, p.stars, p.requested])).toEqual([[await payIdOf(c3), 5, 19, true], [await payIdOf(c2), 5, 19, false]]);
    expect(JSON.stringify(r.json)).not.toContain('pl-');
    const p1 = await list(u, '?limit=1');
    expect([p1.json.payments.length, p1.json.nextCursor]).toEqual([1, await payIdOf(c3)]);
    expect((await list(u, `?limit=1&cursor=${p1.json.nextCursor}`)).json).toMatchObject({ payments: [{ id: await payIdOf(c2) }], nextCursor: null });
  });
  it('shows nobody else\'s payments; bad ids and queries are 400', async () => {
    const { u } = await paid(); const other = await paid();
    expect((await list(u)).json.payments.map((p: { id: number }) => p.id)).not.toContain(await payIdOf(other.ch));
    expect((await list(u + 100000)).json.payments).toEqual([]);
    for (const path of ['/v1/payments/0', '/v1/payments/x', `/v1/payments/${u}?limit=0`, `/v1/payments/${u}?limit=51`, `/v1/payments/${u}?cursor=0`]) expect((await call('GET', path)).status, path).toBe(400);
  });
  it('a refund request by payment id works for the owner, is PAYMENT_NOT_FOUND for another user, and exactly one of the two references is required', async () => {
    const { u, ch } = await paid(); const id = await payIdOf(ch);
    expect((await post('/v1/refund-requests', { userId: u + 1000, paymentId: id })).json).toEqual({ error: 'PAYMENT_NOT_FOUND' });
    expect((await post('/v1/refund-requests', { userId: u, paymentId: id + 100000 })).status).toBe(404);
    for (const b of [{ userId: u }, { userId: u, paymentId: id, telegramChargeId: ch }, { userId: u, paymentId: 0 }]) expect((await post('/v1/refund-requests', b)).status, JSON.stringify(b)).toBe(400);
    const r = await post('/v1/refund-requests', { userId: u, paymentId: id, reason: 'xato' });
    expect([r.status, r.json.status]).toEqual([201, 'requested']);
    expect((await sql`select charge_id from ledger.refund_requests where id = ${r.json.id}`)[0]!.charge_id).toBe(ch);
    expect((await post('/v1/refund-requests', { userId: u, paymentId: id })).json).toEqual({ error: 'ALREADY_REQUESTED', id: r.json.id });
  });
});

describe('the admin decides', () => {
  it('approve: refund_pending -> Telegram refund -> refunded; points come back out of the account; the user is told', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    const r = await decide(id, 'approve');
    expect(r.status).toBe(200); expect(r.json).toMatchObject({ status: 'refunded', refunded: true, clawedBack: 5, shortfall: 0, balance: 0 });
    expect(tg.calls).toEqual([[u, ch]]);
    expect((await sql`select status, decided_by from ledger.refund_requests where id = ${id}`)[0]).toMatchObject({ status: 'refunded', decided_by: '7' });
    expect(await count(sql`select count(*) n from ledger.audit_log where action = 'refund_approve' and target_id = ${ch}`)).toBe(1);
    expect(await count(sql`select count(*) n from ledger.outbox where topic = 'payment.refunded.v1' and payload->>'chargeId' = ${ch}`)).toBe(1);
  });
  it('reject: nothing is refunded, the decision and the notice are recorded, a new request is possible', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    expect((await decide(id, 'reject', 9)).json).toEqual({ id, status: 'rejected' });
    expect(tg.calls).toHaveLength(0); expect(await balanceOf(u)).toBe(5);
    expect(await count(sql`select count(*) n from ledger.outbox where topic = 'refund.rejected.v1' and payload->>'chargeId' = ${ch}`)).toBe(1);
    expect((await decide(id, 'approve')).json).toEqual({ error: 'NOT_PENDING', status: 'rejected' });   // a decision is final
    expect((await ask(u, ch)).status).toBe(201);
  });
  it('points spent between the request and the approval stop the approval (the request stays open)', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    await post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `s2-${u}` });
    expect((await decide(id, 'approve')).json).toEqual({ error: 'POINTS_USED' });
    expect(await statusOf(id)).toBe('requested'); expect(tg.calls).toHaveLength(0);
  });
  it('Telegram failing marks the request failed, takes no points, and the user may ask again', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    tg.fail = true;
    const r = await decide(id, 'approve');
    expect(r.status).toBe(502); expect(r.json).toEqual({ id, status: 'failed', error: 'TELEGRAM_REFUND_FAILED' });
    expect(await balanceOf(u)).toBe(5);
    expect((await sql`select status from ledger.stars_payments where telegram_charge_id = ${ch}`)[0]!.status).toBe('paid');
    tg.fail = false;
    expect((await ask(u, ch)).status).toBe(201);
  });
  it('a request left in refund_pending (crash) is finished by approving again, without a second Telegram call after success', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    await admin`update ledger.refund_requests set status = 'refund_pending', decided_by = 7, decided_at = now() where id = ${id}`;
    expect((await decide(id, 'approve')).json).toMatchObject({ status: 'refunded', clawedBack: 5 });
    expect((await decide(id, 'approve')).json).toEqual({ error: 'NOT_PENDING', status: 'refunded' });
    expect(tg.calls).toHaveLength(1);
  });
  it('RACE: ten parallel approvals reach Telegram once and take the points once', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    const rs = await Promise.all(Array.from({ length: 10 }, () => decide(id, 'approve')));
    // a caller that arrives while the refund runs resumes it and gets the same idempotent 200; one that arrives after it finished gets
    // 409 NOT_PENDING (refunded). Which of the two a given caller sees depends on timing; only one of them did the work either way.
    expect(rs.every((r) => (r.status === 200 && r.json.status === 'refunded') || (r.status === 409 && r.json.error === 'NOT_PENDING' && r.json.status === 'refunded'))).toBe(true);
    expect(rs.filter((r) => r.status === 200 && r.json.alreadyRefunded === false)).toHaveLength(1);
    expect(tg.calls).toHaveLength(1); expect(await balanceOf(u)).toBe(0);
    expect(await count(sql`select count(*) n from ledger.entries where idempotency_key = ${`refund:${ch}`}`)).toBe(1);
  });
  it('RACE: approve and reject at once leave exactly one outcome', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    const [a, b] = await Promise.all([decide(id, 'approve'), decide(id, 'reject')]);
    const final = await statusOf(id);
    expect(['refunded', 'rejected']).toContain(final);
    // one decision won (200); the other lost and says NOT_PENDING (409) whatever state it saw: its body may carry the winner's status too,
    // so the winner is told apart by the HTTP status, not by the body status
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const [won, lost] = a.status === 200 ? [a, b] : [b, a];
    expect(won.json.status).toBe(final);
    expect(lost.json.error).toBe('NOT_PENDING');
    expect(tg.calls).toHaveLength(final === 'refunded' ? 1 : 0);
  });
  it('RACE: asking ten times at once makes one request', async () => {
    const { u, ch } = await paid();
    const rs = await Promise.all(Array.from({ length: 10 }, () => ask(u, ch)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await count(sql`select count(*) n from ledger.refund_requests where charge_id = ${ch}`)).toBe(1);
  });
  it('lists by status, rejects an unknown status and an unknown request', async () => {
    const { u, ch } = await paid(); const { json: { id } } = await ask(u, ch);
    expect((await call('GET', '/v1/refund-requests')).json.requests.find((r: { id: number }) => r.id === id)).toMatchObject({ telegramChargeId: ch, userId: u, status: 'requested' });
    expect((await call('GET', '/v1/refund-requests?status=weird')).status).toBe(400);
    expect((await decide(99_999_999, 'approve')).status).toBe(404);
    expect((await post(`/v1/refund-requests/${id}/decision`, { decidedBy: 7, decision: 'maybe' })).status).toBe(400);
  });
});
