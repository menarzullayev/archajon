import { afterAll, describe, expect, it } from 'vitest';
import { admin, call, count, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
const pay = (u: number, charge: string) => post('/v1/stars/paid', { userId: u, telegramChargeId: charge, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u }), totalAmount: 19 });

describe('refund leaves a trace and tells the user', () => {
  it('one payment.refunded event and one audit row, none for a repeated refund', async () => {
    const u = uid(); await pay(u, `ch-${u}-rf`);
    await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-rf` });
    await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-rf` });
    expect(await count(sql`select count(*) n from ledger.outbox where topic = 'payment.refunded.v1' and payload->>'chargeId' = ${`ch-${u}-rf`}`)).toBe(1);
    const [a] = await sql`select details from ledger.audit_log where action = 'refund' and target_id = ${`ch-${u}-rf`}`;
    expect(a!.details).toMatchObject({ userId: u, kind: 'points_pack', stars: 19, clawedBack: 5, shortfall: 0 });
    expect(await count(sql`select count(*) n from ledger.audit_log where action = 'refund' and target_id = ${`ch-${u}-rf`}`)).toBe(1);
  });
  it('a compensating spend refund is audited once', async () => {
    const u = uid(); await post('/v1/entries', { userId: u, delta: 10, reason: 'admin_adjust', idempotencyKey: `seed-${u}-sr` });
    await post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `job-${u}-sr` });
    await post('/v1/spend/refund', { userId: u, idempotencyKey: `job-${u}-sr` });
    await post('/v1/spend/refund', { userId: u, idempotencyKey: `job-${u}-sr` });
    expect(await count(sql`select count(*) n from ledger.audit_log where action = 'spend_refund' and target_id = ${String(u)}`)).toBe(1);
  });
});

describe('fraud flag review (D4: a person decides, nothing is blocked automatically)', () => {
  const flag = async (u: number) => (await admin`insert into ledger.fraud_flags(user_id, kind, score, details) values (${u}, 'velocity', 77, '{"earn_entries_1h":40}') returning id`)[0]!.id as string;
  it('lists open flags by score and records who decided what', async () => {
    const u = uid(); const id = await flag(u);
    const list = await call('GET', '/v1/fraud-flags');
    expect(list.json.flags.find((f: { id: number }) => f.id === Number(id))).toMatchObject({ userId: u, kind: 'velocity', score: 77, status: 'open' });
    expect((await post(`/v1/fraud-flags/${id}/review`, { reviewedBy: 1, status: 'confirmed' })).json).toEqual({ reviewed: true, status: 'confirmed' });
    expect((await sql`select status, reviewed_by from ledger.fraud_flags where id = ${id}`)[0]).toMatchObject({ status: 'confirmed', reviewed_by: '1' });
    expect(await count(sql`select count(*) n from ledger.audit_log where action = 'fraud_review' and target_id = ${String(u)}`)).toBe(1);
    expect((await post(`/v1/fraud-flags/${id}/review`, { reviewedBy: 1, status: 'dismissed' })).json).toEqual({ error: 'FLAG_NOT_OPEN' });   // decided once
    expect((await call('GET', '/v1/fraud-flags?status=confirmed')).json.flags.some((f: { id: number }) => f.id === Number(id))).toBe(true);
  });
  it('bad input is 400; a flag does not touch the user\'s points', async () => {
    const u = uid(); await post('/v1/entries', { userId: u, delta: 5, reason: 'admin_adjust', idempotencyKey: `seed-${u}-fr` });
    const id = await flag(u);
    expect((await call('GET', '/v1/fraud-flags?status=weird')).status).toBe(400);
    expect((await post(`/v1/fraud-flags/${id}/review`, { reviewedBy: 1, status: 'open' })).status).toBe(400);
    expect((await post(`/v1/fraud-flags/${id}/review`, { reviewedBy: 1, status: 'confirmed', extra: 1 })).status).toBe(400);
    expect((await call('GET', `/v1/balance/${u}`)).json.balance).toBe(5);
  });
});

describe('policy and audit of POST /v1/entries', () => {
  it('a manual correction (admin_adjust) leaves exactly one audit row; a replay adds none', async () => {
    const u = uid(); const b = { userId: u, delta: 4, reason: 'admin_adjust', idempotencyKey: `adm-${u}-aud1` };
    await post('/v1/entries', b); await post('/v1/entries', b);
    expect(await count(sql`select count(*) n from ledger.audit_log where action = 'admin_adjust' and target_id = ${String(u)}`)).toBe(1);
  });
  it('credit-only reasons cannot take points away', async () => {
    const u = uid();
    await post('/v1/entries', { userId: u, delta: 5, reason: 'admin_adjust', idempotencyKey: `co-${u}-seed` });
    for (const reason of ['daily_marathon', 'achievement', 'signup_bonus']) {
      expect((await post('/v1/entries', { userId: u, delta: -1, reason, idempotencyKey: `co-${u}-${reason}` })).json).toEqual({ error: 'CREDIT_ONLY_REASON' });
    }
  });
  it('the daily earning limit: achievement pays at most 5 per event and 20 per day', async () => {
    const u = uid();
    expect((await post('/v1/entries', { userId: u, delta: 6, reason: 'achievement', idempotencyKey: `el-${u}-big1` })).status).toBe(429);
    for (let i = 0; i < 4; i++) expect((await post('/v1/entries', { userId: u, delta: 5, reason: 'achievement', idempotencyKey: `el-${u}-ok${i}` })).status).toBe(200);
    expect((await post('/v1/entries', { userId: u, delta: 1, reason: 'achievement', idempotencyKey: `el-${u}-over` })).json).toEqual({ error: 'EARN_LIMIT' });
  });
});
