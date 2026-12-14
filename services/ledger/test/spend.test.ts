import { afterAll, describe, expect, it } from 'vitest';
import { admin, balanceOf, count, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });

const credit = (u: number, n: number, k = `seed-${u}-${n}`) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: k });
const spend = (u: number, itemId: string, key: string, ref?: string) => post('/v1/spend', { userId: u, itemId, idempotencyKey: key, ...(ref ? { ref } : {}) });
const refund = (u: number, key: string) => post('/v1/spend/refund', { userId: u, idempotencyKey: key });
const owns = async (u: number, item: string) => (await sql`select 1 from ledger.entitlements where user_id = ${u} and item_id = ${item}`).length > 0;

describe('POST /v1/entries policy', () => {
  it('spend, refund, transfer, promo, referral and pack reasons are not accepted here', async () => {
    const u = uid();
    for (const reason of ['spend_design', 'spend_ai_video', 'refund', 'transfer_in', 'transfer_out', 'promo_redeem', 'referral', 'purchase_pack', 'subscription_grant', 'spend_letter_unlock']) {
      const r = await post('/v1/entries', { userId: u, delta: reason.startsWith('spend') ? -1 : 1, reason, idempotencyKey: `pol-${u}-${reason}` });
      expect([r.status, r.json.error], reason).toEqual([422, 'RESERVED_REASON']);
    }
    expect(await balanceOf(u)).toBe(0);
  });
  it('credit-only reasons cannot take points away; admin_adjust can, and every adjustment is audited exactly once', async () => {
    const u = uid();
    await credit(u, 10);
    for (const reason of ['signup_bonus', 'daily_marathon', 'achievement']) {
      expect((await post('/v1/entries', { userId: u, delta: -1, reason, idempotencyKey: `neg-${u}-${reason}` })).json).toEqual({ error: 'CREDIT_ONLY_REASON' });
    }
    const body = { userId: u, delta: -4, reason: 'admin_adjust', ref: 'support ticket 77', idempotencyKey: `adj-${u}-1` };
    expect((await post('/v1/entries', body)).json).toMatchObject({ balance: 6, duplicate: false });
    expect((await post('/v1/entries', body)).json).toMatchObject({ balance: 6, duplicate: true });
    const audit = await sql`select details from ledger.audit_log where action = 'admin_adjust' and target_id = ${String(u)} order by id`;
    expect(audit).toHaveLength(2);   // the credit and the debit, the replay added nothing
    expect(audit[1]!.details).toMatchObject({ delta: -4, ref: 'support ticket 77', balance: 6 });
  });
  it('the per-event cap of an earning reason answers 429 EARN_LIMIT instead of a 500', async () => {
    const u = uid();
    const r = await post('/v1/entries', { userId: u, delta: 6, reason: 'achievement', idempotencyKey: `cap-${u}-1` });
    expect([r.status, r.json]).toEqual([429, { error: 'EARN_LIMIT' }]);
    expect((await post('/v1/entries', { userId: u, delta: 5, reason: 'achievement', idempotencyKey: `cap-${u}-2` })).status).toBe(200);
  });
});

