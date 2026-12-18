import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LETTER_UNLOCK_STARS, POINT_COSTS } from '@archajon/shared';
import { admin, balanceOf, count, post, sql, tg, uid } from './helpers.js';

// ARCHA.63 M9: opening letters early for points (3 / 10) or for Telegram Stars (15 / 39)
afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(() => { tg.links.length = 0; tg.failLink = false; tg.failLinks = 0; tg.calls.length = 0; tg.fail = false; });

const invoice = (userId: number, itemId: string, extra: Record<string, unknown> = {}) => post('/v1/invoices', { userId, itemId, ...extra });
const payloadOf = async (invoiceId: string) => (await sql<{ payload: string }[]>`select payload from ledger.invoices where id = ${invoiceId}`)[0]!.payload;
const pre = (userId: number, payload: string, total: number) => post('/v1/stars/pre-checkout', { userId, invoicePayload: payload, totalAmount: total, currency: 'XTR' });
const paid = (userId: number, payload: string, total: number, charge: string) => post('/v1/stars/paid', { userId, telegramChargeId: charge, invoicePayload: payload, totalAmount: total });

describe('the prices are in the catalogue and equal the shared constants', () => {
  it('Stars: one letter 15, the whole box 39; points: one 3, the box 10', async () => {
    const rows = await sql<{ item_id: string; kind: string; points: number | null; stars: number | null }[]>`
      select item_id, kind, points, stars from ledger.price_catalog where item_id in ('letter_unlock', 'letters_unlock_all', 'letter_unlock_stars', 'letters_unlock_all_stars') and valid_to is null order by item_id`;
    expect(rows).toEqual([
      { item_id: 'letter_unlock', kind: 'point_cost', points: POINT_COSTS.letter_unlock, stars: null },
      { item_id: 'letter_unlock_stars', kind: 'letter_unlock', points: null, stars: LETTER_UNLOCK_STARS.one },
      { item_id: 'letters_unlock_all', kind: 'point_cost', points: POINT_COSTS.letters_unlock_all, stars: null },
      { item_id: 'letters_unlock_all_stars', kind: 'letter_unlock', points: null, stars: LETTER_UNLOCK_STARS.all },
    ]);
  });
  it('a Stars price needs stars and no points (the catalogue constraint)', async () => {
    await expect(admin`insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('bad_one', 'letter_unlock', 3, 15, now())`).rejects.toThrow();
    await expect(admin`insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('bad_two', 'letter_unlock', null, null, now())`).rejects.toThrow();
    await expect(admin`insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('bad_three', 'nonsense', null, 5, now())`).rejects.toThrow();
  });
});

describe('points: the whole box', () => {
  it('costs 10, needs a reference, and the same key is free the second time', async () => {
    const u = uid();
    await admin`select ledger.apply_entry(${u}::bigint, 25, 'admin_adjust', null, ${`seed2-${u}`})`;
    expect((await post('/v1/spend', { userId: u, itemId: 'letters_unlock_all', idempotencyKey: `unlockall:${u}:5` })).json).toEqual({ error: 'REF_REQUIRED' });
    const a = await post('/v1/spend', { userId: u, itemId: 'letters_unlock_all', idempotencyKey: `unlockall:${u}:5`, ref: `box:${u}:5` });
    expect(a.json).toMatchObject({ charged: 10, duplicate: false });
    expect((await post('/v1/spend', { userId: u, itemId: 'letters_unlock_all', idempotencyKey: `unlockall:${u}:5`, ref: `box:${u}:5` })).json).toMatchObject({ charged: 10, duplicate: true });
    expect(await balanceOf(u)).toBe(15);
    expect(await count(sql`select count(*) as n from ledger.entries where user_id = ${u} and reason = 'spend_letter_unlock'`)).toBe(1);
  });
  it('without enough points nothing is charged', async () => {
    const u = uid();
    const r = await post('/v1/spend', { userId: u, itemId: 'letters_unlock_all', idempotencyKey: `unlockall:${u}:9`, ref: `box:${u}:9` });
    expect([r.status, r.json]).toEqual([409, { error: 'INSUFFICIENT_POINTS' }]);
    expect(await balanceOf(u)).toBe(0);
  });
});

