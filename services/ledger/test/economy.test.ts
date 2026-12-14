import { afterAll, describe, expect, it } from 'vitest';
import { admin, balanceOf, call, count, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
const seed = (u: number, n: number, k = `seed-${u}-${n}`) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: k });
let promoSeq = 0;
const promo = async (o: { reward?: number; maxUses?: number | null; countries?: string[] | null; active?: boolean } = {}) => {
  const code = `T${String(Date.now()).slice(-6)}X${++promoSeq}${Math.floor(Math.random() * 1e4)}`.toUpperCase();
  await admin`insert into ledger.promo_codes(code, reward_points, max_uses, allowed_countries, active) values (${code}, ${o.reward ?? 10}, ${o.maxUses ?? null}, ${o.countries ?? null}, ${o.active ?? true})`;
  return code;
};

describe('promo codes', () => {
  it('pays once per user; the code is case-insensitive; a repeat returns the same balance', async () => {
    const u = uid(); const code = await promo({ reward: 7 });
    const r = await post('/v1/promo/redeem', { userId: u, code: code.toLowerCase() });
    expect(r.json).toEqual({ balance: 7, duplicate: false });
    expect((await post('/v1/promo/redeem', { userId: u, code })).json).toEqual({ balance: 7, duplicate: true });
    expect(await balanceOf(u)).toBe(7);
    expect(await count(sql`select count(*) n from ledger.outbox where topic = 'points.changed.v1' and payload->>'reason' = 'promo_redeem' and (payload->>'userId')::bigint = ${u}`)).toBe(1);
  });
  it('unknown, inactive and exhausted codes are refused; the region limit is enforced', async () => {
    const u = uid();
    expect((await post('/v1/promo/redeem', { userId: u, code: 'NOSUCHCODE' })).json).toEqual({ error: 'PROMO_INVALID' });
    expect((await post('/v1/promo/redeem', { userId: u, code: await promo({ active: false }) })).status).toBe(404);
    const one = await promo({ maxUses: 1 });
    await post('/v1/promo/redeem', { userId: uid(), code: one });
    expect((await post('/v1/promo/redeem', { userId: u, code: one })).json).toEqual({ error: 'PROMO_EXHAUSTED' });
    const uz = await promo({ countries: ['UZ'] });
    expect((await post('/v1/promo/redeem', { userId: u, code: uz })).json).toEqual({ error: 'PROMO_REGION' });
    expect((await post('/v1/promo/redeem', { userId: u, code: uz, country: 'ru' })).status).toBe(403);
    expect((await post('/v1/promo/redeem', { userId: u, code: uz, country: 'uz' })).json).toMatchObject({ duplicate: false });
    expect(await balanceOf(u)).toBe(10);
  });
  it('bad input is 400 and nothing is paid; RACE: twenty users, max 5 uses -> exactly 5 are paid', async () => {
    expect((await post('/v1/promo/redeem', { userId: uid(), code: 'x' })).status).toBe(400);
    expect((await post('/v1/promo/redeem', { userId: uid(), code: 'GOODCODE', extra: 1 })).status).toBe(400);
    const code = await promo({ maxUses: 5, reward: 3 });
    const rs = await Promise.all(Array.from({ length: 20 }, () => post('/v1/promo/redeem', { userId: uid(), code })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(5);
    expect(rs.filter((r) => r.json.error === 'PROMO_EXHAUSTED')).toHaveLength(15);
    expect(await count(sql`select count(*) n from ledger.promo_redemptions where code = ${code}`)).toBe(5);
  });
});

describe('transfers (D6)', () => {
  const xfer = (from: number, to: number, amount: number, key: string) => post('/v1/transfers', { fromUserId: from, toUserId: to, amount, idempotencyKey: key });
  it('moves points, once per key, and tells both sides through events', async () => {
    const a = uid(), b = uid(); await seed(a, 30);
    const r = await xfer(a, b, 12, `tr-${a}-1`);
    expect(r.json).toEqual({ balance: 18, duplicate: false });
    expect([await balanceOf(a), await balanceOf(b)]).toEqual([18, 12]);
    expect((await xfer(a, b, 12, `tr-${a}-1`)).json).toEqual({ balance: 18, duplicate: true });
    expect([await balanceOf(a), await balanceOf(b)]).toEqual([18, 12]);
    expect(await count(sql`select count(*) n from ledger.outbox where topic = 'points.changed.v1' and payload->>'reason' = 'transfer_out' and (payload->>'userId')::bigint = ${a}`)).toBe(1);
  });
  it('refuses to oneself, over the balance, over 50 a day, and bad input; failures move nothing', async () => {
    const a = uid(), b = uid(); await seed(a, 100);
    expect((await xfer(a, a, 5, `tr-${a}-self`)).json).toEqual({ error: 'TRANSFER_SELF' });
    expect((await xfer(b, a, 5, `tr-${b}-poor`)).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    expect((await xfer(a, b, 40, `tr-${a}-ok1`)).status).toBe(200);
    expect((await xfer(a, b, 11, `tr-${a}-ok2`)).json).toEqual({ error: 'TRANSFER_DAILY_LIMIT' });
    expect((await xfer(a, b, 10, `tr-${a}-ok3`)).status).toBe(200);
    expect((await xfer(a, b, 1, `tr-${a}-ok4`)).status).toBe(429);
    expect([await balanceOf(a), await balanceOf(b)]).toEqual([50, 50]);
    for (const bad of [{ amount: 0 }, { amount: 51 }, { amount: 1.5 }, { idempotencyKey: 'short' }, { extra: 1 }]) expect((await post('/v1/transfers', { fromUserId: a, toUserId: b, amount: 1, idempotencyKey: `tr-${a}-bad`, ...bad })).status).toBe(400);
  });
  it('RACE: opposite transfers at once do not deadlock and conserve the total; the daily limit holds under parallel sends', async () => {
    const a = uid(), b = uid(); await seed(a, 40); await seed(b, 40);
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? xfer(a, b, 1, `x-${a}-${i}`) : xfer(b, a, 1, `x-${b}-${i}`))));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect((await balanceOf(a)) + (await balanceOf(b))).toBe(80);
    const c = uid(), d = uid(); await seed(c, 500);
    const burst = await Promise.all(Array.from({ length: 30 }, (_, i) => xfer(c, d, 5, `b-${c}-${i}`)));
    expect(burst.filter((r) => r.status === 200)).toHaveLength(10);
    expect(burst.filter((r) => r.status === 429)).toHaveLength(20);
    expect([await balanceOf(c), await balanceOf(d)]).toEqual([450, 50]);
  });
  it('a transfer funnel raises a flag but does not block anybody (D4)', async () => {
    const target = uid(); const senders = [uid(), uid(), uid()];
    for (const s of senders) await seed(s, 20);
    for (let i = 0; i < 6; i++) await xfer(senders[i % 3]!, target, 2, `f-${target}-${i}`);
    expect((await admin`select ledger.scan_fraud() as n`)[0]!.n).toBeGreaterThanOrEqual(1);
    expect((await call('GET', '/v1/fraud-flags')).json.flags.some((f: { userId: number; kind: string }) => f.userId === target && f.kind === 'multi_account')).toBe(true);
    expect((await xfer(senders[0]!, target, 1, `f-${target}-after`)).status).toBe(200);
  });
});

