import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });
const buy = (token: string, body: unknown) => call(env, 'POST', '/v1/invoices', { token, body });

describe('POST /v1/invoices', () => {
  it('asks the ledger for the item in the user\'s language and returns only the link data', async () => {
    const t = await mkUser(env, 1);
    await env.admin`update core.users set language_code = 'ru' where id = 1`;
    const r = await buy(t, { itemId: 'pack_10' });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ invoiceId: '11111111-2222-4333-8444-555555555555', link: 'https://t.me/$fake-pack_10', stars: 35, expiresAt: '2030-01-01T00:00:00.000Z' });
    expect(env.ledger.invoices).toEqual([{ userId: 1, itemId: 'pack_10', lang: 'ru' }]);
  });
  it('an unsupported language falls back to Uzbek; Kazakh and Tajik are supported', async () => {
    const t = await mkUser(env, 2);
    await env.admin`update core.users set language_code = 'de' where id = 2`;
    await buy(t, { itemId: 'pro' });
    expect(env.ledger.invoices[0]!.lang).toBe('uz');
    for (const l of ['kk', 'tg']) {
      await env.admin`update core.users set language_code = ${l} where id = 2`;
      await buy(t, { itemId: 'pro' });
      expect(env.ledger.invoices.at(-1)!.lang).toBe(l);
    }
  });
  it('a gift: the API resolves the owner of the tree; own tree, deleted or unknown trees are refused before the ledger is called', async () => {
    const owner = await mkUser(env, 10); const friend = await mkUser(env, 11);
    const tree = await mkTree(env, owner);
    const r = await buy(friend, { itemId: 'star', treeId: tree });
    expect(r.status).toBe(201);
    expect(env.ledger.invoices[0]).toMatchObject({ userId: 11, itemId: 'star', treeId: tree, ownerId: 10 });
    env.ledger.invoices = [];
    expect((await buy(owner, { itemId: 'star', treeId: tree })).json).toEqual({ error: 'GIFT_TO_SELF' });
    expect((await buy(friend, { itemId: 'star', treeId: '6f1b2d3e-1111-4222-8333-444455556666' })).status).toBe(404);
    await env.admin`update core.trees set deleted_at = now()`;
    expect((await buy(friend, { itemId: 'star', treeId: tree })).status).toBe(404);
    expect(env.ledger.invoices).toHaveLength(0);
  });
  it('ledger refusals become precise answers; a ledger outage is a generic 502 that leaks nothing', async () => {
    const t = await mkUser(env, 20);
    for (const [code, status, api] of [['UNKNOWN_ITEM', 404, 'UNKNOWN_ITEM'], ['TOO_MANY_OPEN_INVOICES', 429, 'TOO_MANY_OPEN_INVOICES'], ['TELEGRAM_INVOICE_FAILED', 502, 'PAYMENT_UNAVAILABLE'], ['SOMETHING_NEW', 502, 'PAYMENT_UNAVAILABLE']] as const) {
      env.ledger.invoiceError = { status: 400, code };
      const r = await buy(t, { itemId: 'pack_5' });
      expect([r.status, r.json]).toEqual([status, { error: api }]);
    }
    env.ledger.invoiceError = null; env.ledger.fail = true;
    const down = await buy(t, { itemId: 'pack_5' });
    expect([down.status, down.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    expect(down.text).not.toContain('12345');
  });
  it('needs a session, rejects unknown fields (the caller cannot send a price) and malformed ids', async () => {
    const t = await mkUser(env, 30);
    expect((await call(env, 'POST', '/v1/invoices', { body: { itemId: 'pack_5' } })).status).toBe(401);
    expect((await buy(t, { itemId: 'pack_5', stars: 1 })).status).toBe(400);
    expect((await buy(t, { itemId: 'Pack 5' })).status).toBe(400);
    expect((await buy(t, { itemId: 'star', treeId: 'nope' })).status).toBe(400);
    expect(env.ledger.invoices).toHaveLength(0);
  });
});

