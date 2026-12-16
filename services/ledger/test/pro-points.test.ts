// ARCHA.62 B3: 30 days of Pro for 60 points, one-off. The spend goes through the ledger like every other spend; Pro is extended like a Stars period.
import { afterAll, describe, expect, it } from 'vitest';
import { PRO_POINTS } from '@archajon/shared';
import { admin, balanceOf, call, count, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });

const credit = (u: number, n: number) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: `seed-${u}-${n}` });
const buy = (u: number, key: string) => post('/v1/spend', { userId: u, itemId: PRO_POINTS.id, idempotencyKey: key });
const sub = async (u: number) => (await admin`select status, telegram_charge_id, extract(epoch from current_period_end - now())::float as left_s from ledger.subscriptions where user_id = ${u}`)[0];
const DAY = 86_400;

describe('Pro for points', () => {
  it('charges 60 points under spend_pro, starts 30 days of Pro with no auto-renew, gives the standard designs and logs the start', async () => {
    const u = uid(); await credit(u, 100);
    const r = await buy(u, `pro-${u}-1`);
    expect(r.json).toMatchObject({ charged: 60, balance: 40, duplicate: false });
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and reason = 'spend_pro' and delta = -60`)).toBe(1);
    const s = (await sub(u))!;
    expect(s.status).toBe('cancelled');                                        // no Telegram renewal exists
    expect(s.left_s).toBeGreaterThan(30 * DAY - 60); expect(s.left_s).toBeLessThanOrEqual(30 * DAY);
    expect(s.telegram_charge_id).toBe(`points:pro-${u}-1`);
    expect(await count(sql`select count(*) n from ledger.entitlements where user_id = ${u} and source = 'subscription'`)).toBe(2);
    expect(await count(sql`select count(*) n from ledger.subscription_events where user_id = ${u} and kind = 'started'`)).toBe(1);
    expect((await call('GET', `/v1/entitlements/${u}`)).json).toMatchObject({ pro: { active: true, renews: false } });
  });

  it('a replay of the same key charges nothing more and adds no days', async () => {
    const u = uid(); await credit(u, 200);
    await buy(u, `pro-${u}-1`);
    const before = (await sub(u))!.left_s;
    expect((await buy(u, `pro-${u}-1`)).json).toMatchObject({ charged: 60, balance: 140, duplicate: true });
    expect(await balanceOf(u)).toBe(140);
    expect(Math.abs((await sub(u))!.left_s - before)).toBeLessThan(5);
  });

  it('buying again while Pro lasts EXTENDS from the current end (60 days), and a lapsed Pro restarts from now', async () => {
    const u = uid(); await credit(u, 200);
    await buy(u, `pro-${u}-1`); await buy(u, `pro-${u}-2`);
    const twice = (await sub(u))!;
    expect(twice.left_s).toBeGreaterThan(60 * DAY - 60);
    expect(await count(sql`select count(*) n from ledger.subscription_events where user_id = ${u} and kind = 'renewed'`)).toBe(1);
    await admin`update ledger.subscriptions set current_period_end = now() - interval '2 days', status = 'expired' where user_id = ${u}`;
    await buy(u, `pro-${u}-3`);
    const again = (await sub(u))!;
    expect(again.left_s).toBeGreaterThan(30 * DAY - 60); expect(again.left_s).toBeLessThanOrEqual(30 * DAY);
    expect(again.status).toBe('cancelled');
  });

  it('too few points -> INSUFFICIENT_POINTS and Pro is not granted', async () => {
    const u = uid(); await credit(u, 59);
    expect((await buy(u, `pro-${u}-1`)).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    expect(await sub(u)).toBeUndefined();
    expect(await balanceOf(u)).toBe(59);
  });

  it('an active Stars subscription is not touched: 409 PRO_SUBSCRIPTION_ACTIVE, nothing charged', async () => {
    const u = uid(); await credit(u, 100);
    await admin`insert into ledger.subscriptions(user_id, plan, telegram_charge_id, current_period_end, status) values (${u}, 'pro', ${`tg-${u}`}, now() + interval '10 days', 'active')`;
    const r = await buy(u, `pro-${u}-1`);
    expect([r.status, r.json]).toEqual([409, { error: 'PRO_SUBSCRIPTION_ACTIVE' }]);
    expect(await balanceOf(u)).toBe(100);
    expect((await sub(u))!.telegram_charge_id).toBe(`tg-${u}`);
    // a Stars subscription that was switched off (cancelled) may be extended with points
    await admin`update ledger.subscriptions set status = 'cancelled' where user_id = ${u}`;
    expect((await buy(u, `pro-${u}-2`)).json).toMatchObject({ charged: 60 });
    expect((await sub(u))!.left_s).toBeGreaterThan(40 * DAY - 60);
  });

  it('the spend is not refundable: the days of Pro already given are not taken back', async () => {
    const u = uid(); await credit(u, 100);
    await buy(u, `pro-${u}-1`);
    const r = await post('/v1/spend/refund', { userId: u, idempotencyKey: `pro-${u}-1` });
    expect([r.status, r.json]).toEqual([409, { error: 'NOT_REFUNDABLE' }]);
    expect(await balanceOf(u)).toBe(40);
  });

  it('parallel buys with the same key charge once; 10 parallel buys with different keys from 600 points charge 10 times and never go negative', async () => {
    const u = uid(); await credit(u, 600);
    await Promise.all(Array.from({ length: 8 }, () => buy(u, `pro-${u}-same`)));
    expect(await balanceOf(u)).toBe(540);
    await Promise.all(Array.from({ length: 10 }, (_, i) => buy(u, `pro-${u}-p${i}`)));
    expect(await balanceOf(u)).toBe(0);
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and reason = 'spend_pro'`)).toBe(10);
    expect((await sub(u))!.left_s).toBeGreaterThan(300 * DAY - 60);
  });
});

describe('marathon_invites prize reason', () => {
  it('is credited by the worker path (/v1/entries), is credit-only, and has its own daily limit apart from daily_marathon', async () => {
    const u = uid();
    const credit50 = (reason: string, k: string) => post('/v1/entries', { userId: u, delta: 50, reason, idempotencyKey: k });
    expect((await credit50('daily_marathon', `m-${u}-1`)).status).toBe(200);
    expect((await credit50('marathon_invites', `m-${u}-2`)).json).toMatchObject({ balance: 100 });   // both prizes of one day are paid
    expect((await credit50('marathon_invites', `m-${u}-3`)).json).toEqual({ error: 'EARN_LIMIT' });   // but not twice the same marathon
    expect((await post('/v1/entries', { userId: u, delta: -1, reason: 'marathon_invites', idempotencyKey: `m-${u}-4` })).json).toEqual({ error: 'CREDIT_ONLY_REASON' });
  });
});
