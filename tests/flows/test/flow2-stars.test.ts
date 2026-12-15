// Flow 2: Stars purchase: invoice -> pre_checkout -> successful_payment (duplicate deliveries) -> balance -> refund -> reversed; books stay consistent.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminAct, balanceOf, boot, buyPack, call, expectLedgerInvariants, internalLedger, makeStaff, signup, uid, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); });
afterAll(async () => { await f.close(); });

const payloadOf = async (invoiceId: string) => (await f.admin<{ payload: string }[]>`select payload from ledger.invoices where id = ${invoiceId}`)[0]!.payload;
const refunds = (charge: string) => f.bot.of('refundStarPayment').filter((c) => c.body['telegram_payment_charge_id'] === charge);

describe('Stars purchase', () => {
  it('invoice -> pre_checkout -> paid (delivered many times, also in parallel) credits the pack once', async () => {
    const u = await signup(f, uid());
    const inv = await call(f, 'POST', '/v1/invoices', { token: u.token, body: { itemId: 'pack_10' } });
    expect(inv.status).toBe(201);
    expect(inv.json).toMatchObject({ stars: 35 });
    expect(f.bot.of('createInvoiceLink').at(-1)!.body).toMatchObject({ currency: 'XTR', prices: [{ amount: 35 }] });   // Telegram saw the ledger's price, not a client's
    const payload = await payloadOf(inv.json.invoiceId);

    // pre_checkout: right amount ok; wrong amount, other buyer and foreign currency are refused
    expect((await internalLedger(f, 'POST', '/v1/stars/pre-checkout', { userId: u.id, invoicePayload: payload, totalAmount: 35, currency: 'XTR' })).json).toEqual({ ok: true });
    expect((await internalLedger(f, 'POST', '/v1/stars/pre-checkout', { userId: u.id, invoicePayload: payload, totalAmount: 1, currency: 'XTR' })).json).toMatchObject({ ok: false });
    expect((await internalLedger(f, 'POST', '/v1/stars/pre-checkout', { userId: u.id + 1, invoicePayload: payload, totalAmount: 35, currency: 'XTR' })).json).toMatchObject({ ok: false });
    expect((await internalLedger(f, 'POST', '/v1/stars/pre-checkout', { userId: u.id, invoicePayload: payload, totalAmount: 35, currency: 'USD' })).json).toMatchObject({ ok: false });

    const paid = { userId: u.id, telegramChargeId: `chg-dup-${u.id}`, invoicePayload: payload, totalAmount: 35 };
    const first = await internalLedger(f, 'POST', '/v1/stars/paid', paid);
    expect(first.json).toMatchObject({ duplicate: false, kind: 'points_pack', balance: 10 });
    const more = await Promise.all([...Array.from({ length: 6 }, () => internalLedger(f, 'POST', '/v1/stars/paid', paid)), internalLedger(f, 'POST', '/v1/stars/paid', paid)]);
    for (const r of more) expect(r.json).toMatchObject({ duplicate: true, balance: 10 });
    expect(await balanceOf(f, u.id)).toBe(10);
    expect((await call(f, 'GET', '/v1/me/balance', { token: u.token })).json).toMatchObject({ balance: 10 });
    expect(await f.admin`select 1 from ledger.stars_payments where telegram_charge_id = ${paid.telegramChargeId}`).toHaveLength(1);
    expect(await f.admin`select 1 from ledger.entries where user_id = ${u.id} and reason = 'purchase_pack'`).toHaveLength(1);

    await expectLedgerInvariants(f, [u.id]);
    // a paid event for an amount that is not the invoice price credits nothing
    const bad = await internalLedger(f, 'POST', '/v1/stars/paid', { ...paid, telegramChargeId: `chg-bad-${u.id}`, totalAmount: 1 });
    expect(bad.status).toBe(422);
    expect(await balanceOf(f, u.id)).toBe(10);
  });

  it('the user asks for a refund of an unspent pack, the owner approves in two steps, Telegram refunds once, the points are taken back', async () => {
    const u = await signup(f, uid());
    const { charge } = await buyPack(f, u.id, 'pack_10');
    expect(await balanceOf(f, u.id)).toBe(10);
    const req = await call(f, 'POST', '/v1/me/refund-requests', { token: u.token, body: { chargeId: charge, reason: 'ordered by mistake' } });
    expect(req.status).toBe(201);
    expect((await call(f, 'POST', '/v1/me/refund-requests', { token: u.token, body: { chargeId: charge } })).json.error).toBe('ALREADY_REQUESTED');
    const owner = await makeStaff(f, 'owner');
    const prep = await adminAct(f, owner, { name: 'finance.refund_approve', input: { id: req.json.id }, reason: 'user error confirmed in support' });
    expect(prep.json).toMatchObject({ status: 'pending' });
    expect(refunds(charge)).toHaveLength(0);   // nothing moved on step one
    const done = await adminAct(f, owner, { confirm: prep.json.token });
    expect(done.json).toMatchObject({ status: 'done', action: 'finance.refund_approve' });
    expect(refunds(charge)).toHaveLength(1);
    expect(await balanceOf(f, u.id)).toBe(0);
    expect((await f.admin`select status from ledger.stars_payments where telegram_charge_id = ${charge}`)[0]!['status']).toBe('refunded');
    expect((await f.admin`select status from ledger.refund_requests where id = ${req.json.id}`)[0]!['status']).toBe('refunded');

    // a late second confirmation / a direct second refund reaches neither Telegram nor the balance again
    expect((await adminAct(f, owner, { confirm: prep.json.token })).json.error).toBe('CONFIRM_INVALID');
    const again = await Promise.all(Array.from({ length: 5 }, () => internalLedger(f, 'POST', '/v1/stars/refund', { telegramChargeId: charge })));
    for (const r of again) expect(r.json).toMatchObject({ refunded: true, alreadyRefunded: true });
    expect(refunds(charge)).toHaveLength(1);
    expect(await f.admin`select 1 from ledger.entries where user_id = ${u.id} and reason = 'refund'`).toHaveLength(1);

    // worker: ONE payment_refunded notification however often the ledger outbox is pumped
    await f.worker.pump(); await f.worker.pump();
    expect(await f.admin`select 1 from core.notifications where user_id = ${u.id} and kind = 'payment_refunded'`).toHaveLength(1);
    await expectLedgerInvariants(f, [u.id]);
  });

  it('a refund after part of the points was spent takes back only what is left: no negative balance, the shortfall is recorded', async () => {
    const u = await signup(f, uid());
    const { charge } = await buyPack(f, u.id, 'pack_10');
    const spend = await call(f, 'POST', '/v1/jobs', { token: u.token, body: { kind: 'ai_image', params: { prompt: 'a fox' }, idempotencyKey: `spent-${u.id}-1` } });
    expect(spend.status).toBe(202);
    expect(await balanceOf(f, u.id)).toBe(4);
    // the user may not even ask once points are used ...
    expect((await call(f, 'POST', '/v1/me/refund-requests', { token: u.token, body: { chargeId: charge } })).json.error).toBe('POINTS_USED');
    // ... but Telegram can refund on its own (chargeback / support): the ledger must still balance
    const r = await internalLedger(f, 'POST', '/v1/stars/refund', { telegramChargeId: charge });
    expect(r.json).toMatchObject({ refunded: true, clawedBack: 4, shortfall: 6, balance: 0 });
    expect(await balanceOf(f, u.id)).toBe(0);
    await expectLedgerInvariants(f, [u.id]);
  });

  it('a Telegram failure leaves the payment and the points untouched and can be retried', async () => {
    const u = await signup(f, uid());
    const { charge } = await buyPack(f, u.id, 'pack_5');
    f.bot.failRefund = true;
    try {
      const r = await internalLedger(f, 'POST', '/v1/stars/refund', { telegramChargeId: charge });
      expect(r.status).toBe(502);
    } finally { f.bot.failRefund = false; }
    expect(await balanceOf(f, u.id)).toBe(5);
    expect((await f.admin`select status from ledger.stars_payments where telegram_charge_id = ${charge}`)[0]!['status']).toBe('paid');
    expect((await internalLedger(f, 'POST', '/v1/stars/refund', { telegramChargeId: charge })).json).toMatchObject({ refunded: true, alreadyRefunded: false });
    expect(await balanceOf(f, u.id)).toBe(0);
    await expectLedgerInvariants(f, [u.id]);
  });
});