describe('Pro and ownership', () => {
  it('GET /v1/me/entitlements shows Pro and owned items; a ledger outage is a generic 502', async () => {
    const t = await mkUser(env, 40);
    env.ledger.entitlementsAnswer = { userId: 40, pro: { active: true, until: '2030-01-01T00:00:00.000Z', renews: true }, items: [{ id: 'all_tree_designs', source: 'subscription' }] };
    const r = await call(env, 'GET', '/v1/me/entitlements', { token: t });
    expect(r.json).toEqual({ pro: { active: true, until: '2030-01-01T00:00:00.000Z', renews: true }, items: [{ id: 'all_tree_designs', source: 'subscription' }] });
    env.ledger.fail = true;
    const down = await call(env, 'GET', '/v1/me/entitlements', { token: t });
    expect([down.status, down.json, down.text.includes('12345')]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }, false]);
    expect((await call(env, 'GET', '/v1/me/entitlements')).status).toBe(401);
  });
  it('GET /v1/me/balance returns the ledger balance of the caller only; an outage is 502 without details', async () => {
    const t = await mkUser(env, 47);
    expect((await call(env, 'GET', '/v1/me/balance', { token: t })).json).toEqual({ balance: 12 });
    expect((await call(env, 'GET', '/v1/me/balance')).status).toBe(401);
    env.ledger.fail = true;
    const down = await call(env, 'GET', '/v1/me/balance', { token: t });
    expect([down.status, down.json, JSON.stringify(down.json).includes('12345')]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }, false]);
    env.ledger.fail = false;
  });
  it('POST /v1/me/promo passes the code and the user country; ledger refusals keep their meaning', async () => {
    const t = await mkUser(env, 43);
    await env.admin`update core.users set country_code = 'UZ', country_source = 'self' where id = 43`;
    expect((await call(env, 'POST', '/v1/me/promo', { token: t, body: { code: 'WELCOME10' } })).json).toEqual({ balance: 10, duplicate: false });
    expect(env.ledger.promos).toEqual([{ userId: 43, code: 'WELCOME10', country: 'UZ' }]);
    for (const [code, status] of [['PROMO_INVALID', 404], ['PROMO_EXHAUSTED', 409], ['PROMO_REGION', 403], ['EARN_LIMIT', 429]] as const) {
      env.ledger.spendError = { status, code };
      expect((await call(env, 'POST', '/v1/me/promo', { token: t, body: { code: 'WELCOME10' } })).json).toEqual({ error: code });
    }
    env.ledger.spendError = null; env.ledger.fail = true;
    expect((await call(env, 'POST', '/v1/me/promo', { token: t, body: { code: 'WELCOME10' } })).json).toEqual({ error: 'PAYMENT_UNAVAILABLE' });
    env.ledger.fail = false;
    expect((await call(env, 'POST', '/v1/me/promo', { token: t, body: { code: 'x' } })).status).toBe(400);
  });
  it('POST /v1/me/transfers: the key is scoped to the sender; the recipient must exist and not be banned; no self-transfer', async () => {
    const t = await mkUser(env, 44); await mkUser(env, 45); await mkUser(env, 46);
    await env.admin`update core.users set banned_at = now() where id = 46`;
    const ok = await call(env, 'POST', '/v1/me/transfers', { token: t, body: { toUserId: 45, amount: 5, key: 'abcdefgh-1' } });
    expect([ok.status, ok.json]).toEqual([200, { balance: 7, duplicate: false }]);
    expect(env.ledger.transfers).toEqual([{ fromUserId: 44, toUserId: 45, amount: 5, idempotencyKey: 'tr:44:abcdefgh-1' }]);
    expect((await call(env, 'POST', '/v1/me/transfers', { token: t, body: { toUserId: 44, amount: 5, key: 'abcdefgh-2' } })).json).toEqual({ error: 'TRANSFER_SELF' });
    expect((await call(env, 'POST', '/v1/me/transfers', { token: t, body: { toUserId: 46, amount: 5, key: 'abcdefgh-3' } })).status).toBe(404);
    expect((await call(env, 'POST', '/v1/me/transfers', { token: t, body: { toUserId: 999999, amount: 5, key: 'abcdefgh-4' } })).status).toBe(404);
    for (const [code, status] of [['INSUFFICIENT_POINTS', 409], ['TRANSFER_DAILY_LIMIT', 429]] as const) {
      env.ledger.spendError = { status, code };
      expect((await call(env, 'POST', '/v1/me/transfers', { token: t, body: { toUserId: 45, amount: 5, key: 'abcdefgh-5' } })).json).toEqual({ error: code });
    }
    env.ledger.spendError = null;
    for (const bad of [{ amount: 0 }, { amount: 51 }, { key: 'short' }, { extra: 1 }]) expect((await call(env, 'POST', '/v1/me/transfers', { token: t, body: { toUserId: 45, amount: 5, key: 'abcdefgh-6', ...bad } })).status).toBe(400);
    expect(env.ledger.transfers).toHaveLength(3);   // the ok call and the two ledger refusals; the rejected inputs never reached the ledger
  });
  it('POST /v1/me/refund-requests passes the user and charge to the ledger; ledger refusals keep their meaning; outages are 502', async () => {
    const t = await mkUser(env, 42);
    const ok = await call(env, 'POST', '/v1/me/refund-requests', { token: t, body: { chargeId: 'ch-9', reason: 'xato' } });
    expect([ok.status, ok.json]).toEqual([201, { id: 5, status: 'requested' }]);
    expect(env.ledger.refundAsks).toEqual([{ userId: 42, chargeId: 'ch-9', reason: 'xato' }]);
    env.ledger.refundAsks = [];
    expect((await call(env, 'POST', '/v1/me/refund-requests', { token: t, body: { paymentId: 12 } })).status).toBe(201);
    expect(env.ledger.refundAsks).toEqual([{ userId: 42, paymentId: 12, reason: undefined }]);
    for (const [code, status] of [['POINTS_USED', 409], ['REFUND_WINDOW_CLOSED', 409], ['NOT_REFUNDABLE', 409], ['ALREADY_REQUESTED', 409], ['PAYMENT_NOT_FOUND', 404]] as const) {
      env.ledger.spendError = { status, code };
      expect((await call(env, 'POST', '/v1/me/refund-requests', { token: t, body: { chargeId: 'ch-9' } })).json).toEqual({ error: code });
    }
    env.ledger.spendError = { status: 409, code: 'SOMETHING_INTERNAL' };
    expect((await call(env, 'POST', '/v1/me/refund-requests', { token: t, body: { chargeId: 'ch-9' } })).json).toEqual({ error: 'PAYMENT_UNAVAILABLE' });
    env.ledger.spendError = null; env.ledger.fail = true;
    const down = await call(env, 'POST', '/v1/me/refund-requests', { token: t, body: { chargeId: 'ch-9' } });
    expect([down.status, down.json.error, JSON.stringify(down.json).includes('12345')]).toEqual([502, 'PAYMENT_UNAVAILABLE', false]);
    env.ledger.fail = false;
    expect((await call(env, 'POST', '/v1/me/refund-requests', { token: t, body: { chargeId: '' } })).status).toBe(400);
    // W1-4: exactly one of chargeId / paymentId
    for (const body of [{}, { chargeId: 'c', paymentId: 1 }, { paymentId: 0 }, { paymentId: 1.5 }, { paymentId: '1' }]) expect((await call(env, 'POST', '/v1/me/refund-requests', { token: t, body })).status, JSON.stringify(body)).toBe(400);
    expect((await call(env, 'POST', '/v1/me/refund-requests', { body: { chargeId: 'x' } })).status).toBe(401);
  });
  it('DELETE /v1/me/subscription cancels renewal; "no subscription" is 404', async () => {
    const t = await mkUser(env, 41);
    expect((await call(env, 'DELETE', '/v1/me/subscription', { token: t })).json).toEqual({ cancelled: true, validUntil: '2030-01-01T00:00:00.000Z' });
    expect(env.ledger.cancels).toEqual([41]);
    env.ledger.spendError = { status: 404, code: 'NO_ACTIVE_SUBSCRIPTION' };
    expect((await call(env, 'DELETE', '/v1/me/subscription', { token: t })).json).toEqual({ error: 'NO_ACTIVE_SUBSCRIPTION' });
  });
});
