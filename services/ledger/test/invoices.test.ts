import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PRO_SUBSCRIPTION } from '@archajon/shared';
import { admin, balanceOf, count, post, sql, tg, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(() => { tg.links.length = 0; tg.failLink = false; tg.failLinks = 0; tg.calls.length = 0; tg.fail = false; });

const TREE = '00000000-0000-4000-8000-0000000000a1';
const invoice = (userId: number, itemId: string, extra: Record<string, unknown> = {}) => post('/v1/invoices', { userId, itemId, ...extra });
const payloadOf = async (invoiceId: string) => (await sql<{ payload: string }[]>`select payload from ledger.invoices where id = ${invoiceId}`)[0]!.payload;
const pre = (userId: number, payload: string, total: number, currency = 'XTR') => post('/v1/stars/pre-checkout', { userId, invoicePayload: payload, totalAmount: total, currency });
const paid = (userId: number, payload: string, total: number, charge: string, extra: Record<string, unknown> = {}) =>
  post('/v1/stars/paid', { userId, telegramChargeId: charge, invoicePayload: payload, totalAmount: total, ...extra });

describe('POST /v1/invoices', () => {
  it('creates an invoice for a pack: price from the catalogue, payload inside Telegram\'s 128 bytes, one hour to pay', async () => {
    const u = uid();
    const r = await invoice(u, 'pack_10');
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ stars: 35 });
    expect(r.json.link).toMatch(/^https:\/\/t\.me\//);
    const [row] = await sql`select payload, stars, status, meta, expires_at, created_at, link from ledger.invoices where id = ${r.json.invoiceId}`;
    expect(row).toMatchObject({ stars: 35, status: 'created', meta: { points: 10 } });
    expect(Buffer.byteLength(row!.payload as string)).toBeLessThanOrEqual(128);
    expect(row!.payload).toMatch(/^inv:[0-9a-f-]{36}$/);
    expect(row!.link).toBe(r.json.link);
    const ttl = (new Date(row!.expires_at as Date).getTime() - new Date(row!.created_at as Date).getTime()) / 60000;
    expect(Math.round(ttl)).toBe(60);
    expect(tg.links[0]).toMatchObject({ title: '10 ball', stars: 35 });
    expect(tg.links[0]!.subscriptionPeriodSeconds).toBeUndefined();
  });

  it('Pro is a 30-day Stars subscription; the title follows the language', async () => {
    const r = await invoice(uid(), 'pro', { lang: 'ru' });
    expect(r.status).toBe(201);
    expect(r.json.stars).toBe(PRO_SUBSCRIPTION.stars);
    expect(tg.links[0]).toMatchObject({ title: 'Archajon Pro (30 дней)', subscriptionPeriodSeconds: 2_592_000 });
  });

  it('Kazakh and Tajik invoices carry their own title and description (not Uzbek)', async () => {
    expect((await invoice(uid(), 'pro', { lang: 'kk' })).status).toBe(201);
    expect((await invoice(uid(), 'pro', { lang: 'tg' })).status).toBe(201);
    expect(tg.links.slice(-2)).toMatchObject([{ title: 'Archajon Pro (30 күн)' }, { title: 'Archajon Pro (30 рӯз)' }]);
  });

  it('a gift needs a tree and its owner, never the sender\'s own; its price comes from the gift catalogue', async () => {
    const u = uid();
    expect((await invoice(u, 'star')).json).toEqual({ error: 'GIFT_TARGET_REQUIRED' });
    expect((await invoice(u, 'star', { treeId: TREE, ownerId: u })).json).toEqual({ error: 'GIFT_TO_SELF' });
    const r = await invoice(u, 'star', { treeId: TREE, ownerId: uid(), lang: 'en' });
    expect(r.status).toBe(201);
    expect(r.json.stars).toBe(50);
    expect(tg.links[0]).toMatchObject({ title: 'Star', stars: 50 });
    const [row] = await sql`select item_id, meta from ledger.invoices where id = ${r.json.invoiceId}`;
    expect(row).toMatchObject({ item_id: 'gift:star', meta: { treeId: TREE } });
  });

  it('the caller cannot set a price, an unknown item is 404, a retired gift is 404', async () => {
    const u = uid();
    expect((await invoice(u, 'pack_10', { stars: 1 })).status).toBe(400);
    expect((await invoice(u, 'pack_999')).json).toEqual({ error: 'UNKNOWN_ITEM' });
    expect((await post('/v1/invoices', { userId: u })).status).toBe(400);
    await admin`insert into ledger.gift_catalog(id, name_uz, stars, active) values ('retired_gift', 'x', 10, false) on conflict do nothing`;
    expect((await invoice(u, 'retired_gift', { treeId: TREE, ownerId: uid() })).json).toEqual({ error: 'UNKNOWN_ITEM' });
  });

  it('the same open request returns the same invoice (no link spam), also when 20 arrive at once; a different tree is a different invoice', async () => {
    const u = uid(); const owner = uid();
    const rs = await Promise.all(Array.from({ length: 20 }, () => invoice(u, 'bell', { treeId: TREE, ownerId: owner })));
    expect(new Set(rs.map((r) => r.json.invoiceId)).size).toBe(1);
    expect(tg.links).toHaveLength(1);
    expect(await count(sql`select count(*) as n from ledger.invoices where user_id = ${u}`)).toBe(1);
    const other = await invoice(u, 'bell', { treeId: '00000000-0000-4000-8000-0000000000a2', ownerId: owner });
    expect(other.json.invoiceId).not.toBe(rs[0]!.json.invoiceId);
  });

  it('at most 10 open invoices per user', async () => {
    const u = uid();
    const items = ['pack_5', 'pack_10', 'pack_25', 'pack_50', 'pack_100', 'pro'];
    for (const i of items) expect((await invoice(u, i)).status).toBe(201);
    for (let k = 0; k < 4; k++) expect((await invoice(u, 'candy', { treeId: `00000000-0000-4000-8000-00000000b0${k}0`, ownerId: uid() })).status).toBe(201);
    expect((await invoice(u, 'bell', { treeId: TREE, ownerId: uid() })).json).toEqual({ error: 'TOO_MANY_OPEN_INVOICES' });
  });

  it('W1-3: one dropped Telegram call is retried, so the first invoice is not left cancelled', async () => {
    const u = uid();
    tg.failLinks = 1;
    const r = await invoice(u, 'pack_5');
    expect(r.status).toBe(201);
    expect(tg.links).toHaveLength(2);
    expect(await count(sql`select count(*) as n from ledger.invoices where user_id = ${u} and status = 'cancelled'`)).toBe(0);
  });

  it('when Telegram refuses, the invoice is cancelled and the caller can try again', async () => {
    const u = uid();
    tg.failLink = true;
    const r = await invoice(u, 'pack_5');
    expect([r.status, r.json]).toEqual([502, { error: 'TELEGRAM_INVOICE_FAILED' }]);
    expect(tg.links).toHaveLength(2);   // one retry, then it gives up
    expect(await count(sql`select count(*) as n from ledger.invoices where user_id = ${u} and status = 'cancelled'`)).toBe(1);
    tg.failLink = false;
    expect((await invoice(u, 'pack_5')).status).toBe(201);
  });
});

