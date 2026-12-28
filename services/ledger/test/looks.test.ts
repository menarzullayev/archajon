import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LOOK_PAID_ITEM_IDS, LOOK_PRICES, lookProductPrice } from '@archajon/shared';
import { admin, balanceOf, count, post, sql, tg, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(() => { tg.links.length = 0; tg.failLink = false; tg.failLinks = 0; tg.calls.length = 0; tg.fail = false; });

const credit = (u: number, n: number) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: `seed-${u}-${n}` });
const spend = (u: number, itemId: string, key: string) => post('/v1/spend', { userId: u, itemId, idempotencyKey: key });
const owns = async (u: number, item: string) => (await sql`select source from ledger.entitlements where user_id = ${u} and item_id = ${item}`)[0]?.source as string | undefined;
const invoice = (userId: number, itemId: string, extra: Record<string, unknown> = {}) => post('/v1/invoices', { userId, itemId, ...extra });
const payloadOf = async (id: string) => (await sql<{ payload: string }[]>`select payload from ledger.invoices where id = ${id}`)[0]!.payload;
const pre = (userId: number, payload: string, total: number) => post('/v1/stars/pre-checkout', { userId, invoicePayload: payload, totalAmount: total, currency: 'XTR' });
const paid = (userId: number, payload: string, total: number, charge: string) => post('/v1/stars/paid', { userId, telegramChargeId: charge, invoicePayload: payload, totalAmount: total });

describe('tree workshop looks: catalogue (migration 0052)', () => {
  it('every paid look and look_all is seeded with kind look and the shared prices; free looks are not for sale', async () => {
    const rows = await sql<{ item_id: string; kind: string; points: number | null; stars: number | null }[]>`
      select item_id, kind, points, stars from ledger.price_catalog where kind = 'look' and valid_to is null order by item_id`;
    expect(rows.map((r) => r.item_id).sort()).toEqual([...LOOK_PAID_ITEM_IDS].sort());
    expect(LOOK_PRICES).toEqual({ regular: { stars: 25, points: 6 }, rare: { stars: 50, points: 12 }, all: { stars: 149, points: 36 } });
    for (const id of LOOK_PAID_ITEM_IDS) {
      const p = lookProductPrice(id)!;
      expect(rows.find((r) => r.item_id === id), id).toMatchObject({ kind: 'look', points: p.points, stars: p.stars });
    }
    expect(await sql`select 1 from ledger.price_catalog where item_id in ('look_theme_night', 'look_sky_aurora', 'look_star_particles', 'look_icons_duotone')`).toHaveLength(0);
  });
});

