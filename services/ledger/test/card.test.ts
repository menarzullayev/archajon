import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { admin, balanceOf, count, post, sql, tg, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(() => { tg.links.length = 0; tg.failLink = false; tg.failLinks = 0; tg.calls.length = 0; tg.fail = false; });

const credit = (u: number, n: number) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: `seed-${u}-${n}` });
const spend = (u: number, itemId: string, key: string) => post('/v1/spend', { userId: u, itemId, idempotencyKey: key });
const owns = async (u: number, item: string) => (await sql`select source from ledger.entitlements where user_id = ${u} and item_id = ${item}`)[0]?.source as string | undefined;
const invoice = (userId: number, itemId: string, extra: Record<string, unknown> = {}) => post('/v1/invoices', { userId, itemId, ...extra });
const payloadOf = async (id: string) => (await sql<{ payload: string }[]>`select payload from ledger.invoices where id = ${id}`)[0]!.payload;
const paid = (userId: number, payload: string, total: number, charge: string) => post('/v1/stars/paid', { userId, telegramChargeId: charge, invoicePayload: payload, totalAmount: total });

describe('ARCHA.61 card: points items', () => {
  it('an AI wish costs 1 point under reason spend_ai_image, replays are free, and no ownership is kept', async () => {
    const u = uid(); await credit(u, 3);
    expect((await spend(u, 'card_ai_wish', `cw-${u}-1`)).json).toMatchObject({ charged: 1, balance: 2, duplicate: false });
    expect((await spend(u, 'card_ai_wish', `cw-${u}-1`)).json).toMatchObject({ charged: 1, balance: 2, duplicate: true });
    expect((await spend(u, 'card_ai_wish', `cw-${u}-2`)).json).toMatchObject({ charged: 1, balance: 1 });   // not owned: it can be bought again
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u} and reason = 'spend_ai_image' and delta = -1`)).toBe(2);
  });
  it('an AI wish with no points is refused and takes nothing', async () => {
    const u = uid();
    expect((await spend(u, 'card_ai_wish', `cw-${u}-x`)).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    expect(await balanceOf(u)).toBe(0);
  });
  it('the first animated card is free, the second costs 2; its free flag is separate from the greeting video flag', async () => {
    const u = uid(); await credit(u, 10);
    expect((await spend(u, 'card_video', `cv-${u}-1`)).json).toMatchObject({ charged: 0, balance: 10, free: true });
    expect((await spend(u, 'card_video', `cv-${u}-1`)).json).toMatchObject({ charged: 0, duplicate: true, free: true });
    expect((await spend(u, 'card_video', `cv-${u}-2`)).json).toMatchObject({ charged: 2, balance: 8 });
    // the greeting video still has its own free one
    expect((await spend(u, 'video_greeting', `vg-${u}-1`)).json).toMatchObject({ charged: 0, free: true });
    expect(await owns(u, 'card_video_free_used')).toBe('points');
  });
  it('a failed animation gives the free one back; a paid one is refunded in points', async () => {
    const u = uid(); await credit(u, 5);
    await spend(u, 'card_video', `cv-${u}-a`);
    expect((await post('/v1/spend/refund', { userId: u, idempotencyKey: `cv-${u}-a` })).json).toMatchObject({ credited: 0 });
    expect(await owns(u, 'card_video_free_used')).toBeUndefined();
    expect((await spend(u, 'card_video', `cv-${u}-b`)).json).toMatchObject({ charged: 0, free: true });   // free again
    await spend(u, 'card_video', `cv-${u}-c`);
    expect((await post('/v1/spend/refund', { userId: u, idempotencyKey: `cv-${u}-c` })).json).toMatchObject({ credited: 2, balance: 5 });
  });
});

describe('ARCHA.61 card: premium design for Stars', () => {
  it('an invoice for a premium design costs 15 Stars from the catalogue, in the language of the buyer', async () => {
    const u = uid();
    const r = await invoice(u, 'card_design_gold', { lang: 'ru' });
    expect(r.status).toBe(201);
    expect(r.json.stars).toBe(15);
    expect(tg.links[0]).toMatchObject({ title: 'Золото', stars: 15 });
    const [row] = await sql`select item_id, meta from ledger.invoices where id = ${r.json.invoiceId}`;
    expect(row).toMatchObject({ item_id: 'card_design_gold', meta: { designId: 'gold' } });
    expect((await invoice(u, 'card_design_atlas')).json.stars).toBe(15);
  });
  it('a free or unknown design has no invoice: 404', async () => {
    const u = uid();
    expect((await invoice(u, 'card_design_classic')).status).toBe(404);
    expect((await invoice(u, 'card_design_nope')).status).toBe(404);
  });
  it('a catalogue row for a design that is not premium still makes no invoice (the catalogue cannot sell a free design)', async () => {
    await admin`insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('card_design_classic', 'design_unlock', null, 15, now() - interval '1 minute')`;
    try {
      expect((await invoice(uid(), 'card_design_classic')).status).toBe(404);
    } finally {
      await admin`delete from ledger.price_catalog where item_id = 'card_design_classic'`;
    }
  });
  it('pre-checkout accepts the invoice amount only, for its owner only', async () => {
    const u = uid();
    const r = await invoice(u, 'card_design_gold'); const p = await payloadOf(r.json.invoiceId);
    expect((await post('/v1/stars/pre-checkout', { userId: u, invoicePayload: p, totalAmount: 15, currency: 'XTR' })).json).toEqual({ ok: true });
    expect((await post('/v1/stars/pre-checkout', { userId: u, invoicePayload: p, totalAmount: 1, currency: 'XTR' })).json).toMatchObject({ ok: false });
    expect((await post('/v1/stars/pre-checkout', { userId: uid(), invoicePayload: p, totalAmount: 15, currency: 'XTR' })).json).toMatchObject({ ok: false });
  });
  it('paying grants the design for good (source stars), says which one, and the same charge twice grants nothing more', async () => {
    const u = uid();
    const r = await invoice(u, 'card_design_atlas'); const p = await payloadOf(r.json.invoiceId);
    const a = await paid(u, p, 15, `tgc-${u}-1`);
    expect(a.json).toMatchObject({ duplicate: false, kind: 'item', design: 'atlas' });
    expect(await owns(u, 'card_design_atlas')).toBe('stars');
    const b = await paid(u, p, 15, `tgc-${u}-1`);
    expect(b.json).toMatchObject({ duplicate: true, kind: 'item', design: 'atlas' });
    expect(await count(sql`select count(*) n from ledger.stars_payments where user_id = ${u}`)).toBe(1);
    expect(await count(sql`select count(*) n from ledger.entitlements where user_id = ${u} and item_id = 'card_design_atlas'`)).toBe(1);
  });
  it('a payment with the wrong amount grants nothing', async () => {
    const u = uid();
    const r = await invoice(u, 'card_design_gold'); const p = await payloadOf(r.json.invoiceId);
    expect((await paid(u, p, 14, `tgc-${u}-w`)).status).toBe(422);
    expect(await owns(u, 'card_design_gold')).toBeUndefined();
  });
  it('a refunded design payment takes the design back, and only that design', async () => {
    const u = uid();
    const g = await payloadOf((await invoice(u, 'card_design_gold')).json.invoiceId);
    const a = await payloadOf((await invoice(u, 'card_design_atlas')).json.invoiceId);
    await paid(u, g, 15, `tgc-${u}-g`); await paid(u, a, 15, `tgc-${u}-a`);
    expect((await post('/v1/stars/refund', { telegramChargeId: `tgc-${u}-g` })).json).toMatchObject({ refunded: true });
    expect(await owns(u, 'card_design_gold')).toBeUndefined();
    expect(await owns(u, 'card_design_atlas')).toBe('stars');
  });
});

describe('ARCHA.61 card: a design invoice row that is not a premium design is never accepted', () => {
  it('pre-checkout and payment both refuse an invoice for a free or unknown design (a row planted in the table)', async () => {
    const u = uid();
    for (const item of ['card_design_classic', 'card_design_nope']) {
      const payload = `inv:${crypto.randomUUID()}`;
      await admin`insert into ledger.invoices(user_id, item_id, stars, payload, status, expires_at, meta) values (${u}, ${item}, 15, ${payload}, 'created', now() + interval '1 hour', '{}'::jsonb)`;
      expect((await post('/v1/stars/pre-checkout', { userId: u, invoicePayload: payload, totalAmount: 15, currency: 'XTR' })).json).toMatchObject({ ok: false });
      expect((await paid(u, payload, 15, `tgc-${u}-${item}`)).status).toBe(422);
    }
    expect(await owns(u, 'card_design_classic')).toBeUndefined();
  });
});