describe('POST /v1/spend', () => {
  it('charges the catalogue price (not what the caller thinks), books the right reason, replays safely', async () => {
    const u = uid(); await credit(u, 20);
    const a = await spend(u, 'ai_image', `job-${u}-1`);
    expect(a.json).toMatchObject({ charged: 6, balance: 14, duplicate: false });
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and reason = 'spend_ai_image' and delta = -6`)).toBe(1);
    expect((await spend(u, 'ai_image', `job-${u}-1`)).json).toMatchObject({ charged: 6, balance: 14, duplicate: true });
    expect(await balanceOf(u)).toBe(14);
    expect((await spend(u, 'ai_video', `job-${u}-2`)).json).toEqual({ error: 'INSUFFICIENT_POINTS' });   // 35 points: more than the 14 left
  });
  it('a price change in the catalogue applies to the next spend; the catalogue price at that moment is what is charged', async () => {
    const u = uid(); await credit(u, 30);
    await admin`update ledger.price_catalog set valid_to = now() where item_id = 'retry' and valid_to is null`;
    await admin`insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('retry', 'point_cost', 3, null, now())`;
    try {
      expect((await spend(u, 'retry', `job-${u}-r`)).json).toMatchObject({ charged: 3, balance: 27 });
    } finally {   // put the original price back: the catalogue is shared by every test file
      await admin`update ledger.price_catalog set valid_to = now() where item_id = 'retry' and points = 3`;
      await admin`insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('retry', 'point_cost', 2, null, now() + interval '1 microsecond')`;
    }
    await new Promise((r) => setTimeout(r, 20));
    expect((await spend(u, 'retry', `job-${u}-r2`)).json).toMatchObject({ charged: 2, balance: 25 });
  });
  it('not enough points -> 409 and nothing is written, not even the log or a free greeting', async () => {
    const u = uid(); await credit(u, 5);
    expect((await spend(u, 'ai_image', `job-${u}-poor`)).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    expect(await balanceOf(u)).toBe(5);
    expect(await count(sql`select count(*) n from ledger.spend_log where user_id = ${u}`)).toBe(0);
  });
  it('unknown items are 404, items that need a reference are 422 without one, bad bodies are 400, a reused key is 409', async () => {
    const u = uid(); await credit(u, 50);
    expect((await spend(u, 'nonsense', `job-${u}-x`)).json).toEqual({ error: 'UNKNOWN_ITEM' });
    expect((await spend(u, 'design', `job-${u}-d`)).json).toEqual({ error: 'REF_REQUIRED' });
    expect((await spend(u, 'letter_unlock', `job-${u}-l`)).json).toEqual({ error: 'REF_REQUIRED' });
    expect((await post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: 'short' })).status).toBe(400);
    expect((await post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `job-${u}-p`, points: 0 })).status).toBe(400);
    expect((await spend(u, 'retry', `job-${u}-k`)).status).toBe(200);
    expect((await spend(u, 'ai_image', `job-${u}-k`)).json).toEqual({ error: 'KEY_REUSED' });
    expect((await spend(u + 1, 'retry', `job-${u}-k`)).json).toEqual({ error: 'KEY_REUSED' });
  });
  it('a design is paid once: ownership is kept, a second purchase is 409 ALREADY_OWNED and costs nothing; "all designs" is separate', async () => {
    const u = uid(); await credit(u, 40);
    expect((await spend(u, 'design', `buy-${u}-1`, 'Classic_2')).json).toMatchObject({ charged: 2, balance: 38 });
    expect(await owns(u, 'design:classic_2')).toBe(true);
    expect((await spend(u, 'design', `buy-${u}-2`, 'classic_2')).json).toEqual({ error: 'ALREADY_OWNED' });
    expect(await balanceOf(u)).toBe(38);
    expect((await spend(u, 'all_tree_designs', `buy-${u}-3`)).json).toMatchObject({ charged: 5, balance: 33 });
    expect(await owns(u, 'all_tree_designs')).toBe(true);
    expect((await spend(u, 'premium_3d_design', `buy-${u}-4`, 'snow_3d')).json).toMatchObject({ charged: 8 });
    expect(await owns(u, 'design3d:snow_3d')).toBe(true);
  });
  it('the first video greeting of a user is free (and replays stay free); the second costs 5', async () => {
    const u = uid(); await credit(u, 12);
    const a = await spend(u, 'video_greeting', `vid-${u}-1`);
    expect(a.json).toMatchObject({ charged: 0, balance: 12, duplicate: false, free: true });
    expect((await spend(u, 'video_greeting', `vid-${u}-1`)).json).toMatchObject({ charged: 0, duplicate: true, free: true });
    expect((await spend(u, 'video_greeting', `vid-${u}-2`)).json).toMatchObject({ charged: 5, balance: 7 });
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and reason = 'spend_video'`)).toBe(1);
  });
  it('every charge emits one points.changed event; a replay emits nothing', async () => {
    const u = uid(); await credit(u, 10);
    await spend(u, 'retry', `ev-${u}-1`); await spend(u, 'retry', `ev-${u}-1`);
    expect(await count(sql`select count(*) n from ledger.outbox where topic = 'points.changed.v1' and (payload->>'userId')::bigint = ${u} and payload->>'reason' = 'spend_retry'`)).toBe(1);
  });
  it('50 parallel spends of 2 points from a balance of 60 -> exactly 30 succeed, balance is exactly 0, never negative', async () => {
    const u = uid(); await credit(u, 60);
    const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => spend(u, 'retry', `par-${u}-${i}`)));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(30);
    expect(rs.filter((r) => r.status === 409 && r.json.error === 'INSUFFICIENT_POINTS')).toHaveLength(20);
    expect(await balanceOf(u)).toBe(0);
    expect(await count(sql`select count(*) n from ledger.spend_log where user_id = ${u}`)).toBe(30);
  });
  it('the same spend sent 30 times at once is charged once', async () => {
    const u = uid(); await credit(u, 20);
    const rs = await Promise.all(Array.from({ length: 30 }, () => spend(u, 'ai_image', `once-${u}`)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(rs.filter((r) => r.json.duplicate === false)).toHaveLength(1);
    expect(await balanceOf(u)).toBe(14);
  });
});

