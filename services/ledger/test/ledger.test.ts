import { createHmac } from 'node:crypto';
import { serve } from '@hono/node-server';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POINT_PACKS, PRO_SUBSCRIPTION } from '@archajon/shared';
import { createApp } from '../src/app.js';
import type { TelegramPort } from '../src/telegram.js';

const KEY = 'test-hmac-key-0123456789abcdef0123456789';
const sql = postgres(inject('ledgerUrl'), { max: 20 });

class FakeTelegram implements TelegramPort {
  calls: Array<[number, string]> = [];
  fail = false;
  async refundStarPayment(userId: number, chargeId: string) {
    this.calls.push([userId, chargeId]);
    if (this.fail) throw new Error('boom');
  }
}
const tg = new FakeTelegram();
const app = createApp({ sql, hmacKey: KEY, telegram: tg });

const sign = (ts: number, raw: string, key = KEY) => createHmac('sha256', key).update(`${ts}.${raw}`).digest('hex');
const nowSec = () => Math.floor(Date.now() / 1000);

async function call(method: 'GET' | 'POST', path: string, payload?: unknown, o: { ts?: number; key?: string; sig?: string } = {}) {
  const raw = payload === undefined ? '' : JSON.stringify(payload);
  const ts = o.ts ?? nowSec();
  const res = await app.request(path, {
    method,
    headers: { 'x-internal-timestamp': String(ts), 'x-internal-signature': o.sig ?? sign(ts, raw, o.key), 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: raw } : {}),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}
const post = (path: string, payload: unknown) => call('POST', path, payload);

let seq = 1_000_000;
const uid = () => ++seq;
const payloadStr = (userId: number, kind: string, itemId: string) => JSON.stringify({ v: 1, kind, itemId, userId });
const pack = POINT_PACKS[1]; // pack_10: 10 points, 35 stars
const paidBody = (userId: number, charge: string, extra: Record<string, unknown> = {}) => ({
  userId, telegramChargeId: charge, invoicePayload: payloadStr(userId, 'points_pack', pack.id), totalAmount: pack.stars, ...extra,
});
const balanceOf = async (userId: number) => (await call('GET', `/v1/balance/${userId}`)).json.balance as number;
const count = async (q: Promise<postgres.RowList<postgres.Row[]>>) => Number((await q)[0]?.n);

afterAll(() => sql.end());

describe('HMAC auth', () => {
  it('accepts a correct signature', async () => {
    expect(await call('GET', '/health')).toEqual({ status: 200, json: { ok: true, db: 'up' } });
  });
  it('rejects missing headers, wrong key, malformed signature, tampered body', async () => {
    const u = uid();
    const body = { userId: u, delta: 5, reason: 'admin_adjust', idempotencyKey: `auth-${u}-aaaa` };
    expect((await app.request('/v1/entries', { method: 'POST', body: JSON.stringify(body) })).status).toBe(401);
    expect((await call('POST', '/v1/entries', body, { key: 'another-key-another-key-another-key!!' })).status).toBe(401);
    expect((await call('POST', '/v1/entries', body, { sig: 'zz' })).status).toBe(401);
    const ts = nowSec();
    const other = sign(ts, JSON.stringify({ ...body, delta: 1 }));
    expect((await call('POST', '/v1/entries', body, { ts, sig: other })).status).toBe(401);
    expect(await balanceOf(u)).toBe(0); // nothing was applied
  });
  it('rejects stale and future timestamps, accepts the edge of the window', async () => {
    expect((await call('GET', '/health', undefined, { ts: nowSec() - 40 })).status).toBe(401);
    expect((await call('GET', '/health', undefined, { ts: nowSec() + 40 })).status).toBe(401);
    expect((await call('GET', '/health', undefined, { ts: nowSec() - 20 })).status).toBe(200);
  });
});

describe('POST /v1/entries', () => {
  it('credits, replays idempotently and writes one outbox row', async () => {
    const u = uid();
    const b = { userId: u, delta: 7, reason: 'admin_adjust', idempotencyKey: `e-${u}-credit` };
    const a = await post('/v1/entries', b);
    const r = await post('/v1/entries', b);
    expect(a.status).toBe(200);
    expect(a.json).toMatchObject({ balance: 7, duplicate: false });
    expect(r.json).toMatchObject({ entryId: a.json.entryId, balance: 7, duplicate: true });
    expect(await balanceOf(u)).toBe(7);
    expect(await count(sql`select count(*) n from ledger.outbox where topic = 'points.changed.v1' and (payload->>'userId')::bigint = ${u}`)).toBe(1);
  });
  it('overspend -> 409 INSUFFICIENT_POINTS and balance unchanged', async () => {
    const u = uid();
    await post('/v1/entries', { userId: u, delta: 3, reason: 'admin_adjust', idempotencyKey: `e-${u}-seed1` });
    const r = await post('/v1/entries', { userId: u, delta: -4, reason: 'spend_video', idempotencyKey: `e-${u}-spend` });
    expect(r).toEqual({ status: 409, json: { error: 'INSUFFICIENT_POINTS' } });
    expect(await balanceOf(u)).toBe(3);
    expect(await count(sql`select count(*) n from ledger.entries where idempotency_key = ${`e-${u}-spend`}`)).toBe(0);
  });
  it('zero delta -> 422, invalid input -> 400, reserved reason -> 422', async () => {
    const u = uid();
    expect(await post('/v1/entries', { userId: u, delta: 0, reason: 'admin_adjust', idempotencyKey: `e-${u}-zero0` })).toEqual({ status: 422, json: { error: 'ZERO_DELTA' } });
    expect((await post('/v1/entries', { userId: u, delta: 1, reason: 'made_up', idempotencyKey: `e-${u}-badrs` })).status).toBe(400);
    expect((await post('/v1/entries', { userId: -1, delta: 1, reason: 'admin_adjust', idempotencyKey: `e-${u}-baduid` })).status).toBe(400);
    expect((await post('/v1/entries', { userId: u, delta: 1, reason: 'purchase_pack', idempotencyKey: `e-${u}-resvd` })).status).toBe(422);
    expect(await balanceOf(u)).toBe(0);
  });
  it('balance endpoint rejects a non-numeric user id', async () => {
    expect((await call('GET', '/v1/balance/abc')).status).toBe(400);
  });
});

describe('POST /v1/stars/pre-checkout', () => {
  const pre = (userId: number, invoicePayload: string, totalAmount: number, currency = 'XTR') =>
    post('/v1/stars/pre-checkout', { userId, invoicePayload, totalAmount, currency }).then((r) => r.json);

  it('accepts a valid pack and the Pro subscription', async () => {
    const u = uid();
    expect(await pre(u, payloadStr(u, 'points_pack', pack.id), pack.stars)).toEqual({ ok: true });
    expect(await pre(u, payloadStr(u, 'subscription', 'pro'), PRO_SUBSCRIPTION.stars)).toEqual({ ok: true });
  });
  it.each([
    ['wrong payload user', (u: number) => [u + 1, payloadStr(u, 'points_pack', pack.id), pack.stars, 'XTR']],
    ['wrong price (pack)', (u: number) => [u, payloadStr(u, 'points_pack', pack.id), pack.stars - 1, 'XTR']],
    ['wrong price (pro)', (u: number) => [u, payloadStr(u, 'subscription', 'pro'), PRO_SUBSCRIPTION.stars + 1, 'XTR']],
    ['wrong currency', (u: number) => [u, payloadStr(u, 'points_pack', pack.id), pack.stars, 'USD']],
    ['unknown pack', (u: number) => [u, payloadStr(u, 'points_pack', 'pack_9999'), pack.stars, 'XTR']],
    ['pack kind with the pro id', (u: number) => [u, payloadStr(u, 'points_pack', 'pro'), PRO_SUBSCRIPTION.stars, 'XTR']],
    ['subscription kind with a pack id', (u: number) => [u, payloadStr(u, 'subscription', pack.id), pack.stars, 'XTR']],
    ['kind item has no catalog', (u: number) => [u, payloadStr(u, 'item', 'x'), 1, 'XTR']],
    ['payload not JSON', (u: number) => [u, 'not json', pack.stars, 'XTR']],
    ['payload wrong shape', (u: number) => [u, JSON.stringify({ v: 2 }), pack.stars, 'XTR']],
  ])('rejects: %s', async (_name, mk) => {
    const [userId, payload, amount, cur] = mk(uid()) as [number, string, number, string];
    const r = await pre(userId, payload, amount, cur);
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
  });
});

describe('POST /v1/stars/paid', () => {
  it('credits the pack once, replay is a successful no-op with the original result', async () => {
    const u = uid();
    const ch = `ch-${u}`;
    const a = await post('/v1/stars/paid', paidBody(u, ch));
    const b = await post('/v1/stars/paid', paidBody(u, ch));
    expect(a).toMatchObject({ status: 200, json: { duplicate: false, kind: 'points_pack', balance: 10 } });
    expect(b).toMatchObject({ status: 200, json: { duplicate: true, entryId: a.json.entryId, balance: 10 } });
    expect(await balanceOf(u)).toBe(10);
    expect(await count(sql`select count(*) n from ledger.stars_payments where telegram_charge_id = ${ch}`)).toBe(1);
    expect(await count(sql`select count(*) n from ledger.entries where idempotency_key = ${`tgcharge:${ch}`}`)).toBe(1);
    const topics = await sql`select topic from ledger.outbox where payload->>'userId' = ${String(u)} order by id`;
    expect(topics.map((t) => t.topic).sort()).toEqual(['payment.paid.v1', 'points.changed.v1']);
  });
  it('re-validates the catalog: wrong price, wrong user, unknown item credit nothing', async () => {
    const u = uid();
    const cases = [
      { ...paidBody(u, `ch-${u}-a`), totalAmount: 1 },
      { ...paidBody(u, `ch-${u}-b`), invoicePayload: payloadStr(u + 1, 'points_pack', pack.id) },
      { ...paidBody(u, `ch-${u}-c`), invoicePayload: payloadStr(u, 'points_pack', 'nope') },
    ];
    for (const c of cases) expect((await post('/v1/stars/paid', c)).status).toBe(422);
    expect(await balanceOf(u)).toBe(0);
    expect(await count(sql`select count(*) n from ledger.stars_payments where user_id = ${u}`)).toBe(0);
  });
  it('30 concurrent identical requests -> exactly one credit', async () => {
    const u = uid();
    const ch = `ch-${u}-race`;
    const rs = await Promise.all(Array.from({ length: 30 }, () => post('/v1/stars/paid', paidBody(u, ch))));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(rs.filter((r) => r.json.duplicate === false)).toHaveLength(1);
    expect(new Set(rs.map((r) => r.json.entryId)).size).toBe(1);
    expect(await balanceOf(u)).toBe(10);
    expect(await count(sql`select count(*) n from ledger.entries where user_id = ${u}`)).toBe(1);
    expect(await count(sql`select count(*) n from ledger.stars_payments where user_id = ${u}`)).toBe(1);
  });
});

describe('subscriptions', () => {
  const subBody = (u: number, ch: string, extra: Record<string, unknown> = {}) => ({
    userId: u, telegramChargeId: ch, invoicePayload: payloadStr(u, 'subscription', 'pro'), totalAmount: PRO_SUBSCRIPTION.stars, ...extra,
  });
  const subRow = async (u: number) => (await sql`select status, current_period_end, telegram_charge_id from ledger.subscriptions where user_id = ${u}`)[0]!;

  it('renewal extends the period on the same row; replaying a charge does not extend again', async () => {
    const u = uid();
    const t1 = nowSec() + 30 * 86400;
    const t2 = t1 + 30 * 86400;
    await post('/v1/stars/paid', subBody(u, `sub-${u}-1`, { subscriptionExpirationDate: t1 }));
    expect(Math.floor((await subRow(u)).current_period_end.getTime() / 1000)).toBe(t1);
    const r = await post('/v1/stars/paid', subBody(u, `sub-${u}-2`, { subscriptionExpirationDate: t2, isRecurring: true }));
    expect(r.status).toBe(200);
    expect(Math.floor((await subRow(u)).current_period_end.getTime() / 1000)).toBe(t2);
    const again = await post('/v1/stars/paid', subBody(u, `sub-${u}-2`, { subscriptionExpirationDate: t2 + 999999 }));
    expect(again.json.duplicate).toBe(true);
    expect(Math.floor((await subRow(u)).current_period_end.getTime() / 1000)).toBe(t2);
    expect(await count(sql`select count(*) n from ledger.subscriptions where user_id = ${u}`)).toBe(1);
  });
  it('without an expiration date it defaults to now+30d, then renews +30d from the current end', async () => {
    const u = uid();
    await post('/v1/stars/paid', subBody(u, `sub-${u}-1`));
    const first = (await subRow(u)).current_period_end.getTime();
    expect(Math.abs(first - (Date.now() + 30 * 86400_000))).toBeLessThan(60_000);
    await post('/v1/stars/paid', subBody(u, `sub-${u}-2`));
    expect((await subRow(u)).current_period_end.getTime() - first).toBeGreaterThan(29.9 * 86400_000);
  });
  it('wrong subscription price is rejected and creates no subscription', async () => {
    const u = uid();
    expect((await post('/v1/stars/paid', subBody(u, `sub-${u}-x`, { totalAmount: 1 }))).status).toBe(422);
    expect(await count(sql`select count(*) n from ledger.subscriptions where user_id = ${u}`)).toBe(0);
  });
  it('expire-due expires only lapsed active subscriptions', async () => {
    const lapsed = uid();
    const live = uid();
    await post('/v1/subscriptions/expire-due', {}); // flush leftovers from other tests
    await post('/v1/stars/paid', subBody(lapsed, `sub-${lapsed}`, { subscriptionExpirationDate: nowSec() - 100 }));
    await post('/v1/stars/paid', subBody(live, `sub-${live}`, { subscriptionExpirationDate: nowSec() + 86400 }));
    expect((await post('/v1/subscriptions/expire-due', {})).json).toEqual({ expired: 1 });
    expect((await subRow(lapsed)).status).toBe('expired');
    expect((await subRow(live)).status).toBe('active');
    expect((await post('/v1/subscriptions/expire-due', {})).json).toEqual({ expired: 0 });
  });
});

describe('POST /v1/stars/refund', () => {
  const buy = async (u: number, ch: string) => post('/v1/stars/paid', paidBody(u, ch));
  const spend = (u: number, n: number, k: string) => post('/v1/entries', { userId: u, delta: -n, reason: 'spend_design', idempotencyKey: `${k}-${u}` });

  it('unspent pack: claws everything back, marks refunded, calls Telegram once', async () => {
    const u = uid();
    const ch = `rf-${u}`;
    await buy(u, ch);
    tg.calls.length = 0;
    const r = await post('/v1/stars/refund', { telegramChargeId: ch });
    expect(r.json).toMatchObject({ refunded: true, clawedBack: 10, shortfall: 0, balance: 0 });
    expect(tg.calls).toEqual([[u, ch]]);
    expect((await sql`select status from ledger.stars_payments where telegram_charge_id = ${ch}`)[0]?.status).toBe('refunded');
    // second refund is a no-op: no second Telegram call, no second clawback
    await post('/v1/entries', { userId: u, delta: 4, reason: 'admin_adjust', idempotencyKey: `rf-seed-${u}` });
    const again = await post('/v1/stars/refund', { telegramChargeId: ch });
    expect(again.json).toMatchObject({ alreadyRefunded: true });
    expect(tg.calls).toHaveLength(1);
    expect(await balanceOf(u)).toBe(4);
  });
  it('partly spent points: claws back only what is left, reports the shortfall, never negative', async () => {
    const u = uid();
    const ch = `rf-${u}`;
    await buy(u, ch);
    await spend(u, 7, 'sp');
    const r = await post('/v1/stars/refund', { telegramChargeId: ch });
    expect(r.json).toMatchObject({ refunded: true, clawedBack: 3, shortfall: 7, balance: 0 });
    expect(await balanceOf(u)).toBe(0);
  });
  it('fully spent points: nothing clawed back, shortfall is the whole pack', async () => {
    const u = uid();
    const ch = `rf-${u}`;
    await buy(u, ch);
    await spend(u, 10, 'sp');
    const r = await post('/v1/stars/refund', { telegramChargeId: ch });
    expect(r.json).toMatchObject({ clawedBack: 0, shortfall: 10, balance: 0 });
  });
  it("does not touch points from other sources", async () => {
    const u = uid();
    const ch = `rf-${u}`;
    await post('/v1/entries', { userId: u, delta: 20, reason: 'admin_adjust', idempotencyKey: `rf-other-${u}` });
    await buy(u, ch);
    await post('/v1/stars/refund', { telegramChargeId: ch });
    expect(await balanceOf(u)).toBe(20);
  });
  it('Telegram failure -> 502, nothing changes, a later retry succeeds', async () => {
    const u = uid();
    const ch = `rf-${u}`;
    await buy(u, ch);
    tg.fail = true;
    const bad = await post('/v1/stars/refund', { telegramChargeId: ch });
    tg.fail = false;
    expect(bad).toEqual({ status: 502, json: { error: 'TELEGRAM_REFUND_FAILED' } });
    expect((await sql`select status from ledger.stars_payments where telegram_charge_id = ${ch}`)[0]?.status).toBe('paid');
    expect(await balanceOf(u)).toBe(10);
    expect((await post('/v1/stars/refund', { telegramChargeId: ch })).json).toMatchObject({ refunded: true, clawedBack: 10 });
  });
  it('unknown charge -> 404 and Telegram is not called', async () => {
    tg.calls.length = 0;
    expect((await post('/v1/stars/refund', { telegramChargeId: 'does-not-exist' })).status).toBe(404);
    expect(tg.calls).toHaveLength(0);
  });
  it('refunding the charge that funds a subscription expires it; an older charge does not', async () => {
    const u = uid();
    const body = (ch: string) => ({ userId: u, telegramChargeId: ch, invoicePayload: payloadStr(u, 'subscription', 'pro'), totalAmount: PRO_SUBSCRIPTION.stars, subscriptionExpirationDate: nowSec() + 86400 });
    await post('/v1/stars/paid', body(`rs-${u}-1`));
    await post('/v1/stars/paid', body(`rs-${u}-2`));
    await post('/v1/stars/refund', { telegramChargeId: `rs-${u}-1` });
    expect((await sql`select status from ledger.subscriptions where user_id = ${u}`)[0]?.status).toBe('active');
    await post('/v1/stars/refund', { telegramChargeId: `rs-${u}-2` });
    expect((await sql`select status from ledger.subscriptions where user_id = ${u}`)[0]?.status).toBe('expired');
  });
});

describe('POST /v1/referrals', () => {
  const ref = (referrerId: number, newUserId: number) => post('/v1/referrals', { referrerId, newUserId });

  it('credits +1 once; replaying the same pair is not a second credit', async () => {
    const [a, n] = [uid(), uid()];
    expect((await ref(a, n)).json).toMatchObject({ credited: true, duplicate: false, balance: 1 });
    expect((await ref(a, n)).json).toMatchObject({ credited: true, duplicate: true, balance: 1 });
    expect(await balanceOf(a)).toBe(1);
  });
  it('refuses self-referral', async () => {
    const a = uid();
    expect((await ref(a, a)).json).toEqual({ credited: false, reason: 'SELF_REFERRAL' });
    expect(await balanceOf(a)).toBe(0);
  });
  it('first referrer wins; a second referrer for the same new user gets nothing', async () => {
    const [a, b, n] = [uid(), uid(), uid()];
    await ref(a, n);
    expect((await ref(b, n)).json).toEqual({ credited: false, reason: 'ALREADY_REFERRED' });
    expect(await balanceOf(b)).toBe(0);
  });
  it('two concurrent referrers for one new user -> exactly one credit', async () => {
    const [a, b, n] = [uid(), uid(), uid()];
    const rs = await Promise.all([ref(a, n), ref(b, n), ref(a, n), ref(b, n)]);
    expect(rs.filter((r) => r.json.credited === true && r.json.duplicate === false)).toHaveLength(1);
    expect((await balanceOf(a)) + (await balanceOf(b))).toBe(1);
  });
  it('caps credits per referrer per UTC day at 50', async () => {
    const a = uid();
    for (let i = 0; i < 50; i++) expect((await ref(a, uid())).json.credited).toBe(true);
    expect((await ref(a, uid())).json).toEqual({ credited: false, reason: 'DAILY_CAP' });
    expect(await balanceOf(a)).toBe(50);
  });
  it('rejects invalid input', async () => {
    expect((await post('/v1/referrals', { referrerId: 'x', newUserId: 1 })).status).toBe(400);
  });
});

describe('privileges', () => {
  it('connects as a non-superuser role', async () => {
    const r = await sql`select current_user u, (select rolsuper from pg_roles where rolname = current_user) su`;
    expect(r[0]).toEqual({ u: 'archajon_ledger', su: false });
  });
  it('history is append-only: the service role cannot UPDATE or DELETE entries or payments', async () => {
    const u = uid();
    await post('/v1/stars/paid', paidBody(u, `ap-${u}`));
    const denied = async (q: Promise<unknown>) => (await q.then(() => 'allowed', (e: { code?: string }) => e.code));
    expect(await denied(sql`update ledger.entries set delta = 999 where user_id = ${u}`)).toBe('42501');
    expect(await denied(sql`delete from ledger.entries where user_id = ${u}`)).toBe('42501');
    expect(await denied(sql`update ledger.stars_payments set stars = 1 where user_id = ${u}`)).toBe('42501');
    expect(await denied(sql`delete from ledger.stars_payments where user_id = ${u}`)).toBe('42501');
    expect(await balanceOf(u)).toBe(10);
  });
});

describe('real HTTP server', () => {
  let server: ReturnType<typeof serve>;
  beforeAll(async () => {
    await new Promise<void>((res) => { server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, () => res()); });
  });
  afterAll(() => server.close());
  it('listens on loopback and enforces the signature', async () => {
    const addr = server.address() as { address: string; port: number };
    expect(addr.address).toBe('127.0.0.1');
    const ts = nowSec();
    const ok = await fetch(`http://127.0.0.1:${addr.port}/health`, { headers: { 'x-internal-timestamp': String(ts), 'x-internal-signature': sign(ts, '') } });
    expect(ok.status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${addr.port}/health`)).status).toBe(401);
  });
});
