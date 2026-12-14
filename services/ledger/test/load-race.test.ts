// PLAN section 5, scenarios 1-6. Each one names the invariant that must survive; breaking the code makes it fail (see mutations.json).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PRO_SUBSCRIPTION } from '@archajon/shared';
import { admin, balanceOf, call, count, post, sql, tg, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(() => { tg.fail = false; tg.failLink = false; tg.calls.length = 0; tg.links.length = 0; });

const seed = (u: number, n: number) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: `seed-${u}-${n}` });
const sum = async (u: number) => Number((await sql`select coalesce(sum(delta), 0) s from ledger.entries where user_id = ${u}`)[0]!.s);
const packPayload = (u: number) => JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u });
const paidPack = (u: number, ch: string) => post('/v1/stars/paid', { userId: u, telegramChargeId: ch, invoicePayload: packPayload(u), totalAmount: 19 });
const subPayload = (u: number) => JSON.stringify({ v: 1, kind: 'subscription', itemId: 'pro', userId: u });

describe('scenario 1: 50 parallel spends of one user', () => {
  it('exactly as many succeed as the balance allows; the rest are INSUFFICIENT_POINTS; balance never negative; sum of entries = balance', async () => {
    const u = uid(); await seed(u, 20);   // retry costs 2 -> exactly 10 can pass
    const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `s1-${u}-${i}` })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(10);
    expect(rs.filter((r) => r.json.error === 'INSUFFICIENT_POINTS')).toHaveLength(40);
    expect(await balanceOf(u)).toBe(0);
    expect(await sum(u)).toBe(0);
    expect(await count(sql`select count(*) n from ledger.spend_log where user_id = ${u}`)).toBe(10);
  });
  it('the same key fired 50 times is one spend', async () => {
    const u = uid(); await seed(u, 20);
    const rs = await Promise.all(Array.from({ length: 50 }, () => post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `s1b-${u}` })));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(rs.filter((r) => r.json.duplicate === false)).toHaveLength(1);
    expect(await balanceOf(u)).toBe(18);
  });
});

describe('scenario 2: payment and refund of the same charge at once', () => {
  it('the end state is whole: paid+credited, or refunded with the credit taken back; never a refund without the claw-back or a credit twice', async () => {
    for (let round = 0; round < 8; round++) {
      const u = uid(); const ch = `s2-${u}`;
      await paidPack(u, ch);   // the payment exists first (a refund of an unknown charge is 404)
      const rs = await Promise.all([...Array.from({ length: 5 }, () => paidPack(u, ch)), ...Array.from({ length: 5 }, () => post('/v1/stars/refund', { telegramChargeId: ch }))]);
      expect(rs.every((r) => r.status === 200)).toBe(true);
      const status = (await sql`select status from ledger.stars_payments where telegram_charge_id = ${ch}`)[0]!.status;
      expect(status).toBe('refunded');
      expect(await balanceOf(u)).toBe(0);
      expect(await sum(u)).toBe(0);
      expect(tg.calls.filter(([, c]) => c === ch)).toHaveLength(1);
    }
  });
});