describe('POST /v1/spend/refund (compensation)', () => {
  it('gives the points back once, with the same key; a replay credits nothing more', async () => {
    const u = uid(); await credit(u, 10);
    await spend(u, 'ai_image', `job-${u}-f`);
    const a = await refund(u, `job-${u}-f`);
    expect(a.json).toEqual({ credited: 6, balance: 10, duplicate: false });
    expect((await refund(u, `job-${u}-f`)).json).toEqual({ credited: 0, balance: 10, duplicate: true });
    expect(await balanceOf(u)).toBe(10);
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and reason = 'refund'`)).toBe(1);
  });
  it('a refunded design is no longer owned (it can be bought again); a refunded free greeting is free again', async () => {
    const u = uid(); await credit(u, 10);
    await spend(u, 'design', `d-${u}`, 'pine'); expect(await owns(u, 'design:pine')).toBe(true);
    await refund(u, `d-${u}`);
    expect(await owns(u, 'design:pine')).toBe(false);
    expect((await spend(u, 'design', `d2-${u}`, 'pine')).status).toBe(200);
    await spend(u, 'video_greeting', `v-${u}`);
    expect(await owns(u, 'video_greeting_free_used')).toBe(true);
    expect((await refund(u, `v-${u}`)).json).toMatchObject({ credited: 0, duplicate: false });
    expect(await owns(u, 'video_greeting_free_used')).toBe(false);
    expect((await spend(u, 'video_greeting', `v2-${u}`)).json).toMatchObject({ charged: 0, free: true });
  });
  it('unknown keys and other people\'s keys are 404', async () => {
    const u = uid(); await credit(u, 10);
    await spend(u, 'retry', `own-${u}`);
    expect((await refund(u, `nope-${u}-zzz`)).json).toEqual({ error: 'SPEND_NOT_FOUND' });
    expect((await refund(u + 1, `own-${u}`)).json).toEqual({ error: 'SPEND_NOT_FOUND' });
    expect(await balanceOf(u)).toBe(8);
  });
  it('spend and refund racing for the same key never double-credit or lose points: the final balance is either 10 (refunded) or 8 (kept)', async () => {
    for (let i = 0; i < 5; i++) {
      const u = uid(); await credit(u, 10);
      const k = `race-${u}`;
      await Promise.all([spend(u, 'retry', k), refund(u, k), refund(u, k), spend(u, 'retry', k)]);
      expect([8, 10]).toContain(await balanceOf(u));
      expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and reason = 'refund'`)).toBeLessThanOrEqual(1);
    }
  });
  it('30 parallel refunds credit exactly once', async () => {
    const u = uid(); await credit(u, 10);
    await spend(u, 'ai_image', `job-${u}-pr`);
    const rs = await Promise.all(Array.from({ length: 30 }, () => refund(u, `job-${u}-pr`)));
    expect(rs.filter((r) => r.json.duplicate === false)).toHaveLength(1);
    expect(await balanceOf(u)).toBe(10);
  });
  it('the spend log cannot be rewritten by the service role, only marked refunded', async () => {
    const u = uid(); await credit(u, 10);
    await spend(u, 'retry', `log-${u}-1`);
    await expect(sql`update ledger.spend_log set points = 0 where user_id = ${u}`).rejects.toThrow(/permission denied/);
    await expect(sql`delete from ledger.spend_log where user_id = ${u}`).rejects.toThrow(/permission denied/);
  });
});