describe('Stars: POST /v1/invoices for a letter', () => {
  it('a link letter (link: true): its own invoice (not the tree letter of the same id), the meta and the paid event carry the flag', async () => {
    const u = uid();
    const tree = await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 31 });
    const link = await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 31, link: true });
    expect(link.json.invoiceId).not.toBe(tree.json.invoiceId);
    expect((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 31, link: true })).json.invoiceId).toBe(link.json.invoiceId);
    const [row] = await sql`select meta from ledger.invoices where id = ${link.json.invoiceId}`;
    expect(row!.meta).toEqual({ ownerId: u, letterId: 31, link: true });
    const p = await payloadOf(link.json.invoiceId);
    expect((await paid(u, p, 15, `ch-${u}-k`)).json).toMatchObject({ duplicate: false, kind: 'item', letterId: 31 });
    const [ev] = await sql`select payload from ledger.outbox where topic = 'letter.unlock_paid.v1' and payload->>'chargeId' = ${`ch-${u}-k`}`;
    expect(ev!.payload).toEqual({ ownerId: u, letterId: 31, chargeId: `ch-${u}-k`, stars: 15, link: true });
    const [tev] = await sql`select 1 from ledger.outbox where payload->>'chargeId' = ${`ch-${u}-k`} and topic = 'letter.unlock_paid.v1'`;
    expect(tev).toBeDefined();
  });
  it('one letter: the price is the catalogue\'s 15, the payload names the owner and the letter, the title follows the language', async () => {
    const u = uid();
    const r = await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 77, lang: 'ru' });
    expect(r.status).toBe(201);
    expect(r.json.stars).toBe(15);
    expect(tg.links[0]).toMatchObject({ title: 'Открыть письмо заранее', stars: 15 });
    expect(tg.links[0]!.subscriptionPeriodSeconds).toBeUndefined();
    const [row] = await sql`select item_id, meta, stars from ledger.invoices where id = ${r.json.invoiceId}`;
    expect(row).toMatchObject({ item_id: 'letter_unlock_stars', stars: 15, meta: { ownerId: u, letterId: 77 } });
  });
  it('the whole box: 39, no letter id in the meta; the same request is handed the same open invoice', async () => {
    const u = uid();
    const a = await invoice(u, 'letters_unlock_all_stars', { ownerId: u });
    expect(a.json.stars).toBe(39);
    const [row] = await sql`select meta from ledger.invoices where id = ${a.json.invoiceId}`;
    expect(row!.meta).toEqual({ ownerId: u });
    const b = await invoice(u, 'letters_unlock_all_stars', { ownerId: u });
    expect(b.json.invoiceId).toBe(a.json.invoiceId);
    expect(tg.links).toHaveLength(1);
    const one77 = await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 77 });
    const one78 = await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 78 });
    expect(one77.json.invoiceId).not.toBe(one78.json.invoiceId);   // another letter is another invoice
    expect((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 77 })).json.invoiceId).toBe(one77.json.invoiceId);
  });
  it('refuses without a target (422), and a caller cannot choose the price; a Telegram failure cancels the invoice', async () => {
    const u = uid();
    expect((await invoice(u, 'letter_unlock_stars', { ownerId: u })).json).toEqual({ error: 'LETTER_TARGET_REQUIRED' });
    expect((await invoice(u, 'letter_unlock_stars', { letterId: 5 })).json).toEqual({ error: 'LETTER_TARGET_REQUIRED' });
    expect((await invoice(u, 'letters_unlock_all_stars')).json).toEqual({ error: 'LETTER_TARGET_REQUIRED' });
    expect((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 5, stars: 1 })).status).toBe(400);
    tg.failLink = true;
    const r = await invoice(u, 'letters_unlock_all_stars', { ownerId: u });
    expect([r.status, r.json]).toEqual([502, { error: 'TELEGRAM_INVOICE_FAILED' }]);
    expect(await count(sql`select count(*) as n from ledger.invoices where user_id = ${u} and status = 'cancelled'`)).toBe(1);
  });
  it('a price that left the catalogue is an unknown item', async () => {
    const u = uid();
    await admin`update ledger.price_catalog set valid_to = now() where item_id = 'letter_unlock_stars'`;
    try { expect((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 5 })).json).toEqual({ error: 'UNKNOWN_ITEM' }); }
    finally { await admin`update ledger.price_catalog set valid_to = null where item_id = 'letter_unlock_stars'`; }
  });
  it('too many open invoices is 429', async () => {
    const u = uid();
    for (let i = 1; i <= 10; i++) expect((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: i })).status).toBe(201);
    expect((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 11 })).json).toEqual({ error: 'TOO_MANY_OPEN_INVOICES' });
  });
});