describe('tree workshop looks: Stars invoices', () => {
  it('a regular look costs 25 Stars and its title and description follow the buyer\'s language', async () => {
    const u = uid();
    const r = await invoice(u, 'look_theme_aurora', { lang: 'ru' });
    expect(r.status).toBe(201);
    expect(r.json.stars).toBe(25);
    expect(tg.links[0]).toMatchObject({ title: 'Archajon: новый вид', description: 'Новый вид оплачивается один раз и остаётся у тебя навсегда.', stars: 25 });
    expect(tg.links[0]!.subscriptionPeriodSeconds).toBeUndefined();
    const [row] = await sql`select item_id, stars, meta from ledger.invoices where id = ${r.json.invoiceId}`;
    expect(row).toMatchObject({ item_id: 'look_theme_aurora', stars: 25, meta: { look: 'look_theme_aurora' } });
  });

  it('a rare look costs 50 Stars and look_all costs 149 Stars, each with its own title and description', async () => {
    const u = uid();
    const rare = await invoice(u, 'look_theme_clay', { lang: 'en' });
    expect([rare.status, rare.json.stars]).toEqual([201, 50]);
    expect(tg.links[0]).toMatchObject({ title: 'Archajon: a rare look', description: 'A rare look is paid once and stays yours forever.', stars: 50 });
    const all = await invoice(u, 'look_all', { lang: 'tr' });
    expect([all.status, all.json.stars]).toEqual([201, 149]);
    expect(tg.links[1]).toMatchObject({ title: 'Archajon: tüm görünümler', description: 'Tüm görünümler bir kez ödenir ve sonsuza dek sende kalır.', stars: 149 });
  });

  it('free looks and unknown look ids are refused with 400 and open no invoice', async () => {
    const u = uid();
    for (const item of ['look_theme_night', 'look_sky_aurora', 'look_icons_line', 'look_sky_silver', 'look_sky_diamond', 'look_theme_nope', 'look_nope_x', 'look_all_x']) {   // idea 50: friends skies are earned, never sold
      const r = await invoice(u, item);
      expect([r.status, r.json], item).toEqual([400, { error: 'LOOK_NOT_FOR_SALE' }]);
    }
    expect(tg.links).toHaveLength(0);
    expect(await count(sql`select count(*) as n from ledger.invoices where user_id = ${u}`)).toBe(0);
  });

  it('an owned look or one covered by look_all is refused with 409 ALREADY_OWNED; buying the bundle after one look is still allowed', async () => {
    const u = uid();
    await admin`insert into ledger.entitlements(user_id, item_id, source) values (${u}, 'look_theme_clay', 'stars')`;
    expect((await invoice(u, 'look_theme_clay')).json).toEqual({ error: 'ALREADY_OWNED' });
    expect((await invoice(u, 'look_theme_clay')).status).toBe(409);
    expect((await invoice(u, 'look_theme_aurora')).status).toBe(201);
    expect((await invoice(u, 'look_all')).status).toBe(201);
    const v = uid();
    await admin`insert into ledger.entitlements(user_id, item_id, source) values (${v}, 'look_all', 'stars')`;
    expect((await invoice(v, 'look_theme_clay')).status).toBe(409);
    expect((await invoice(v, 'look_all')).status).toBe(409);
  });

  it('pre-checkout accepts the invoice amount only, for its owner only', async () => {
    const u = uid();
    const r = await invoice(u, 'look_theme_clay');
    const p = await payloadOf(r.json.invoiceId);
    expect((await pre(u, p, 50)).json).toEqual({ ok: true });
    expect((await pre(u, p, 49)).json).toMatchObject({ ok: false });
    expect((await pre(uid(), p, 50)).json).toMatchObject({ ok: false });
  });

  it('paying grants the look for good (source stars), the same charge twice grants nothing more, and a wrong amount grants nothing', async () => {
    const u = uid();
    const r = await invoice(u, 'look_theme_clay');
    const p = await payloadOf(r.json.invoiceId);
    const a = await paid(u, p, 50, `tgc-${u}-look`);
    expect(a.json).toMatchObject({ duplicate: false, kind: 'item', look: 'look_theme_clay' });
    expect(await owns(u, 'look_theme_clay')).toBe('stars');
    const b = await paid(u, p, 50, `tgc-${u}-look`);
    expect(b.json).toMatchObject({ duplicate: true, kind: 'item', look: 'look_theme_clay' });
    expect(await count(sql`select count(*) as n from ledger.stars_payments where user_id = ${u}`)).toBe(1);
    expect(await count(sql`select count(*) as n from ledger.entitlements where user_id = ${u} and item_id = 'look_theme_clay'`)).toBe(1);
    const v = uid();
    const pv = await payloadOf((await invoice(v, 'look_all')).json.invoiceId);
    expect((await paid(v, pv, 148, `tgc-${v}-bad`)).status).toBe(422);
    expect(await owns(v, 'look_all')).toBeUndefined();
  });

  it('paying look_all grants the bundle (source stars), which covers every look and blocks buying one afterwards', async () => {
    const u = uid();
    const p = await payloadOf((await invoice(u, 'look_all')).json.invoiceId);
    const r = await paid(u, p, 149, `tgc-${u}-all`);
    expect(r.json).toMatchObject({ duplicate: false, kind: 'item', look: 'look_all' });
    expect(await owns(u, 'look_all')).toBe('stars');
    expect((await invoice(u, 'look_theme_clay')).json).toEqual({ error: 'ALREADY_OWNED' });
  });

  it('a refunded look payment takes that entitlement back and nothing else; a refunded look_all payment removes the bundle', async () => {
    const u = uid();
    await admin`insert into ledger.entitlements(user_id, item_id, source) values (${u}, 'look_star_neon', 'stars')`;
    const p = await payloadOf((await invoice(u, 'look_theme_clay')).json.invoiceId);
    await paid(u, p, 50, `tgc-${u}-ref`);
    expect((await post('/v1/stars/refund', { telegramChargeId: `tgc-${u}-ref` })).json).toMatchObject({ refunded: true });
    expect(await owns(u, 'look_theme_clay')).toBeUndefined();
    expect(await owns(u, 'look_star_neon')).toBe('stars');
    const v = uid();
    const pv = await payloadOf((await invoice(v, 'look_all')).json.invoiceId);
    await paid(v, pv, 149, `tgc-${v}-ref`);
    expect((await post('/v1/stars/refund', { telegramChargeId: `tgc-${v}-ref` })).json).toMatchObject({ refunded: true });
    expect(await owns(v, 'look_all')).toBeUndefined();
  });

  it('a planted invoice row for a free or unknown look is never accepted', async () => {
    const u = uid();
    for (const item of ['look_theme_night', 'look_sky_gold', 'look_theme_nope']) {
      const payload = `inv:${crypto.randomUUID()}`;
      await admin`insert into ledger.invoices(user_id, item_id, stars, payload, status, expires_at, meta) values (${u}, ${item}, 25, ${payload}, 'created', now() + interval '1 hour', '{}'::jsonb)`;
      expect((await pre(u, payload, 25)).json).toMatchObject({ ok: false });
      expect((await paid(u, payload, 25, `tgc-${u}-${item}`)).status).toBe(422);
    }
    expect(await owns(u, 'look_theme_night')).toBeUndefined();
  });
});