describe('scenario 3: one invoice, 20 parallel pre-checkouts and payments', () => {
  it('one credit, one paid invoice; every pre-checkout answered the same', async () => {
    const u = uid();
    const inv = await post('/v1/invoices', { userId: u, itemId: 'pack_5' });
    const payload = (await sql<{ payload: string }[]>`select payload from ledger.invoices where id = ${inv.json.invoiceId}`)[0]!.payload;
    const calls = Array.from({ length: 20 }, (_, i) => (i % 2 ? post('/v1/stars/pre-checkout', { userId: u, invoicePayload: payload, totalAmount: 19, currency: 'XTR' }) : post('/v1/stars/paid', { userId: u, telegramChargeId: `s3-${u}`, invoicePayload: payload, totalAmount: 19 })));
    const rs = await Promise.all(calls);
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(await balanceOf(u)).toBe(5);
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and idempotency_key = ${`tgcharge:s3-${u}`}`)).toBe(1);
    expect((await sql`select status from ledger.invoices where id = ${inv.json.invoiceId}`)[0]!.status).toBe('paid');
  });
  it('20 parallel requests for the same open invoice create one invoice and one Telegram link', async () => {
    const u = uid();
    const rs = await Promise.all(Array.from({ length: 20 }, () => post('/v1/invoices', { userId: u, itemId: 'pack_10' })));
    expect(new Set(rs.map((r) => r.json.invoiceId)).size).toBe(1);
    expect(tg.links).toHaveLength(1);
  });
});

describe('scenario 4: subscription renewal and refund at once', () => {
  it('whatever the order, the end state is consistent: a refunded charge funds nothing; an access right exists only while a funded period does', async () => {
    for (let round = 0; round < 6; round++) {
      const u = uid();
      await post('/v1/stars/paid', { userId: u, telegramChargeId: `s4-${u}-1`, invoicePayload: subPayload(u), totalAmount: PRO_SUBSCRIPTION.stars });
      const rs = await Promise.all([
        post('/v1/stars/paid', { userId: u, telegramChargeId: `s4-${u}-2`, invoicePayload: subPayload(u), totalAmount: PRO_SUBSCRIPTION.stars }),
        post('/v1/stars/refund', { telegramChargeId: `s4-${u}-1` }),
        post('/v1/stars/refund', { telegramChargeId: `s4-${u}-1` }),
        post('/v1/stars/paid', { userId: u, telegramChargeId: `s4-${u}-2`, invoicePayload: subPayload(u), totalAmount: PRO_SUBSCRIPTION.stars }),
      ]);
      expect(rs.every((r) => r.status === 200)).toBe(true);
      expect((await sql`select status from ledger.stars_payments where telegram_charge_id = ${`s4-${u}-1`}`)[0]!.status).toBe('refunded');
      const sub = (await sql`select status, current_period_end, telegram_charge_id from ledger.subscriptions where user_id = ${u}`)[0]!;
      const e = (await call('GET', `/v1/entitlements/${u}`)).json;
      const designs = await count(sql`select count(*) n from ledger.entitlements where user_id = ${u} and source = 'subscription'`);
      // Pro is active exactly when a period is still running; designs from the subscription exist exactly then
      expect(e.pro.active).toBe(designs > 0);
      if (e.pro.active) expect(new Date(sub.current_period_end as Date).getTime()).toBeGreaterThan(Date.now());
      expect(tg.calls.filter(([, c]) => c === `s4-${u}-1`)).toHaveLength(1);
    }
  });
});

describe('scenario 5: Telegram is down, slow or failing', () => {
  it('a failed Telegram refund changes nothing and can be retried; success after failure is one claw-back', async () => {
    const u = uid(); await paidPack(u, `s5-${u}`);
    tg.fail = true;
    const failed = await Promise.all(Array.from({ length: 5 }, () => post('/v1/stars/refund', { telegramChargeId: `s5-${u}` })));
    expect(failed.every((r) => r.status === 502)).toBe(true);
    expect([await balanceOf(u), await sum(u)]).toEqual([5, 5]);
    expect((await sql`select status from ledger.stars_payments where telegram_charge_id = ${`s5-${u}`}`)[0]!.status).toBe('paid');
    tg.fail = false;
    const ok = await Promise.all(Array.from({ length: 5 }, () => post('/v1/stars/refund', { telegramChargeId: `s5-${u}` })));
    expect(ok.every((r) => r.status === 200)).toBe(true);
    expect([await balanceOf(u), await sum(u)]).toEqual([0, 0]);
  });
  it('a failing invoice link leaves no open invoice behind that blocks the user, and the retry works', async () => {
    const u = uid(); tg.failLink = true;
    expect((await post('/v1/invoices', { userId: u, itemId: 'pack_5' })).status).toBe(502);
    expect(await count(sql`select count(*) n from ledger.invoices where user_id = ${u} and link is not null`)).toBe(0);
    tg.failLink = false;
    expect((await post('/v1/invoices', { userId: u, itemId: 'pack_5' })).status).toBe(201);
  });
  it('a slow Telegram does not let a second refund of the same charge through while the first is waiting', async () => {
    const u = uid(); await paidPack(u, `s5s-${u}`);
    const orig = tg.refundStarPayment.bind(tg);
    tg.refundStarPayment = async (...a) => { await new Promise((r) => setTimeout(r, 300)); return orig(...a); };
    try {
      const rs = await Promise.all(Array.from({ length: 4 }, () => post('/v1/stars/refund', { telegramChargeId: `s5s-${u}` })));
      expect(rs.every((r) => r.status === 200)).toBe(true);
      expect(tg.calls.filter(([, c]) => c === `s5s-${u}`)).toHaveLength(1);
      expect(await balanceOf(u)).toBe(0);
    } finally { tg.refundStarPayment = orig; }
  });
});

describe('scenario 6: reconciliation while money moves', () => {
  it('no false alarm while payments, spends, refunds and transfers run in parallel; a real corruption is still found afterwards', async () => {
    const users = Array.from({ length: 12 }, () => uid());
    for (const u of users) await seed(u, 30);
    const work = users.flatMap((u, i) => [
      post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `s6-sp-${u}` }),
      paidPack(u, `s6-p-${u}`),
      post('/v1/transfers', { fromUserId: u, toUserId: users[(i + 1) % users.length]!, amount: 3, idempotencyKey: `s6-tr-${u}-xx` }),
    ]);
    const recon = Array.from({ length: 6 }, async () => { await new Promise((r) => setTimeout(r, 10)); return admin`select ledger.run_reconciliation() as n`; });
    await Promise.all([...work, ...recon]);
    const refunds = await Promise.all(users.slice(0, 4).map((u) => post('/v1/stars/refund', { telegramChargeId: `s6-p-${u}` })));
    expect(refunds.every((r) => r.status === 200)).toBe(true);
    const bad = await admin`select details from ledger.reconciliation_runs where check_name = 'balance_equals_entries' and not ok and details::text ~ ${users.map(String).join('|')}`;
    expect(bad).toHaveLength(0);
    // a real corruption is caught by the same check (the append-only protection is bypassed with the superuser on purpose)
    await admin`update ledger.accounts set balance = balance + 1 where user_id = ${users[0]!}`;
    try {
      await admin`select ledger.run_reconciliation()`;
      const found = await admin`select details->'mismatches' m from ledger.reconciliation_runs where check_name = 'balance_equals_entries' and not ok order by id desc limit 1`;
      expect(JSON.stringify(found[0]!.m)).toContain(`"user_id":${users[0]}`);
    } finally { await admin`update ledger.accounts set balance = balance - 1 where user_id = ${users[0]!}`; }
  });
});
