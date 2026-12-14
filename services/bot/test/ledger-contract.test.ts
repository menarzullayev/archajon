// Contract between the bot's ledger port and the REAL ledger service (its Hono app on a real database, Telegram faked).
// webhook update -> bot -> httpLedger (signed HTTP) -> services/ledger createApp -> ledger tables.
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { POINT_PACKS, PRO_SUBSCRIPTION } from '@archajon/shared';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
import { httpLedger } from '../src/http-ports.js';
import { signInternal, signedHeaders } from '../src/hmac.js';
import { t } from '../src/i18n.js';
import { U, setup, uid, HMAC_KEY } from './helpers.js';

const lsql = postgres(inject('ledgerUrl'), { max: 20, onnotice: () => {} });
const tgCalls: string[] = [];
const ledgerApp = createLedgerApp({
  sql: lsql, hmacKey: HMAC_KEY,
  telegram: {
    refundStarPayment: async () => { tgCalls.push('refund'); },
    setSubscriptionCanceled: async () => {},
    createInvoiceLink: async (i: { payload: string }) => `https://t.me/$inv-${i.payload.slice(4, 12)}`,
  } as never,
});
const BASE_URL = 'http://ledger.test';
/** The bot's `fetch`: the request goes straight into the ledger app (same bytes, same headers as over HTTP). */
const toLedger = (async (url: string | URL | Request, init?: RequestInit) => ledgerApp.request(new URL(String(url)).pathname, init)) as typeof fetch;
const wire = { posts: [] as { path: string; headers: Headers; body: string }[] };
const spy = (async (url: string | URL | Request, init?: RequestInit) => {
  wire.posts.push({ path: new URL(String(url)).pathname, headers: new Headers(init?.headers), body: String(init?.body ?? '') });
  return toLedger(url, init);
}) as typeof fetch;

const h = setup({ ledger: httpLedger(BASE_URL, HMAC_KEY, spy) as never });
afterAll(async () => { await h.sql.end(); await lsql.end(); });
beforeEach(() => { h.tg.preCheckout.length = 0; h.tg.sent.length = 0; wire.posts.length = 0; });

const PACK = POINT_PACKS.find((p) => p.id === 'pack_10')!;
const legacy = (userId: number, itemId: string = PACK.id, kind = 'points_pack') => JSON.stringify({ v: 1, kind, itemId, userId });
const user = () => ({ ...U, id: uid() });
const balance = async (id: number) => Number((await lsql`select balance from ledger.accounts where user_id = ${id}`)[0]?.balance ?? 0);
const entries = async (id: number) => Number((await lsql`select count(*) as n from ledger.entries where user_id = ${id}`)[0]!.n);
const pre = (from: typeof U, payload: string, total: number, currency = 'XTR') => ({
  update_id: uid(), pre_checkout_query: { id: `pq${uid()}`, from, currency, total_amount: total, invoice_payload: payload },
});
let n = 0;
const pay = (from: typeof U, payload: string, total: number, charge = `stxn_${uid()}_${n++}`, extra: Record<string, unknown> = {}) => ({
  update_id: uid(), message: { message_id: 1, date: 1, chat: { id: from.id, type: 'private', first_name: 'A' }, from,
    successful_payment: { currency: 'XTR', total_amount: total, invoice_payload: payload, telegram_payment_charge_id: charge, ...extra } },
});
const createInvoice = async (userId: number, itemId = PACK.id) => {
  const raw = JSON.stringify({ userId, itemId });
  const res = await ledgerApp.request('/v1/invoices', { method: 'POST', headers: signedHeaders(HMAC_KEY, raw), body: raw });
  expect(res.status).toBe(201);
  const { invoiceId } = (await res.json()) as { invoiceId: string };
  return (await lsql<{ payload: string }[]>`select payload from ledger.invoices where id = ${invoiceId}`)[0]!.payload;
};

describe('signing format: `${timestamp}.${rawBody}` (HMAC-SHA256 hex, 30 s window)', () => {
  const rawBody = JSON.stringify({ userId: 1, invoicePayload: legacy(1), totalAmount: PACK.stars, currency: 'XTR' });
  const send = (headers: Record<string, string>) => ledgerApp.request('/v1/stars/pre-checkout', { method: 'POST', headers, body: rawBody });
  it('the ledger accepts exactly what the bot signs, and rejects a signature over any other layout', async () => {
    expect((await send(signedHeaders(HMAC_KEY, rawBody))).status).toBe(200);
    const ts = String(Math.floor(Date.now() / 1000));
    const h2 = (sig: string) => ({ 'x-internal-timestamp': ts, 'x-internal-signature': sig });
    expect((await send(h2(signInternal(HMAC_KEY, ts, rawBody)))).status).toBe(200);
    // body only, timestamp only, `${body}.${ts}` and another key must all be refused
    const { createHmac } = await import('node:crypto');
    const mac = (data: string, key = HMAC_KEY) => createHmac('sha256', key).update(data).digest('hex');
    for (const bad of [mac(rawBody), mac(ts), mac(`${rawBody}.${ts}`), mac(`${ts}.${rawBody}`, 'x'.repeat(40))]) expect((await send(h2(bad))).status, bad).toBe(401);
  });
  it('a request signed 31 seconds ago is refused by the ledger', async () => {
    expect((await send(signedHeaders(HMAC_KEY, rawBody, Date.now() - 31_000))).status).toBe(401);
  });
  it('what the bot really puts on the wire verifies with the ledger key', async () => {
    const r = await httpLedger(BASE_URL, HMAC_KEY, spy).preCheckout({ userId: 5, invoicePayload: legacy(5), totalAmount: PACK.stars, currency: 'XTR' });
    expect(r).toEqual({ ok: true });
    const w = wire.posts.at(-1)!;
    expect(w.path).toBe('/v1/stars/pre-checkout');
    expect(w.headers.get('x-internal-signature')).toBe(signInternal(HMAC_KEY, w.headers.get('x-internal-timestamp')!, w.body));
  });
});