describe('tree workshop looks: points spends', () => {
  it('a regular look costs 6 points under reason spend_look, is owned for good, replays free and a second try is 409 ALREADY_OWNED', async () => {
    const u = uid();
    await credit(u, 20);
    const a = await spend(u, 'look_theme_aurora', `lk-${u}-1`);
    expect(a.json).toMatchObject({ charged: 6, balance: 14, duplicate: false });
    expect(await owns(u, 'look_theme_aurora')).toBe('points');
    expect(await count(sql`select count(*) as n from ledger.entries where user_id = ${u} and reason = 'spend_look' and delta = -6`)).toBe(1);
    expect((await spend(u, 'look_theme_aurora', `lk-${u}-1`)).json).toMatchObject({ charged: 6, balance: 14, duplicate: true });
    const again = await spend(u, 'look_theme_aurora', `lk-${u}-2`);
    expect([again.status, again.json]).toEqual([409, { error: 'ALREADY_OWNED' }]);
    expect(await balanceOf(u)).toBe(14);
  });

  it('a rare look costs 12 points; look_all costs 36 and opens every look', async () => {
    const u = uid();
    await credit(u, 60);
    expect((await spend(u, 'look_star_crystal', `lk-${u}-r`)).json).toMatchObject({ charged: 12, balance: 48 });
    expect(await owns(u, 'look_star_crystal')).toBe('points');
    const v = uid();
    await credit(v, 40);
    expect((await spend(v, 'look_all', `lk-${v}-all`)).json).toMatchObject({ charged: 36, balance: 4 });
    expect(await owns(v, 'look_all')).toBe('points');
    expect((await spend(v, 'look_theme_clay', `lk-${v}-one`)).json).toEqual({ error: 'ALREADY_OWNED' });
    expect((await spend(v, 'look_all', `lk-${v}-all2`)).json).toEqual({ error: 'ALREADY_OWNED' });
    expect(await balanceOf(v)).toBe(4);
  });

  it('free looks and unknown look ids are refused with 400 without a charge or a spend log row', async () => {
    const u = uid();
    await credit(u, 20);
    for (const item of ['look_theme_night', 'look_sky_aurora', 'look_sky_silver', 'look_theme_nope', 'look_all_x']) {
      const r = await spend(u, item, `lk-${u}-${item}`);
      expect([r.status, r.json], item).toEqual([400, { error: 'LOOK_NOT_FOR_SALE' }]);
    }
    expect(await balanceOf(u)).toBe(20);
    expect(await count(sql`select count(*) as n from ledger.spend_log where user_id = ${u}`)).toBe(0);
  });

  it('without enough points nothing is charged and no entitlement is granted', async () => {
    const u = uid();
    await credit(u, 5);
    expect((await spend(u, 'look_theme_clay', `lk-${u}-poor`)).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    expect(await balanceOf(u)).toBe(5);
    expect(await owns(u, 'look_theme_clay')).toBeUndefined();
  });

  it('refunding a points spend takes the look back', async () => {
    const u = uid();
    await credit(u, 10);
    await spend(u, 'look_theme_aurora', `lk-${u}-rf`);
    expect((await post('/v1/spend/refund', { userId: u, idempotencyKey: `lk-${u}-rf` })).json).toMatchObject({ credited: 6, balance: 10 });
    expect(await owns(u, 'look_theme_aurora')).toBeUndefined();
  });

  it('30 parallel identical spends are charged once and 20 parallel invoices for the same look reuse one invoice', async () => {
    const u = uid();
    await credit(u, 20);
    const rs = await Promise.all(Array.from({ length: 30 }, () => spend(u, 'look_theme_aurora', `par-${u}-look`)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(rs.filter((r) => r.json.duplicate === false)).toHaveLength(1);
    expect(await balanceOf(u)).toBe(14);
    const v = uid();
    const inv = await Promise.all(Array.from({ length: 20 }, () => invoice(v, 'look_theme_clay')));
    expect(new Set(inv.map((r) => r.json.invoiceId)).size).toBe(1);
    expect(tg.links).toHaveLength(1);
    expect(await count(sql`select count(*) as n from ledger.invoices where user_id = ${v}`)).toBe(1);
  });
});