describe('pre-checkout for invoice payloads', () => {
  it('accepts the owner paying the exact price; refuses someone else, a wrong amount, other currencies, garbage, expired, cancelled and paid invoices', async () => {
    const u = uid();
    const r = await invoice(u, 'pack_25');
    const p = await payloadOf(r.json.invoiceId);
    expect((await pre(u, p, 82)).json).toEqual({ ok: true });
    expect((await pre(u + 1, p, 82)).json).toMatchObject({ ok: false });
    expect((await pre(u, p, 81)).json).toMatchObject({ ok: false });
    expect((await pre(u, p, 82, 'USD')).json).toMatchObject({ ok: false });
    expect((await pre(u, 'inv:not-a-uuid', 82)).json).toMatchObject({ ok: false });
    expect((await pre(u, 'inv:00000000-0000-4000-8000-000000000000', 82)).json).toMatchObject({ ok: false });
    await admin`update ledger.invoices set expires_at = now() - interval '1 minute' where id = ${r.json.invoiceId}`;
    expect((await pre(u, p, 82)).json).toMatchObject({ ok: false });
    await admin`update ledger.invoices set expires_at = now() + interval '1 hour', status = 'cancelled' where id = ${r.json.invoiceId}`;
    expect((await pre(u, p, 82)).json).toMatchObject({ ok: false });
    await admin`update ledger.invoices set status = 'paid', paid_at = now() where id = ${r.json.invoiceId}`;
    expect((await pre(u, p, 82)).json).toMatchObject({ ok: false, error: expect.stringContaining("to'langan") });
  });
});