describe('legacy JSON payload (kind/item/user), through the whole bot', () => {
  it('pre-checkout: right price accepted; wrong price, another user\'s payload, unknown pack and garbage refused with the ledger\'s message', async () => {
    const me = user();
    await h.deliver(pre(me, legacy(me.id), PACK.stars));
    await h.deliver(pre(me, legacy(me.id), PACK.stars - 1));
    await h.deliver(pre(me, legacy(me.id + 1), PACK.stars));
    await h.deliver(pre(me, legacy(me.id, 'pack_9999'), PACK.stars));
    await h.deliver(pre(me, 'not json at all', PACK.stars));
    expect(h.tg.preCheckout.map((x) => x.ok)).toEqual([true, false, false, false, false]);
    for (const x of h.tg.preCheckout.slice(1)) expect(x.error).toBeTruthy();
  });
  it('successful_payment credits the pack once; the same charge in a new update credits nothing more', async () => {
    const me = user();
    const charge = `stxn_legacy_${me.id}`;
    await h.deliver(pay(me, legacy(me.id), PACK.stars, charge));
    expect(await balance(me.id)).toBe(PACK.points);
    await h.deliver(pay(me, legacy(me.id), PACK.stars, charge));   // Telegram re-sends with a new update_id
    expect(await balance(me.id)).toBe(PACK.points);
    expect(await entries(me.id)).toBe(1);
    expect(h.tg.sent.map((s) => s.text)).toHaveLength(2);           // both users-visible answers are the normal thanks
  });
  it('a payment whose price does not match is not credited and the user is told it is delayed (never silently credited)', async () => {
    const me = user();
    await h.deliver(pay(me, legacy(me.id), PACK.stars - 5));
    expect(await balance(me.id)).toBe(0);
    expect(await entries(me.id)).toBe(0);
    expect(h.tg.sent.at(-1)!.text).toBe(t('en', 'payDelayed'));
  });
  it('a subscription carries its expiration date to the ledger', async () => {
    const me = user();
    const exp = Math.floor(Date.now() / 1000) + 10 * 86400;
    await h.deliver(pay(me, legacy(me.id, PRO_SUBSCRIPTION.id, 'subscription'), PRO_SUBSCRIPTION.stars, undefined, { subscription_expiration_date: exp, is_recurring: true }));
    const [s] = await lsql<{ t: string }[]>`select extract(epoch from current_period_end)::bigint::text as t from ledger.subscriptions where user_id = ${me.id}`;
    expect(Number(s!.t)).toBe(exp);
  });
});

describe('inv:<uuid> payload backed by a ledger invoice', () => {
  it('pre-checkout: the invoice price is accepted; a different amount, another user, and an unknown invoice are refused', async () => {
    const me = user();
    const payload = await createInvoice(me.id);
    expect(payload).toMatch(/^inv:[0-9a-f-]{36}$/);
    await h.deliver(pre(me, payload, PACK.stars));
    await h.deliver(pre(me, payload, PACK.stars + 1));
    await h.deliver(pre({ ...me, id: me.id + 1 }, payload, PACK.stars));
    await h.deliver(pre(me, 'inv:00000000-0000-4000-8000-00000000dead', PACK.stars));
    await h.deliver(pre(me, 'inv:not-a-uuid', PACK.stars));
    expect(h.tg.preCheckout.map((x) => x.ok)).toEqual([true, false, false, false, false]);
  });
  it('successful_payment credits the invoice item once and marks the invoice paid; a replay is a duplicate', async () => {
    const me = user();
    const payload = await createInvoice(me.id);
    const charge = `stxn_inv_${me.id}`;
    await h.deliver(pay(me, payload, PACK.stars, charge, { provider_payment_charge_id: 'prov_x' }));
    expect(await balance(me.id)).toBe(PACK.points);
    const [inv] = await lsql`select status from ledger.invoices where payload = ${payload}`;
    expect(inv!.status).toBe('paid');
    await h.deliver(pay(me, payload, PACK.stars, charge));
    expect(await balance(me.id)).toBe(PACK.points);
    expect(await entries(me.id)).toBe(1);
  });
  it('the bot sends exactly the fields the ledger schema names (userId, telegramChargeId, invoicePayload, totalAmount, optional ones only when present)', async () => {
    const me = user();
    await h.deliver(pay(me, legacy(me.id), PACK.stars, `stxn_wire_${me.id}`));
    const w = wire.posts.find((p) => p.path === '/v1/stars/paid')!;
    expect(Object.keys(JSON.parse(w.body)).sort()).toEqual(['invoicePayload', 'telegramChargeId', 'totalAmount', 'userId']);
  });
});
