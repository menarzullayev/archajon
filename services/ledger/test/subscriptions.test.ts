import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PRO_SUBSCRIPTION } from '@archajon/shared';
import { admin, balanceOf, call, count, post, sql, tg, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(() => { tg.cancels.length = 0; tg.failCancel = false; tg.calls.length = 0; tg.fail = false; });

const payload = (u: number) => JSON.stringify({ v: 1, kind: 'subscription', itemId: 'pro', userId: u });
const subscribe = (u: number, charge: string, exp?: number) => post('/v1/stars/paid', { userId: u, telegramChargeId: charge, invoicePayload: payload(u), totalAmount: PRO_SUBSCRIPTION.stars, ...(exp ? { subscriptionExpirationDate: exp } : {}) });
const events = async (u: number) => (await sql<{ kind: string }[]>`select kind from ledger.subscription_events where user_id = ${u} order by id`).map((e) => e.kind);
const items = async (u: number) => (await sql<{ item_id: string; source: string }[]>`select item_id, source from ledger.entitlements where user_id = ${u} order by item_id`).map((e) => `${e.item_id}:${e.source}`);
const entitlements = (u: number) => call('GET', `/v1/entitlements/${u}`);
const endNow = (u: number) => admin`update ledger.subscriptions set current_period_end = now() - interval '1 minute' where user_id = ${u}`;

describe('Pro lifecycle', () => {
  it('first payment: subscription + "started" + the standard designs; renewal: "renewed", nothing duplicated', async () => {
    const u = uid();
    await subscribe(u, `ch-${u}-1`);
    expect(await events(u)).toEqual(['started']);
    expect(await items(u)).toEqual(['all_card_designs:subscription', 'all_tree_designs:subscription']);
    const e = (await entitlements(u)).json;
    expect(e.pro).toMatchObject({ active: true, renews: true });
    expect(new Date(e.pro.until).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    await subscribe(u, `ch-${u}-2`);
    expect(await events(u)).toEqual(['started', 'renewed']);
    expect(await items(u)).toHaveLength(2);
    await subscribe(u, `ch-${u}-2`);   // replay of the same charge
    expect(await events(u)).toEqual(['started', 'renewed']);
  });

  it('a user without Pro gets pro.active = false and only what they bought', async () => {
    const u = uid();
    const e = (await entitlements(u)).json;
    expect(e).toEqual({ userId: u, pro: { active: false }, items: [] });
    expect((await call('GET', '/v1/entitlements/abc')).status).toBe(400);
  });

  it('Pro covers single tree designs (no charge, ALREADY_OWNED), but not premium 3D ones; owning "all designs" by points covers them too', async () => {
    const u = uid(); await post('/v1/entries', { userId: u, delta: 30, reason: 'admin_adjust', idempotencyKey: `seed-${u}-pro` });
    await subscribe(u, `ch-${u}-d`);
    expect((await post('/v1/spend', { userId: u, itemId: 'design', idempotencyKey: `buy-${u}-1`, ref: 'pine' })).json).toEqual({ error: 'ALREADY_OWNED' });
    expect((await post('/v1/spend', { userId: u, itemId: 'premium_3d_design', idempotencyKey: `buy-${u}-2`, ref: 'snow' })).json).toMatchObject({ charged: 8 });
    const v = uid(); await post('/v1/entries', { userId: v, delta: 30, reason: 'admin_adjust', idempotencyKey: `seed-${v}-all` });
    await post('/v1/spend', { userId: v, itemId: 'all_tree_designs', idempotencyKey: `buy-${v}-1` });
    expect((await post('/v1/spend', { userId: v, itemId: 'design', idempotencyKey: `buy-${v}-2`, ref: 'pine' })).json).toEqual({ error: 'ALREADY_OWNED' });
    expect(await balanceOf(v)).toBe(25);
  });

  it('cancel: Telegram stops renewing, Pro stays valid until the paid period ends, the history says so; a second cancel does nothing', async () => {
    const u = uid();
    await subscribe(u, `ch-${u}-c`);
    const a = await post('/v1/subscriptions/cancel', { userId: u });
    expect(a.json).toMatchObject({ cancelled: true, duplicate: false });
    expect(tg.cancels).toEqual([[u, `ch-${u}-c`, true]]);
    expect((await entitlements(u)).json.pro).toMatchObject({ active: true, renews: false });
    expect(await events(u)).toEqual(['started', 'cancelled']);
    expect((await post('/v1/subscriptions/cancel', { userId: u })).json).toMatchObject({ cancelled: true, duplicate: true });
    expect(tg.cancels).toHaveLength(1);
    expect((await sql`select ledger.is_pro(${u}) as p`)[0]!.p).toBe(true);
  });

  it('cancel without a subscription is 404; when Telegram refuses nothing changes', async () => {
    const u = uid();
    expect((await post('/v1/subscriptions/cancel', { userId: u })).json).toEqual({ error: 'NO_ACTIVE_SUBSCRIPTION' });
    await subscribe(u, `ch-${u}-f`);
    tg.failCancel = true;
    expect((await post('/v1/subscriptions/cancel', { userId: u })).json).toEqual({ error: 'TELEGRAM_SUBSCRIPTION_FAILED' });
    expect((await entitlements(u)).json.pro.renews).toBe(true);
    expect(await events(u)).toEqual(['started']);
    expect((await post('/v1/subscriptions/cancel', { userId: u, extra: 1 })).status).toBe(400);
  });

  it('20 parallel cancels reach Telegram once', async () => {
    const u = uid(); await subscribe(u, `ch-${u}-p`);
    const rs = await Promise.all(Array.from({ length: 20 }, () => post('/v1/subscriptions/cancel', { userId: u })));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(tg.cancels).toHaveLength(1);
    expect(await events(u)).toEqual(['started', 'cancelled']);
  });

  it('when the period ends: active and cancelled subscriptions expire once, the Pro designs go, designs bought with points stay', async () => {
    const a = uid(); const b = uid(); const live = uid();
    for (const u of [a, b, live]) await subscribe(u, `ch-${u}-e`);
    await post('/v1/subscriptions/cancel', { userId: b });
    await post('/v1/entries', { userId: a, delta: 10, reason: 'admin_adjust', idempotencyKey: `seed-${a}-e` });
    await post('/v1/spend', { userId: a, itemId: 'premium_3d_design', idempotencyKey: `own-${a}`, ref: 'frost' });
    await endNow(a); await endNow(b);
    const r = await post('/v1/subscriptions/expire-due', {});
    expect(r.json.expired).toBeGreaterThanOrEqual(2);
    expect((await entitlements(a)).json.pro).toEqual({ active: false });
    expect(await events(a)).toEqual(['started', 'expired']);
    expect(await events(b)).toEqual(['started', 'cancelled', 'expired']);
    expect(await items(a)).toEqual(['design3d:frost:points']);
    expect(await items(b)).toEqual([]);
    expect((await entitlements(live)).json.pro.active).toBe(true);
    expect((await post('/v1/subscriptions/expire-due', {})).json.expired).toBe(0);   // nothing is expired twice
    expect(await events(a)).toEqual(['started', 'expired']);
  });

  it('subscribing again after expiry is a new "started" and the designs return', async () => {
    const u = uid(); await subscribe(u, `ch-${u}-1`); await endNow(u);
    await post('/v1/subscriptions/expire-due', {});
    expect((await entitlements(u)).json.pro.active).toBe(false);
    await subscribe(u, `ch-${u}-2`);
    expect(await events(u)).toEqual(['started', 'expired', 'started']);
    expect(await items(u)).toHaveLength(2);
  });

  it('refunding the subscription charge ends Pro, records "refunded" and takes the Pro designs back', async () => {
    const u = uid(); await subscribe(u, `ch-${u}-r`);
    expect((await post('/v1/stars/refund', { telegramChargeId: `ch-${u}-r` })).json).toMatchObject({ refunded: true });
    expect(await events(u)).toEqual(['started', 'refunded']);
    expect(await items(u)).toEqual([]);
    expect((await entitlements(u)).json.pro.active).toBe(false);
  });

  it('expiring 20 times at once records "expired" once per user', async () => {
    const u = uid(); await subscribe(u, `ch-${u}-x`); await endNow(u);
    await Promise.all(Array.from({ length: 20 }, () => post('/v1/subscriptions/expire-due', {})));
    expect(await events(u)).toEqual(['started', 'expired']);
    expect(await count(sql`select count(*) n from ledger.subscription_events where user_id = ${u} and kind = 'expired'`)).toBe(1);
  });
});

describe('period arithmetic', () => {
  it('a renewal without a Telegram date adds 30 days on top of what is left, not on top of today', async () => {
    const u = uid();
    await subscribe(u, `ch-${u}-pa1`); await subscribe(u, `ch-${u}-pa2`);
    const days = (new Date((await entitlements(u)).json.pro.until).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(59); expect(days).toBeLessThan(61);
  });
  it('Pro ends the moment the paid period ends, even before the sweep has marked it expired', async () => {
    const u = uid();
    await subscribe(u, `ch-${u}-pe1`);
    expect((await entitlements(u)).json.pro.active).toBe(true);
    await endNow(u);
    expect((await entitlements(u)).json.pro.active).toBe(false);
  });
});