describe('payment of an invoice', () => {
  it('a pack: credited once, replay is a no-op, the invoice becomes paid, the event is stored; a refund takes back exactly what was credited', async () => {
    const u = uid();
    const r = await invoice(u, 'pack_10');
    const p = await payloadOf(r.json.invoiceId);
    const a = await paid(u, p, 35, `ch-${u}-a`);
    expect(a.json).toMatchObject({ duplicate: false, kind: 'points_pack', balance: 10 });
    expect((await paid(u, p, 35, `ch-${u}-a`)).json).toMatchObject({ duplicate: true, balance: 10 });
    expect(await balanceOf(u)).toBe(10);
    expect(await count(sql`select count(*) as n from ledger.invoices where id = ${r.json.invoiceId} and status = 'paid' and paid_at is not null`)).toBe(1);
    expect(await count(sql`select count(*) as n from ledger.payment_events where telegram_charge_id = ${`ch-${u}-a`} and type = 'paid' and processed_at is not null`)).toBe(1);
    expect(await count(sql`select count(*) as n from ledger.outbox where topic = 'payment.paid.v1' and payload->>'chargeId' = ${`ch-${u}-a`}`)).toBe(1);
    const refund = await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-a` });
    expect(refund.json).toMatchObject({ refunded: true, clawedBack: 10, shortfall: 0, balance: 0 });
  });

  it('30 parallel identical payments credit exactly once', async () => {
    const u = uid();
    const p = await payloadOf((await invoice(u, 'pack_5')).json.invoiceId);
    const rs = await Promise.all(Array.from({ length: 30 }, () => paid(u, p, 19, `ch-${u}-par`)));
    expect(rs.filter((r) => r.json.duplicate === false)).toHaveLength(1);
    expect(await balanceOf(u)).toBe(5);
  });

  it('a wrong amount is refused and nothing is written', async () => {
    const u = uid();
    const p = await payloadOf((await invoice(u, 'pack_5')).json.invoiceId);
    const r = await paid(u, p, 18, `ch-${u}-bad`);
    expect(r.status).toBe(422);
    expect(await count(sql`select count(*) as n from ledger.stars_payments where telegram_charge_id = ${`ch-${u}-bad`}`)).toBe(0);
    expect(await balanceOf(u)).toBe(0);
  });

  it('money that was taken is always delivered, even if the invoice expired or was cancelled meanwhile', async () => {
    const u = uid();
    const r = await invoice(u, 'pack_5');
    await admin`update ledger.invoices set status = 'cancelled', expires_at = now() - interval '5 minutes' where id = ${r.json.invoiceId}`;
    const a = await paid(u, await payloadOf(r.json.invoiceId), 19, `ch-${u}-late`);
    expect(a.json).toMatchObject({ duplicate: false, balance: 5 });
  });

  it('Pro: subscription created for 30 days; the subscription refund ends it', async () => {
    const u = uid();
    const p = await payloadOf((await invoice(u, 'pro')).json.invoiceId);
    const a = await paid(u, p, 59, `ch-${u}-pro`);
    expect(a.json).toMatchObject({ duplicate: false, kind: 'subscription' });
    const days = (new Date(a.json.currentPeriodEnd).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-pro` });
    expect((await sql`select status from ledger.subscriptions where user_id = ${u}`)[0]!.status).toBe('expired');
  });

  it('a gift: one order and one gift.paid event per charge, replay returns the same order; a refund marks it and emits gift.refunded', async () => {
    const u = uid(); const owner = uid();
    const p = await payloadOf((await invoice(u, 'golden_ball', { treeId: TREE, ownerId: owner })).json.invoiceId);
    const a = await paid(u, p, 100, `ch-${u}-gift`);
    expect(a.json).toMatchObject({ duplicate: false, kind: 'item' });
    const again = await paid(u, p, 100, `ch-${u}-gift`);
    expect(again.json).toMatchObject({ duplicate: true, kind: 'item', orderId: a.json.orderId });
    expect(await count(sql`select count(*) as n from ledger.gift_orders where telegram_charge_id = ${`ch-${u}-gift`}`)).toBe(1);
    expect(await count(sql`select count(*) as n from ledger.outbox where topic = 'gift.paid.v1' and payload->>'orderId' = ${a.json.orderId}`)).toBe(1);
    expect(await count(sql`select count(*) as n from ledger.outbox where topic = 'payment.paid.v1' and payload->>'chargeId' = ${`ch-${u}-gift`} and payload->>'kind' = 'item'`)).toBe(1);
    expect((await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-gift` })).json).toMatchObject({ refunded: true });
    expect((await sql`select status from ledger.gift_orders where id = ${a.json.orderId}`)[0]!.status).toBe('refunded');
    expect(await count(sql`select count(*) as n from ledger.outbox where topic = 'gift.refunded.v1' and payload->>'orderId' = ${a.json.orderId}`)).toBe(1);
    expect((await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-gift` })).json).toMatchObject({ alreadyRefunded: true });
  });

  it('legacy stateless payloads keep working next to invoice payloads', async () => {
    const u = uid();
    const legacy = JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u });
    expect((await paid(u, legacy, 19, `ch-${u}-legacy`)).json).toMatchObject({ duplicate: false, balance: 5 });
    expect((await pre(u, legacy, 19)).json).toEqual({ ok: true });
  });

  it('an invoice for one user cannot be paid by another', async () => {
    const u = uid();
    const p = await payloadOf((await invoice(u, 'pack_5')).json.invoiceId);
    const r = await paid(u + 1, p, 19, `ch-${u}-thief`);
    expect(r.status).toBe(422);
    expect(await balanceOf(u + 1)).toBe(0);
  });
});
