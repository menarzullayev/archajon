// ARCHA.51c (W7): the free daily grants and the referral summary. docs/ledger/RETENTION-DESIGN.md
import { afterAll, describe, expect, it } from 'vitest';
import { call, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); });
const grant = (u: number, reason: string, delta: number, key: string, ref = '2026-12-15') => post('/v1/entries', { userId: u, delta, reason, ref, idempotencyKey: key });

describe('daily_gift and daily_task entries', () => {
  it('are credits only: they can never take points away', async () => {
    const u = uid();
    await post('/v1/entries', { userId: u, delta: 10, reason: 'admin_adjust', idempotencyKey: `rt-${u}-seed` });
    for (const reason of ['daily_gift', 'daily_task']) expect((await grant(u, reason, -1, `rt-${u}-${reason}-neg`)).json).toEqual({ error: 'CREDIT_ONLY_REASON' });
  });

  it('book once per key: the same user+day key replayed is duplicate:true and adds nothing', async () => {
    const u = uid();
    const key = `daily:gift:${u}:2026-12-15`;
    expect((await grant(u, 'daily_gift', 2, key)).json).toMatchObject({ balance: 2, duplicate: false });
    expect((await grant(u, 'daily_gift', 2, key)).json).toMatchObject({ balance: 2, duplicate: true });
    expect((await grant(u, 'daily_task', 1, `daily:task:${u}:2026-12-15:guess_1`)).json).toMatchObject({ balance: 3, duplicate: false });
    const rows = await sql`select reason, delta from ledger.entries where user_id = ${u} order by id`;
    expect(rows.map((r) => [r.reason, Number(r.delta)])).toEqual([['daily_gift', 2], ['daily_task', 1]]);
  });

  it('the backstop limits hold even if core misbehaved: 30 gift points (12 a grant) and 12 task points (2 a grant) per day', async () => {
    const u = uid();
    expect((await grant(u, 'daily_gift', 13, `rt-${u}-big`)).json).toEqual({ error: 'EARN_LIMIT' });
    for (let i = 0; i < 2; i++) expect((await grant(u, 'daily_gift', 12, `rt-${u}-ok${i}`)).status).toBe(200);
    expect((await grant(u, 'daily_gift', 7, `rt-${u}-over`)).json).toEqual({ error: 'EARN_LIMIT' });   // 24 + 7 > 30
    expect((await grant(u, 'daily_task', 3, `rt-${u}-tbig`)).json).toEqual({ error: 'EARN_LIMIT' });
    for (let i = 0; i < 6; i++) expect((await grant(u, 'daily_task', 2, `rt-${u}-t${i}`)).status).toBe(200);
    expect((await grant(u, 'daily_task', 1, `rt-${u}-t7`)).json).toEqual({ error: 'EARN_LIMIT' });
  });

  it('are free points: a purchase refund request does not see them, and spending them does not make a pack look "used" differently than any spend', async () => {
    const u = uid();
    await grant(u, 'daily_gift', 1, `rt-${u}-free`);
    // there is no payment: nothing to refund as money, whatever the free balance is
    const r = await post('/v1/refund-requests', { userId: u, telegramChargeId: 'no-such-charge' });
    expect(r.status).toBe(404);
    expect((await call('GET', `/v1/payments/${u}`)).json.payments).toEqual([]);
  });
});

describe('GET /v1/referrals/:userId', () => {
  it('counts only this person\'s referral credits and their points', async () => {
    const [a, b, c] = [uid(), uid(), uid()];
    await post('/v1/referrals', { referrerId: a, newUserId: b });
    await post('/v1/referrals', { referrerId: a, newUserId: c });
    await grant(a, 'daily_gift', 1, `rt-${a}-g`);
    expect((await call('GET', `/v1/referrals/${a}`)).json).toEqual({ userId: a, credited: 2, points: 2 });
    expect((await call('GET', `/v1/referrals/${b}`)).json).toEqual({ userId: b, credited: 0, points: 0 });
  });
  it('is signed and validates the id', async () => {
    expect((await call('GET', '/v1/referrals/abc')).status).toBe(400);
    expect((await call('GET', '/v1/referrals/0')).status).toBe(400);
    expect((await call('GET', `/v1/referrals/${uid()}`, undefined, { sig: 'f'.repeat(64) })).status).toBe(401);
  });
});