describe('read endpoints', () => {
  it('prices: the current catalogue, expired rows are not shown', async () => {
    const r = (await call('GET', '/v1/prices')).json.prices as { itemId: string; kind: string; points: number | null; stars: number | null }[];
    expect(r.find((p) => p.itemId === 'pack_5')).toEqual({ itemId: 'pack_5', kind: 'points_pack', points: 5, stars: 19 });
    expect(r.find((p) => p.kind === 'subscription')).toMatchObject({ itemId: 'pro', stars: 59 });
    await admin`insert into ledger.price_catalog(item_id, kind, points, valid_from, valid_to) values ('old_item', 'point_cost', 9, now() - interval '2 days', now() - interval '1 day')`;
    expect(((await call('GET', '/v1/prices')).json.prices as { itemId: string }[]).some((p) => p.itemId === 'old_item')).toBe(false);
  });
  it('rates are listed as approximate numbers', async () => {
    await admin`insert into ledger.currency_rates(currency, per_star) values ('UZS', 260.5) on conflict (currency) do update set per_star = 260.5`;
    expect((await call('GET', '/v1/rates')).json.rates.find((x: { currency: string }) => x.currency === 'UZS')).toMatchObject({ perStar: 260.5, approximate: true });
  });
  it('revenue report: payments and refunds per day and kind; bad dates are 400', async () => {
    const u = uid(); const ch = `rev-${u}`;
    await post('/v1/stars/paid', { userId: u, telegramChargeId: ch, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u }), totalAmount: 19 });
    const today = new Date().toISOString().slice(0, 10);
    const rep = (await call('GET', `/v1/reports/revenue?from=${today}&to=${today}`)).json;
    expect(rep.revenue.find((r: { kind: string }) => r.kind === 'points_pack').stars).toBeGreaterThanOrEqual(19);
    await post('/v1/stars/refund', { telegramChargeId: ch });
    expect(((await call('GET', `/v1/reports/revenue?from=${today}&to=${today}`)).json.refunds as { kind: string; stars: number }[]).find((r) => r.kind === 'points_pack')!.stars).toBeGreaterThanOrEqual(19);
    const u2 = uid(); await post('/v1/stars/paid', { userId: u2, telegramChargeId: `rev2-${u2}`, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u2 }), totalAmount: 19 });   // a paid payment today stays in the view
    // the range really filters: one old payment is the only row of its day, today's payments are not in it
    await admin`insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind, created_at) values (${`old-${u}`}, ${u}, 'p', 77, 'points_pack', '2000-01-01 12:00+00')`;
    expect((await call('GET', '/v1/reports/revenue?from=2000-01-01&to=2000-01-02')).json).toEqual({ revenue: [{ day: expect.stringContaining('2000-01-01'), kind: 'points_pack', payments: 1, stars: 77 }], refunds: [] });
    for (const q of ['', '?from=2026-01-01', '?from=bad&to=2026-01-01', '?from=2026-02-01&to=2026-01-01']) expect((await call('GET', `/v1/reports/revenue${q}`)).status).toBe(400);
  });
});