describe('Stars: payment of a letter invoice', () => {
  it('pre-checkout accepts the exact price from the owner only; paid writes ONE letter.unlock_paid.v1 event (a replay writes none), the invoice is paid', async () => {
    const u = uid();
    const r = await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 91 });
    const p = await payloadOf(r.json.invoiceId);
    expect((await pre(u, p, 15)).json).toEqual({ ok: true });
    expect((await pre(u + 1, p, 15)).json).toMatchObject({ ok: false });
    expect((await pre(u, p, 16)).json).toMatchObject({ ok: false });
    const a = await paid(u, p, 15, `ch-${u}-l`);
    expect(a.json).toMatchObject({ duplicate: false, kind: 'item', letterId: 91 });
    expect((await paid(u, p, 15, `ch-${u}-l`)).json).toMatchObject({ duplicate: true, kind: 'item' });
    const [ev] = await sql`select payload from ledger.outbox where topic = 'letter.unlock_paid.v1' and payload->>'chargeId' = ${`ch-${u}-l`}`;
    expect(ev!.payload).toEqual({ ownerId: u, letterId: 91, chargeId: `ch-${u}-l`, stars: 15 });
    expect(await count(sql`select count(*) as n from ledger.outbox where topic = 'letter.unlock_paid.v1' and payload->>'chargeId' = ${`ch-${u}-l`}`)).toBe(1);
    expect(await count(sql`select count(*) as n from ledger.invoices where id = ${r.json.invoiceId} and status = 'paid'`)).toBe(1);
    expect(await count(sql`select count(*) as n from ledger.stars_payments where telegram_charge_id = ${`ch-${u}-l`} and kind = 'item' and stars = 15`)).toBe(1);
    expect(await balanceOf(u)).toBe(0);   // Stars buy the opening, never points
  });
  it('the whole box: the event carries letterId null and 39 Stars', async () => {
    const u = uid();
    const r = await invoice(u, 'letters_unlock_all_stars', { ownerId: u });
    const p = await payloadOf(r.json.invoiceId);
    await paid(u, p, 39, `ch-${u}-all`);
    const [ev] = await sql`select payload from ledger.outbox where topic = 'letter.unlock_paid.v1' and payload->>'chargeId' = ${`ch-${u}-all`}`;
    expect(ev!.payload).toEqual({ ownerId: u, letterId: null, chargeId: `ch-${u}-all`, stars: 39 });
  });
  it('a payment for the wrong amount or for someone else\'s invoice is refused (422) and delivers nothing', async () => {
    const u = uid();
    const p = await payloadOf((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 3 })).json.invoiceId);
    expect((await paid(u, p, 14, `ch-${u}-x`)).status).toBe(422);
    expect((await paid(u + 1, p, 15, `ch-${u}-y`)).status).toBe(422);
    expect(await count(sql`select count(*) as n from ledger.outbox where topic = 'letter.unlock_paid.v1' and payload->>'chargeId' in (${`ch-${u}-x`}, ${`ch-${u}-y`})`)).toBe(0);
  });
  it('a refund returns the Stars through Telegram once; no gift order is touched and the payment is marked refunded', async () => {
    const u = uid();
    const p = await payloadOf((await invoice(u, 'letter_unlock_stars', { ownerId: u, letterId: 4 })).json.invoiceId);
    await paid(u, p, 15, `ch-${u}-r`);
    expect((await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-r` })).json).toMatchObject({ refunded: true, alreadyRefunded: false });
    expect(tg.calls.some((c) => JSON.stringify(c).includes(`ch-${u}-r`))).toBe(true);
    expect((await sql`select status from ledger.stars_payments where telegram_charge_id = ${`ch-${u}-r`}`)[0]!.status).toBe('refunded');
    expect((await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-r` })).json).toMatchObject({ alreadyRefunded: true });
    expect(await count(sql`select count(*) as n from ledger.outbox where topic = 'payment.refunded.v1' and payload->>'chargeId' = ${`ch-${u}-r`}`)).toBe(1);
  });
});
