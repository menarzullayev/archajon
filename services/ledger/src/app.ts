import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { routePath } from 'hono/route';
import { recordError } from '@archajon/shared/error-digest';
import type { Sql, TransactionSql } from 'postgres';
import { z } from 'zod';
import {
  ApplyEntryRequest, CREDIT_ONLY_ENTRY_REASONS, EntriesQuery, ENTRY_REASONS, EventSchemas, InvoiceRequest, LEDGER_ERRORS, POINT_EARN, PRO_SUBSCRIPTION,
  PromoRedeemRequest, ACTION_PACKS, LOOK_PAID_ITEM_IDS, POINT_COSTS, POINT_PACKS, PRICES_VERSION, REFUND_WINDOW_DAYS, RefundDecisionInput, RefundRequestByPaymentInput, RefundRequestInput, SpendRefundRequest, SpendRequest, TransferRequest, GiftCreateRequest, GiftClaimRequest, lookProductPrice, type EventTopic,
} from '@archajon/shared';
import { createInvoice, resolveInvoice } from './invoices.js';
import { refundSpend, spend } from './spend.js';
import type { TelegramPort } from './telegram.js';

export interface Deps {
  sql: Sql;
  hmacKey: string;
  telegram: TelegramPort;
}

const REFERRAL_DAILY_CAP = 50;
const HMAC_WINDOW_SECONDS = 30;
const GIFT_CODE = /^[A-Za-z0-9_-]{12}$/;

const PreCheckoutBody = z.object({
  userId: z.number().int().positive(),
  invoicePayload: z.string().max(1000),
  totalAmount: z.number().int(),
  currency: z.string().max(8),
});
const PaidBody = z.object({
  userId: z.number().int().positive(),
  telegramChargeId: z.string().min(1).max(200),
  providerChargeId: z.string().max(200).optional(),
  invoicePayload: z.string().max(1000),
  totalAmount: z.number().int(),
  subscriptionExpirationDate: z.number().int().positive().optional(),
  isRecurring: z.boolean().optional(),
});
const FraudReviewBody = z.strictObject({ reviewedBy: z.number().int().positive(), status: z.enum(['confirmed', 'dismissed']) });
const SubscriptionCancelBody = z.strictObject({ userId: z.number().int().positive() });
const RefundBody = z.object({ telegramChargeId: z.string().min(1).max(200) });
const ReferralBody = z.object({ referrerId: z.number().int().positive(), newUserId: z.number().int().positive() });
const UserIdParam = z.coerce.number().int().positive();
const PromoCreateBody = z.strictObject({
  code: z.string().regex(/^[A-Z0-9_-]{4,32}$/), rewardPoints: z.number().int().min(1).max(100),
  maxUses: z.number().int().min(1).nullable(), validTo: z.iso.datetime().nullable(), createdBy: z.number().int().positive(),
});
const PromoOffBody = z.strictObject({ by: z.number().int().positive() });
const PricesSyncBody = z.strictObject({ pricesVersion: z.string().min(1).max(32), by: z.number().int().positive() });

async function applyEntry(q: TransactionSql, userId: number, delta: number, reason: string, ref: string | null, key: string) {
  const rows = await q<{ entry_id: string; balance: string; duplicate: boolean }[]>`
    select * from ledger.apply_entry(${userId}::bigint, ${delta}::bigint, ${reason}, ${ref}, ${key})`;
  const r = rows[0];
  if (!r) throw new Error('apply_entry returned no row');
  return { entryId: Number(r.entry_id), balance: Number(r.balance), duplicate: r.duplicate };
}

/** D7 "unused": the pack's points are untouched when the user has no spending (negative entry) after the credit. No credit entry = nothing to give back. */
async function pointsUsed(q: TransactionSql, userId: number, chargeId: string): Promise<boolean> {
  const credit = (await q<{ id: string }[]>`select id from ledger.entries where idempotency_key = ${`tgcharge:${chargeId}`} and user_id = ${userId}`)[0];
  if (!credit) return true;
  const later = await q`select 1 from ledger.entries where user_id = ${userId} and id > ${credit.id} and delta < 0 limit 1`;
  return later.length > 0;
}

async function emit<T extends EventTopic>(q: TransactionSql, topic: T, payload: unknown) {
  const valid = EventSchemas[topic].parse(payload);
  await q`insert into ledger.outbox(topic, payload) values (${topic}, ${q.json(valid)})`;
}

async function emitPoints(q: TransactionSql, userId: number, delta: number, balance: number, reason: string) {
  await emit(q, 'points.changed.v1', { userId, delta, balance, reason });
}

/** "POST /v1/spend": the route PATTERN of the handler (or middleware) that failed, never the real path (decision 47). */
export function routeLabel(c: Context<any>): string {
  try { return `${c.req.method} ${routePath(c) || 'unmatched'}`; } catch { return `${c.req.method} unmatched`; }
}

function pgCode(e: unknown): string | undefined {
  return typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : undefined;
}

type Env = { Variables: { raw: string } };

export function createApp({ sql, hmacKey, telegram }: Deps) {
  const app = new Hono<Env>();

  // Every route, /health included, needs a valid HMAC over `${timestamp}.${rawBody}`.
  app.use('*', async (c, next) => {
    const raw = await c.req.text();
    const ts = c.req.header('x-internal-timestamp') ?? '';
    const sig = c.req.header('x-internal-signature') ?? '';
    const deny = () => c.json({ error: 'UNAUTHORIZED' }, 401);
    if (!/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(sig)) return deny();
    if (Math.abs(Date.now() / 1000 - Number(ts)) > HMAC_WINDOW_SECONDS) return deny();
    const expected = createHmac('sha256', hmacKey).update(`${ts}.${raw}`).digest();
    if (!timingSafeEqual(Buffer.from(sig, 'hex'), expected)) return deny();
    c.set('raw', raw);
    await next();
  });

  app.onError((e, c) => {
    const code = pgCode(e);
    if (code === LEDGER_ERRORS.INSUFFICIENT_POINTS) return c.json({ error: 'INSUFFICIENT_POINTS' }, 409);
    if (code === LEDGER_ERRORS.ZERO_DELTA) return c.json({ error: 'ZERO_DELTA' }, 422);
    if (code === LEDGER_ERRORS.EARN_LIMIT) return c.json({ error: 'EARN_LIMIT' }, 429);
    if (code === LEDGER_ERRORS.PROMO_INVALID) return c.json({ error: 'PROMO_INVALID' }, 404);
    if (code === LEDGER_ERRORS.PROMO_EXHAUSTED) return c.json({ error: 'PROMO_EXHAUSTED' }, 409);
    if (code === LEDGER_ERRORS.PROMO_REGION) return c.json({ error: 'PROMO_REGION' }, 403);
    if (code === LEDGER_ERRORS.TRANSFER_SELF) return c.json({ error: 'TRANSFER_SELF' }, 422);
    if (code === LEDGER_ERRORS.TRANSFER_DAILY_LIMIT) return c.json({ error: 'TRANSFER_DAILY_LIMIT' }, 429);
    if (code === LEDGER_ERRORS.GIFT_NOT_FOUND) return c.json({ error: 'GIFT_NOT_FOUND' }, 404);
    if (code === LEDGER_ERRORS.GIFT_CLAIMED) return c.json({ error: 'GIFT_CLAIMED' }, 409);
    if (code === LEDGER_ERRORS.GIFT_SELF) return c.json({ error: 'GIFT_SELF' }, 422);
    if (code === LEDGER_ERRORS.GIFT_EXPIRED) return c.json({ error: 'GIFT_EXPIRED' }, 410);
    // Decision 47: the mapped codes above are the expected outcomes; what reaches here is unexpected and goes to the owner's grouped digest (class and SQLSTATE and the route pattern only).
    recordError('ledger', e, routeLabel(c));
    // Log the error class and SQLSTATE only: messages may carry user data or connection details.
    console.error('ledger internal error', e instanceof Error ? e.name : 'unknown', code ?? '');
    return c.json({ error: 'INTERNAL' }, 500);
  });

  const body = <S extends z.ZodType>(c: Context<Env>, schema: S): z.infer<S> | null => {
    let json: unknown;
    try {
      json = JSON.parse(c.get('raw'));
    } catch {
      return null;
    }
    const r = schema.safeParse(json);
    return r.success ? r.data : null;
  };
  const bad = (c: Context<Env>) => c.json({ error: 'BAD_REQUEST' }, 400);

  app.get('/health', async (c) => {
    try {
      await sql`select 1`;
      return c.json({ ok: true, db: 'up' });
    } catch {
      return c.json({ ok: false, db: 'down' }, 503);
    }
  });

  app.post('/v1/entries', async (c) => {
    let raw: unknown;
    try {
      raw = JSON.parse(c.get('raw'));
    } catch {
      return bad(c);
    }
    // Zero is reported as its own error, not as a generic validation failure.
    if (typeof raw === 'object' && raw !== null && (raw as { delta?: unknown }).delta === 0) {
      return c.json({ error: 'ZERO_DELTA' }, 422);
    }
    const p = ApplyEntryRequest.safeParse(raw);
    if (!p.success) return bad(c);
    // Policy (ARCHA.22 L02): this endpoint books only a few reasons. Spends have /v1/spend (priced by the ledger), packs come from verified
    // payments, refunds/referrals/promo/transfers have their own endpoints. Credits-only reasons cannot take points away.
    const { userId, delta, reason, ref, idempotencyKey } = p.data;
    if (!(ENTRY_REASONS as readonly string[]).includes(reason)) return c.json({ error: 'RESERVED_REASON' }, 422);
    if ((CREDIT_ONLY_ENTRY_REASONS as readonly string[]).includes(reason) && delta < 0) return c.json({ error: 'CREDIT_ONLY_REASON' }, 422);
    const res = await sql.begin(async (tx) => {
      const r = await applyEntry(tx, userId, delta, reason, ref ?? null, idempotencyKey);
      if (!r.duplicate) {
        await emitPoints(tx, userId, delta, r.balance, reason);
        // a manual correction always leaves a trace of who/what/why
        if (reason === 'admin_adjust') await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('admin_adjust', 'user', ${String(userId)}, ${tx.json({ delta, ref: ref ?? null, key: idempotencyKey, balance: r.balance } as never)})`;
      }
      return r;
    });
    return c.json(res);
  });

  // A promo code pays once per user (the key is code + user); the earn limit still applies.
  app.post('/v1/promo/redeem', async (c) => {
    const b = body(c, PromoRedeemRequest);
    if (!b) return bad(c);
    const code = b.code.toUpperCase();
    const r = await sql.begin(async (tx) => {
      const [x] = await tx<{ balance: string; duplicate: boolean }[]>`select * from ledger.redeem_promo(${code}, ${b.userId}, ${`promo:${code}:${b.userId}`}, ${b.country?.toUpperCase() ?? null})`;
      if (!x!.duplicate) {
        const [p] = await tx<{ reward_points: number }[]>`select reward_points from ledger.promo_codes where code = ${code}`;
        await emitPoints(tx, b.userId, p!.reward_points, Number(x!.balance), 'promo_redeem');
      }
      return x!;
    });
    return c.json({ balance: Number(r.balance), duplicate: r.duplicate });
  });

  // decision 92 A: a gift link. The points leave the sender now (held); the first other person to claim gets them; unclaimed ones come back by the sweeper.
  app.post('/v1/gifts', async (c) => {
    const b = body(c, GiftCreateRequest);
    if (!b) return bad(c);
    const [r] = await sql.begin(async (tx) => {
      const out = await tx<{ gift_code: string; gift_expires_at: Date; gift_balance: string; gift_duplicate: boolean }[]>`select * from ledger.create_gift_link(${b.fromUserId}, ${b.amount}, ${b.idempotencyKey}, ${randomBytes(9).toString('base64url')})`;
      if (!out[0]!.gift_duplicate) await emitPoints(tx, b.fromUserId, -b.amount, Number(out[0]!.gift_balance), 'gift_hold');
      return out;
    });
    return c.json({ code: r!.gift_code, expiresAt: new Date(r!.gift_expires_at).toISOString(), balance: Number(r!.gift_balance), duplicate: r!.gift_duplicate });
  });

  app.get('/v1/gifts/:code', async (c) => {
    const code = c.req.param('code');
    if (!GIFT_CODE.test(code)) return c.json({ error: 'GIFT_NOT_FOUND' }, 404);
    const [g] = await sql<{ amount: number; status: 'open' | 'claimed' | 'expired'; expires_at: Date; from_user: number; to_user: number | null }[]>`select amount, status, expires_at, from_user, to_user from ledger.gift_links where code = ${code}`;
    if (!g) return c.json({ error: 'GIFT_NOT_FOUND' }, 404);
    const status = g.status === 'open' && new Date(g.expires_at).getTime() <= Date.now() ? 'expired' : g.status;
    return c.json({ amount: g.amount, status, expiresAt: new Date(g.expires_at).toISOString(), fromUserId: Number(g.from_user), toUserId: g.to_user === null ? null : Number(g.to_user) });
  });

  app.post('/v1/gifts/:code/claim', async (c) => {
    const code = c.req.param('code');
    const b = body(c, GiftClaimRequest);
    if (!b || !GIFT_CODE.test(code)) return bad(c);
    const [r] = await sql.begin(async (tx) => {
      const out = await tx<{ gift_amount: number; gift_balance: string; gift_duplicate: boolean }[]>`select * from ledger.claim_gift_link(${code}, ${b.userId})`;
      if (!out[0]!.gift_duplicate) {
        await emitPoints(tx, b.userId, out[0]!.gift_amount, Number(out[0]!.gift_balance), 'gift_claim');
        // decision 102 B: the sender is told that the gift was taken (no identity of the claimer)
        const [from] = await tx<{ from_user: number }[]>`select from_user from ledger.gift_links where code = ${code}`;
        await emit(tx, 'gift_link.claimed.v1', { code, fromUserId: Number(from!.from_user), amount: out[0]!.gift_amount });
      }
      return out;
    });
    return c.json({ amount: r!.gift_amount, balance: Number(r!.gift_balance), duplicate: r!.gift_duplicate });
  });

  // D6: transfers are in V1 with a 50 points/day limit per sender (enforced in the database). Fraud flags watch for funnels.
  app.post('/v1/transfers', async (c) => {
    const b = body(c, TransferRequest);
    if (!b) return bad(c);
    const [r] = await sql.begin(async (tx) => {
      const out = await tx<{ from_balance: string; duplicate: boolean }[]>`select * from ledger.transfer_points(${b.fromUserId}, ${b.toUserId}, ${b.amount}, ${b.idempotencyKey})`;
      if (!out[0]!.duplicate) await emitPoints(tx, b.fromUserId, -b.amount, Number(out[0]!.from_balance), 'transfer_out');
      return out;
    });
    return c.json({ balance: Number(r!.from_balance), duplicate: r!.duplicate });
  });

  // What costs what right now (the same catalogue spend and invoices read), the rates used only to show approximate local prices, and revenue.
  app.get('/v1/prices', async (c) => {
    const rows = await sql`select item_id, kind, points, stars from ledger.price_catalog where valid_from <= now() and (valid_to is null or valid_to > now()) order by kind, item_id`;
    return c.json({ prices: rows.map((r) => ({ itemId: r.item_id, kind: r.kind, points: r.points, stars: r.stars })) });
  });
  app.get('/v1/rates', async (c) => {
    const rows = await sql`select currency, per_star, approximate, updated_at from ledger.currency_rates order by currency`;
    return c.json({ rates: rows.map((r) => ({ currency: r.currency, perStar: Number(r.per_star), approximate: r.approximate, updatedAt: r.updated_at })) });
  });
  app.get('/v1/reports/revenue', async (c) => {
    const q = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse({ from: c.req.query('from'), to: c.req.query('to') });
    if (!q.success || q.data.from > q.data.to) return bad(c);
    const rev = await sql`select day, kind, payments, stars from ledger.v_revenue_daily where day between ${q.data.from} and ${q.data.to} order by day, kind`;
    const ref = await sql`select day, kind, refunds, stars from ledger.v_refunds_daily where day between ${q.data.from} and ${q.data.to} order by day, kind`;
    return c.json({
      revenue: rev.map((r) => ({ day: r.day, kind: r.kind, payments: Number(r.payments), stars: Number(r.stars) })),
      refunds: ref.map((r) => ({ day: r.day, kind: r.kind, refunds: Number(r.refunds), stars: Number(r.stars) })),
    });
  });

  // ARCHA.30 admin side: subscription report, promo codes, price catalogue. Every change leaves a ledger.audit_log row (who, what).
  app.get('/v1/reports/subscriptions', async (c) => {
    const rows = await sql`select month, kind, events from ledger.v_subscriptions_monthly order by month desc, kind limit 72`;
    return c.json({ subscriptions: rows.map((r) => ({ month: String(r.month instanceof Date ? r.month.toISOString().slice(0, 10) : r.month), kind: String(r.kind), events: Number(r.events) })) });
  });
  app.get('/v1/promo-codes', async (c) => {
    const rows = await sql`select code, reward_points, max_uses, used, valid_to, active from ledger.promo_codes order by valid_from desc, code limit 200`;
    return c.json({ promos: rows.map((r) => ({ code: r.code, rewardPoints: r.reward_points, maxUses: r.max_uses, used: r.used, validTo: r.valid_to ? new Date(r.valid_to).toISOString() : null, active: r.active })) });
  });
  app.post('/v1/promo-codes', async (c) => {
    const b = body(c, PromoCreateBody);
    if (!b) return bad(c);
    const out = await sql.begin(async (tx) => {
      const r = await tx`insert into ledger.promo_codes(code, reward_points, max_uses, valid_to) values (${b.code}, ${b.rewardPoints}, ${b.maxUses}, ${b.validTo}) on conflict (code) do nothing returning code`;
      if (r.length === 0) return false;
      await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('promo_create', 'promo', ${b.code}, ${tx.json({ rewardPoints: b.rewardPoints, maxUses: b.maxUses, validTo: b.validTo, by: b.createdBy } as never)})`;
      return true;
    });
    return out ? c.json({ code: b.code }, 201) : c.json({ error: 'PROMO_EXISTS' }, 409);
  });
  app.post('/v1/promo-codes/:code/deactivate', async (c) => {
    const code = z.string().regex(/^[A-Z0-9_-]{4,32}$/).safeParse(c.req.param('code'));
    const b = body(c, PromoOffBody);
    if (!code.success || !b) return bad(c);
    const out = await sql.begin(async (tx) => {
      const r = await tx`update ledger.promo_codes set active = false where code = ${code.data} returning code`;
      if (r.length === 0) return false;
      await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('promo_deactivate', 'promo', ${code.data}, ${tx.json({ by: b.by } as never)})`;
      return true;
    });
    return out ? c.json({ code: code.data, active: false }) : c.json({ error: 'PROMO_INVALID' }, 404);
  });
  // Makes the catalogue equal the snapshot of packages/shared this ledger was released with. A caller that wants another version is refused:
  // a price change is a code change first (PRICES_VERSION + docs/shared/prices.json), this call only applies it.
  app.post('/v1/prices/sync', async (c) => {
    const b = body(c, PricesSyncBody);
    if (!b) return bad(c);
    if (b.pricesVersion !== PRICES_VERSION) return c.json({ error: 'PRICES_VERSION_MISMATCH' }, 409);
    type Want = { itemId: string; kind: 'points_pack' | 'point_cost' | 'subscription' | 'look'; points: number | null; stars: number | null };
    const wants: Want[] = [
      ...[...POINT_PACKS, ...ACTION_PACKS].map((p) => ({ itemId: p.id, kind: 'points_pack' as const, points: p.points, stars: p.stars })),
      ...Object.entries(POINT_COSTS).map(([id, points]) => ({ itemId: id, kind: 'point_cost' as const, points, stars: null })),
      { itemId: PRO_SUBSCRIPTION.id, kind: 'subscription', points: null, stars: PRO_SUBSCRIPTION.stars },
      ...LOOK_PAID_ITEM_IDS.map((itemId) => { const p = lookProductPrice(itemId)!; return { itemId, kind: 'look' as const, points: p.points, stars: p.stars }; }),
    ];
    const changes = await sql.begin(async (tx) => {
      const done: { itemId: string; kind: string; from: { points: number | null; stars: number | null } | null; to: { points: number | null; stars: number | null } }[] = [];
      for (const w of wants) {
        const [cur] = await tx<{ points: number | null; stars: number | null }[]>`select points, stars from ledger.price_catalog where item_id = ${w.itemId} and valid_from <= now() and (valid_to is null or valid_to > now())`;
        if (cur && cur.points === w.points && cur.stars === w.stars) continue;
        if (cur) await tx`update ledger.price_catalog set valid_to = now() where item_id = ${w.itemId} and valid_from <= now() and (valid_to is null or valid_to > now())`;
        await tx`insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values (${w.itemId}, ${w.kind}, ${w.points}, ${w.stars}, now())`;
        done.push({ itemId: w.itemId, kind: w.kind, from: cur ?? null, to: { points: w.points, stars: w.stars } });
      }
      if (done.length > 0) await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('prices_sync', 'catalogue', ${PRICES_VERSION}, ${tx.json({ by: b.by, changes: done } as never)})`;
      return done;
    });
    return c.json({ version: PRICES_VERSION, changes });
  });

  app.get('/v1/balance/:userId', async (c) => {
    const id = UserIdParam.safeParse(c.req.param('userId'));
    if (!id.success) return bad(c);
    const rows = await sql<{ balance: string }[]>`select balance from ledger.accounts where user_id = ${id.data}`;
    return c.json({ userId: id.data, balance: Number(rows[0]?.balance ?? 0) });
  });

  // API-GAPS #13: the person's own entries, newest first, keyset by id (`cursor` = the `nextCursor` of the previous page). The API asks for the SESSION user only.
  app.get('/v1/entries/:userId', async (c) => {
    const id = UserIdParam.safeParse(c.req.param('userId'));
    const q = EntriesQuery.safeParse(c.req.query());
    if (!id.success || !q.success) return bad(c);
    const rows = await sql<{ id: string; delta: string; balance_after: string; reason: string; idempotency_key: string; created_at: Date }[]>`
      select id, delta, balance_after, reason, idempotency_key, created_at from ledger.entries
       where user_id = ${id.data} and (${q.data.cursor ?? null}::bigint is null or id < ${q.data.cursor ?? null}::bigint)
       order by id desc limit ${q.data.limit + 1}`;
    const page = rows.slice(0, q.data.limit);
    return c.json({
      userId: id.data,
      entries: page.map((r) => ({
        id: Number(r.id), delta: Number(r.delta), balanceAfter: Number(r.balance_after), reason: r.reason,
        // the Telegram charge id the person needs for a refund request (only purchases carry one)
        chargeId: r.idempotency_key.startsWith('tgcharge:') ? r.idempotency_key.slice('tgcharge:'.length) : null,
        createdAt: r.created_at.toISOString(),
      })),
      nextCursor: rows.length > q.data.limit ? Number(page[page.length - 1]!.id) : null,
    });
  });

  // ARCHA.51c: what a person earned from referrals (counts and points only; never who). The API asks for the SESSION user only.
  app.get('/v1/referrals/:userId', async (c) => {
    const id = UserIdParam.safeParse(c.req.param('userId'));
    if (!id.success) return bad(c);
    const [r] = await sql<{ n: string; pts: string }[]>`select count(*) as n, coalesce(sum(delta), 0) as pts from ledger.entries where user_id = ${id.data} and reason = 'referral' and delta > 0`;
    return c.json({ userId: id.data, credited: Number(r?.n ?? 0), points: Number(r?.pts ?? 0) });
  });

  app.post('/v1/stars/pre-checkout', async (c) => {
    const b = body(c, PreCheckoutBody);
    if (!b) return bad(c);
    const v = await resolveInvoice(sql, b.userId, b.invoicePayload, b.totalAmount, b.currency, { forPayment: false });
    return c.json(v.ok ? { ok: true } : { ok: false, error: v.error });
  });

  app.post('/v1/stars/paid', async (c) => {
    const b = body(c, PaidBody);
    if (!b) return bad(c);
    const chargeId = b.telegramChargeId;

    const res = await sql.begin(async (tx) => {
      const v = await resolveInvoice(tx, b.userId, b.invoicePayload, b.totalAmount, 'XTR', { forPayment: true });
      if (!v.ok) return { invalid: v.error } as const;
      const { item } = v;
      let kind = item.kind === 'gift' || item.kind === 'design' || item.kind === 'letter_unlock' ? 'item' : item.kind;
      if (item.kind === 'look') kind = 'item';
      const ins = await tx<{ id: string }[]>`
        insert into ledger.stars_payments(telegram_charge_id, provider_charge_id, user_id, invoice_payload, stars, kind)
        values (${chargeId}, ${b.providerChargeId ?? null}, ${b.userId}, ${b.invoicePayload}, ${b.totalAmount}, ${kind})
        on conflict (telegram_charge_id) do nothing returning id`;
      // A concurrent identical insert blocks above until the first commits, so a replay always sees the original rows.
      if (ins.length === 0) return replay(tx, chargeId);

      let out: Record<string, unknown>;
      if (item.kind === 'points_pack') {
        const r = await applyEntry(tx, b.userId, item.points, 'purchase_pack', `pack:${item.itemId}`, `tgcharge:${chargeId}`);
        await emitPoints(tx, b.userId, item.points, r.balance, 'purchase_pack');
        out = { duplicate: false, kind: item.kind, entryId: r.entryId, balance: r.balance };
      } else if (item.kind === 'subscription') {
        const exp = b.subscriptionExpirationDate ?? null;
        const [before] = await tx<{ status: string }[]>`select status from ledger.subscriptions where user_id = ${b.userId} for update`;
        const sub = await tx<{ current_period_end: Date }[]>`
          insert into ledger.subscriptions(user_id, plan, telegram_charge_id, current_period_end, status)
          values (${b.userId}, 'pro', ${chargeId},
                  coalesce(to_timestamp(${exp}::bigint), now() + make_interval(secs => ${PRO_SUBSCRIPTION.periodSeconds})), 'active')
          on conflict (user_id) do update set
            telegram_charge_id = excluded.telegram_charge_id,
            status = 'active',
            updated_at = now(),
            current_period_end = case when ${exp}::bigint is not null then excluded.current_period_end
              else greatest(ledger.subscriptions.current_period_end, now()) + make_interval(secs => ${PRO_SUBSCRIPTION.periodSeconds}) end
          returning current_period_end`;
        await tx`insert into ledger.subscription_events(user_id, kind, charge_id, period_end) values (${b.userId}, ${before && before.status !== 'expired' ? 'renewed' : 'started'}, ${chargeId}, ${sub[0]!.current_period_end})`;
        // while Pro is paid, the standard designs are included (D3); they are taken back when the subscription ends
        await tx`insert into ledger.entitlements(user_id, item_id, source) values (${b.userId}, 'all_tree_designs', 'subscription'), (${b.userId}, 'all_card_designs', 'subscription') on conflict do nothing`;
        out = { duplicate: false, kind: item.kind, currentPeriodEnd: sub[0]?.current_period_end };
      } else if (item.kind === 'design') {
        // ARCHA.61: a premium card design is owned for good (the same payment again is stopped by stars_payments above)
        await tx`insert into ledger.entitlements(user_id, item_id, source) values (${b.userId}, ${item.itemId}, 'stars') on conflict do nothing`;
        out = { duplicate: false, kind: 'item', design: item.designId };
      } else if (item.kind === 'look') {
        // tree workshop look: owned for good once paid; the look_all bundle opens every look
        const lookItem = item.itemId;
        await tx`insert into ledger.entitlements(user_id, item_id, source) values (${b.userId}, ${lookItem}, 'stars') on conflict do nothing`;
        out = { duplicate: false, kind: 'item', look: item.itemId };
      } else if (item.kind === 'letter_unlock') {
        // ARCHA.63 M9: an early opening: the worker opens the letter(s) in core from this event; the ledger only records the payment
        await emit(tx, 'letter.unlock_paid.v1', { ownerId: item.ownerId, letterId: item.letterId, chargeId, stars: b.totalAmount, ...(item.link ? { link: true } : {}) });
        out = { duplicate: false, kind: 'item', letterId: item.letterId };
      } else {
        // a virtual gift: the order row (and its gift.paid event) is written by the database function
        const [o] = await tx<{ id: string }[]>`select ledger.record_gift_order(${item.treeId}::uuid, ${b.userId}, ${item.ownerId}, ${item.giftId}, ${chargeId}) as id`;
        out = { duplicate: false, kind: 'item', orderId: o!.id };
      }
      await emit(tx, 'payment.paid.v1', { userId: b.userId, kind, stars: b.totalAmount, chargeId });
      if (v.invoiceId) await tx`update ledger.invoices set status = 'paid', paid_at = coalesce(paid_at, now()) where id = ${v.invoiceId}`;
      await tx`insert into ledger.payment_events(type, telegram_charge_id, user_id, raw, processed_at)
               values ('paid', ${chargeId}, ${b.userId}, ${tx.json({ stars: b.totalAmount, kind, item: item.itemId, invoiceId: v.invoiceId } as never)}, now()) on conflict do nothing`;
      return out;
    });
    if ('invalid' in res) return c.json({ error: 'INVALID_PAYMENT', detail: res.invalid }, 422);
    return c.json(res);
  });

  const spendDeps = { applyEntry, onCharged: emitPoints };
  app.post('/v1/spend', async (c) => {
    let raw: unknown; try { raw = JSON.parse(c.get('raw')); } catch { return bad(c); }
    const p = SpendRequest.safeParse(raw);
    if (!p.success) return bad(c);
    const r = await spend(sql, spendDeps, p.data);
    if (!r.ok) return c.json({ error: r.error }, r.code);
    const { ok: _ok, ...out } = r;
    return c.json(out);
  });
  app.post('/v1/spend/refund', async (c) => {
    let raw: unknown; try { raw = JSON.parse(c.get('raw')); } catch { return bad(c); }
    const p = SpendRefundRequest.safeParse(raw);
    if (!p.success) return bad(c);
    const r = await refundSpend(sql, spendDeps, p.data);
    if (!r.ok) return c.json({ error: r.error }, r.code);
    const { ok: _ok, ...out } = r;
    return c.json(out);
  });

  // Fraud flags are raised by ledger.scan_fraud(); a person reviews them here (D4: nothing is blocked automatically).
  app.get('/v1/fraud-flags', async (c) => {
    const status = c.req.query('status') ?? 'open';
    if (!['open', 'confirmed', 'dismissed'].includes(status)) return bad(c);
    const rows = await sql`select id, user_id, kind, score, details, status, created_at from ledger.fraud_flags where status = ${status} order by score desc, id limit 100`;
    return c.json({ flags: rows.map((r) => ({ id: Number(r.id), userId: Number(r.user_id), kind: r.kind, score: r.score, details: r.details, status: r.status, createdAt: r.created_at })) });
  });
  app.post('/v1/fraud-flags/:id/review', async (c) => {
    const id = UserIdParam.safeParse(c.req.param('id'));
    const b = body(c, FraudReviewBody);
    if (!id.success || !b) return bad(c);
    const out = await sql.begin(async (tx) => {
      const rows = await tx`update ledger.fraud_flags set status = ${b.status}, reviewed_by = ${b.reviewedBy}, reviewed_at = now() where id = ${id.data} and status = 'open' returning user_id, kind`;
      if (rows.length === 0) return null;
      await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('fraud_review', 'user', ${String(rows[0]!.user_id)}, ${tx.json({ flag: id.data, kind: rows[0]!.kind, status: b.status, by: b.reviewedBy } as never)})`;
      return rows[0];
    });
    return out ? c.json({ reviewed: true, status: b.status }) : c.json({ error: 'FLAG_NOT_OPEN' }, 404);
  });

  app.post('/v1/invoices', async (c) => {
    const parsed = InvoiceRequest.safeParse(JSON.parse(c.get('raw') || 'null'));
    if (!parsed.success) return bad(c);
    const r = await createInvoice({ sql, createLink: (i) => telegram.createInvoiceLink(i) }, parsed.data);
    if (!r.ok) return c.json({ error: r.error }, r.code);
    return c.json({ invoiceId: r.invoiceId, link: r.link, stars: r.stars, expiresAt: r.expiresAt }, 201);
  });

  async function replay(tx: TransactionSql, chargeId: string) {
    const pay = (await tx<{ user_id: string; kind: string }[]>`
      select user_id, kind from ledger.stars_payments where telegram_charge_id = ${chargeId}`)[0];
    if (!pay) throw new Error('replay: payment row missing');
    if (pay.kind === 'points_pack') {
      const e = (await tx<{ id: string; balance_after: string }[]>`
        select id, balance_after from ledger.entries where idempotency_key = ${`tgcharge:${chargeId}`}`)[0];
      return { duplicate: true, kind: pay.kind, entryId: Number(e?.id), balance: Number(e?.balance_after) };
    }
    if (pay.kind === 'item') {
      const o = (await tx<{ id: string }[]>`select id from ledger.gift_orders where telegram_charge_id = ${chargeId}`)[0];
      if (o) return { duplicate: true, kind: 'item', orderId: o.id };
      const d = (await tx<{ item_id: string }[]>`select i.item_id from ledger.stars_payments p join ledger.invoices i on i.payload = p.invoice_payload where p.telegram_charge_id = ${chargeId} and left(i.item_id, 12) = 'card_design_'`)[0];
      const l = (await tx<{ item_id: string }[]>`select i.item_id from ledger.stars_payments p join ledger.invoices i on i.payload = p.invoice_payload where p.telegram_charge_id = ${chargeId} and left(i.item_id, 5) = 'look_'`)[0];
      return { duplicate: true, kind: 'item', ...(d ? { design: d.item_id.slice('card_design_'.length) } : {}), ...(l ? { look: l.item_id } : {}) };
    }
    const s = (await tx<{ current_period_end: Date }[]>`
      select current_period_end from ledger.subscriptions where user_id = ${pay.user_id}`)[0];
    return { duplicate: true, kind: pay.kind, currentPeriodEnd: s?.current_period_end };
  }

  // Telegram is called while the payment row is locked, so two concurrent refunds cannot both reach it.
  const executeRefund = (chargeId: string) =>
    sql.begin(async (tx) => {
      const pay = (await tx<{ user_id: string; kind: string; status: string; invoice_payload: string; stars: number }[]>`
        select user_id, kind, status, invoice_payload, stars from ledger.stars_payments
        where telegram_charge_id = ${chargeId} for update`)[0];
      if (!pay) return { code: 404, json: { error: 'PAYMENT_NOT_FOUND' } } as const;
      if (pay.status === 'refunded') return { code: 200, json: { refunded: true, alreadyRefunded: true } } as const;
      const userId = Number(pay.user_id);
      try {
        await telegram.refundStarPayment(userId, chargeId);
      } catch {
        return { code: 502, json: { error: 'TELEGRAM_REFUND_FAILED' } } as const;
      }
      await tx`update ledger.stars_payments set status = 'refunded', refunded_at = now() where telegram_charge_id = ${chargeId}`;

      let clawedBack = 0;
      let shortfall = 0;
      let balance: number | undefined;
      if (pay.kind === 'points_pack') {
        // what this payment credited is what is owed back (works for invoice-backed and legacy payloads alike)
        const credited = await tx<{ delta: string }[]>`select delta from ledger.entries where idempotency_key = ${`tgcharge:${chargeId}`}`;
        const owed = Number(credited[0]?.delta ?? 0);
        // Lock the account so the available balance cannot change between the read and the clawback.
        const acc = await tx<{ balance: string }[]>`select balance from ledger.accounts where user_id = ${userId} for update`;
        const available = Number(acc[0]?.balance ?? 0);
        clawedBack = Math.min(owed, available);
        shortfall = owed - clawedBack;
        balance = available;
        if (clawedBack > 0) {
          const r = await applyEntry(tx, userId, -clawedBack, 'refund', `refund:${chargeId}`, `refund:${chargeId}`);
          balance = r.balance;
          await emitPoints(tx, userId, -clawedBack, r.balance, 'refund');
        }
      } else if (pay.kind === 'item') {
        // a refunded premium card design is taken back; any other item is a gift order
        const d = (await tx<{ item_id: string }[]>`select item_id from ledger.invoices where payload = ${pay.invoice_payload} and left(item_id, 12) = 'card_design_'`)[0];
        if (d) await tx`delete from ledger.entitlements where user_id = ${userId} and item_id = ${d.item_id} and source = 'stars'`;
        else {
          const l = (await tx<{ item_id: string }[]>`select item_id from ledger.invoices where payload = ${pay.invoice_payload} and left(item_id, 5) = 'look_'`)[0];
          if (l) await tx`delete from ledger.entitlements where user_id = ${userId} and item_id = ${l.item_id} and source = 'stars'`;
          else await tx`select ledger.refund_gift_order(${chargeId})`;
        }
      } else if (pay.kind === 'subscription') {
        // Only end the subscription if this charge is the one currently funding it.
        const ended = await tx`update ledger.subscriptions set status = 'expired', current_period_end = least(current_period_end, now()), updated_at = now()
                 where user_id = ${userId} and telegram_charge_id = ${chargeId} returning current_period_end`;
        await tx`insert into ledger.subscription_events(user_id, kind, charge_id, period_end) values (${userId}, 'refunded', ${chargeId}, ${ended[0]?.current_period_end ?? null})`;
        if (ended.length > 0) await tx`delete from ledger.entitlements where user_id = ${userId} and source = 'subscription'`;
      }
      await emit(tx, 'payment.refunded.v1', { userId, chargeId, kind: pay.kind, stars: pay.stars });
      await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('refund', 'payment', ${chargeId}, ${tx.json({ userId, kind: pay.kind, stars: pay.stars, clawedBack, shortfall } as never)})`;
      return { code: 200, json: { refunded: true, alreadyRefunded: false, clawedBack, shortfall, balance } } as const;
    });

  app.post('/v1/stars/refund', async (c) => {
    const b = body(c, RefundBody);
    if (!b) return bad(c);
    const out = await executeRefund(b.telegramChargeId);
    return c.json(out.json, out.code);
  });

  // The refund picker: the person's own paid, not yet refunded points packs. Ids only: the charge id never leaves the ledger.
  app.get('/v1/payments/:userId', async (c) => {
    const id = UserIdParam.safeParse(c.req.param('userId'));
    const q = EntriesQuery.safeParse(c.req.query());
    if (!id.success || !q.success) return bad(c);
    const rows = await sql<{ id: string; stars: number; points: string | null; requested: boolean; created_at: Date }[]>`
      select p.id, p.stars, e.delta as points, p.created_at,
             exists (select 1 from ledger.refund_requests r where r.charge_id = p.telegram_charge_id and r.status in ('requested','approved','refund_pending')) as requested
        from ledger.stars_payments p left join ledger.entries e on e.idempotency_key = 'tgcharge:' || p.telegram_charge_id and e.user_id = p.user_id
       where p.user_id = ${id.data} and p.status = 'paid' and p.kind = 'points_pack' and (${q.data.cursor ?? null}::bigint is null or p.id < ${q.data.cursor ?? null}::bigint)
       order by p.id desc limit ${q.data.limit + 1}`;
    const page = rows.slice(0, q.data.limit);
    return c.json({
      userId: id.data,
      payments: page.map((r) => ({ id: Number(r.id), stars: r.stars, points: r.points === null ? null : Number(r.points), requested: r.requested, createdAt: r.created_at.toISOString() })),
      nextCursor: rows.length > q.data.limit ? Number(page[page.length - 1]!.id) : null,
    });
  });

  // D7: the user asks, an admin decides. Only an unspent points pack, only inside the window, one active request per payment.
  app.post('/v1/refund-requests', async (c) => {
    const b = body(c, RefundRequestInput.or(RefundRequestByPaymentInput));
    if (!b) return bad(c);
    const out = await sql.begin(async (tx) => {
      const pay = (await tx<{ user_id: string; kind: string; status: string; created_at: Date; telegram_charge_id: string }[]>`
        select user_id, kind, status, created_at, telegram_charge_id from ledger.stars_payments
         where ${'paymentId' in b ? tx`id = ${b.paymentId}` : tx`telegram_charge_id = ${b.telegramChargeId}`} for update`)[0];
      if (!pay || Number(pay.user_id) !== b.userId) return { code: 404, json: { error: 'PAYMENT_NOT_FOUND' } } as const;
      const charge = pay.telegram_charge_id;
      if (pay.status !== 'paid' || pay.kind !== 'points_pack') return { code: 409, json: { error: 'NOT_REFUNDABLE' } } as const;
      if (Date.now() - pay.created_at.getTime() > REFUND_WINDOW_DAYS * 86_400_000) return { code: 409, json: { error: 'REFUND_WINDOW_CLOSED' } } as const;
      if (await pointsUsed(tx, b.userId, charge)) return { code: 409, json: { error: 'POINTS_USED' } } as const;
      const open = await tx`select id from ledger.refund_requests where charge_id = ${charge} and status in ('requested','approved','refund_pending')`;
      if (open.length > 0) return { code: 409, json: { error: 'ALREADY_REQUESTED', id: Number(open[0]!.id) } } as const;
      const [r] = await tx<{ id: string }[]>`insert into ledger.refund_requests(charge_id, user_id, reason) values (${charge}, ${b.userId}, ${b.reason ?? null}) returning id`;
      return { code: 201, json: { id: Number(r!.id), status: 'requested' } } as const;
    });
    return c.json(out.json, out.code);
  });

  app.get('/v1/refund-requests', async (c) => {
    const status = c.req.query('status') ?? 'requested';
    if (!['requested', 'approved', 'rejected', 'refund_pending', 'refunded', 'failed'].includes(status)) return bad(c);
    const rows = await sql`select id, charge_id, user_id, reason, status, decided_by, created_at from ledger.refund_requests where status = ${status} order by id limit 100`;
    return c.json({ requests: rows.map((r) => ({ id: Number(r.id), telegramChargeId: r.charge_id, userId: Number(r.user_id), reason: r.reason, status: r.status, decidedBy: r.decided_by === null ? null : Number(r.decided_by), createdAt: r.created_at })) });
  });

  // Approve = requested -> refund_pending (once, under a row lock) -> Telegram refund -> refunded | failed. A request stuck in refund_pending
  // (a crash between the steps) is finished by approving it again: the refund itself is idempotent.
  app.post('/v1/refund-requests/:id/decision', async (c) => {
    const id = UserIdParam.safeParse(c.req.param('id'));
    const b = body(c, RefundDecisionInput);
    if (!id.success || !b) return bad(c);
    const step = await sql.begin(async (tx) => {
      const r = (await tx<{ charge_id: string; user_id: string; status: string }[]>`select charge_id, user_id, status from ledger.refund_requests where id = ${id.data} for update`)[0];
      if (!r) return { code: 404, json: { error: 'REQUEST_NOT_FOUND' } } as const;
      const userId = Number(r.user_id);
      if (b.decision === 'approve' && r.status === 'refund_pending') return { code: 200, run: r.charge_id, userId } as const;
      if (r.status !== 'requested') return { code: 409, json: { error: 'NOT_PENDING', status: r.status } } as const;
      if (b.decision === 'reject') {
        await tx`update ledger.refund_requests set status = 'rejected', decided_by = ${b.decidedBy}, decided_at = now(), updated_at = now() where id = ${id.data}`;
        await emit(tx, 'refund.rejected.v1', { userId, chargeId: r.charge_id });
        await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('refund_reject', 'payment', ${r.charge_id}, ${tx.json({ request: id.data, by: b.decidedBy } as never)})`;
        return { code: 200, json: { id: id.data, status: 'rejected' } } as const;
      }
      if (await pointsUsed(tx, userId, r.charge_id)) return { code: 409, json: { error: 'POINTS_USED' } } as const;
      await tx`update ledger.refund_requests set status = 'refund_pending', decided_by = ${b.decidedBy}, decided_at = now(), updated_at = now() where id = ${id.data}`;
      await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('refund_approve', 'payment', ${r.charge_id}, ${tx.json({ request: id.data, by: b.decidedBy } as never)})`;
      return { code: 200, run: r.charge_id, userId } as const;
    });
    if (!('run' in step)) return c.json(step.json, step.code);
    const done = await executeRefund(step.run);
    const ok = done.code === 200;
    await sql`update ledger.refund_requests set status = ${ok ? 'refunded' : 'failed'}, updated_at = now() where id = ${id.data} and status = 'refund_pending'`;
    return c.json(ok ? { id: id.data, status: 'refunded', ...done.json } : { id: id.data, status: 'failed', error: (done.json as { error?: string }).error }, ok ? 200 : done.code);
  });

  app.post('/v1/subscriptions/expire-due', async (c) => {
    const [r] = await sql<{ n: number }[]>`select ledger.expire_due_subscriptions() as n`;
    return c.json({ expired: r!.n });
  });

  // The user asked to stop renewing: Telegram stops charging; Pro stays valid until the paid period ends.
  app.post('/v1/subscriptions/cancel', async (c) => {
    const b = body(c, SubscriptionCancelBody);
    if (!b) return bad(c);
    const out = await sql.begin(async (tx) => {
      const [s] = await tx<{ telegram_charge_id: string; status: string; current_period_end: Date }[]>`
        select telegram_charge_id, status, current_period_end from ledger.subscriptions where user_id = ${b.userId} for update`;
      if (!s || s.status === 'expired' || s.current_period_end <= new Date()) return { code: 404, json: { error: 'NO_ACTIVE_SUBSCRIPTION' } } as const;
      if (s.status === 'cancelled') return { code: 200, json: { cancelled: true, duplicate: true, validUntil: s.current_period_end } } as const;
      try {
        await telegram.setSubscriptionCanceled(b.userId, s.telegram_charge_id, true);
      } catch {
        return { code: 502, json: { error: 'TELEGRAM_SUBSCRIPTION_FAILED' } } as const;
      }
      await tx`update ledger.subscriptions set status = 'cancelled', updated_at = now() where user_id = ${b.userId}`;
      await tx`insert into ledger.subscription_events(user_id, kind, charge_id, period_end) values (${b.userId}, 'cancelled', ${s.telegram_charge_id}, ${s.current_period_end})`;
      return { code: 200, json: { cancelled: true, duplicate: false, validUntil: s.current_period_end } } as const;
    });
    return c.json(out.json, out.code);
  });

  // What the user has: Pro (derived from the subscription, not stored) and everything they own.
  app.get('/v1/entitlements/:userId', async (c) => {
    const id = UserIdParam.safeParse(c.req.param('userId'));
    if (!id.success) return bad(c);
    const [s] = await sql<{ status: string; current_period_end: Date; active: boolean }[]>`
      select status, current_period_end, (status in ('active','cancelled') and current_period_end > now()) as active from ledger.subscriptions where user_id = ${id.data}`;
    const items = await sql<{ item_id: string; source: string }[]>`select item_id, source from ledger.entitlements where user_id = ${id.data} order by item_id`;
    return c.json({
      userId: id.data,
      pro: { active: !!s?.active, ...(s?.active ? { until: s.current_period_end, renews: s.status === 'active' } : {}) },
      items: items.map((i) => ({ id: i.item_id, source: i.source })),
    });
  });

  app.post('/v1/referrals', async (c) => {
    const b = body(c, ReferralBody);
    if (!b) return bad(c);
    const { referrerId, newUserId } = b;
    if (referrerId === newUserId) return c.json({ credited: false, reason: 'SELF_REFERRAL' });
    const key = `ref:${referrerId}:${newUserId}`;

    const res = await sql.begin(async (tx) => {
      // Serialize per new user and per referrer so "first wins" and the daily cap hold under concurrency.
      await tx`select pg_advisory_xact_lock(hashtext(${`refnew:${newUserId}`}))`;
      await tx`select pg_advisory_xact_lock(hashtext(${`refref:${referrerId}`}))`;

      const prior = await tx<{ ref: string }[]>`
        select ref from ledger.entries where reason = 'referral' and split_part(ref, ':', 3) = ${String(newUserId)} limit 1`;
      if (prior[0]) {
        // The same pair again is a replay; a different referrer lost the race.
        if (prior[0].ref !== key) return { credited: false, reason: 'ALREADY_REFERRED' };
        const r = await applyEntry(tx, referrerId, POINT_EARN.referral, 'referral', key, key);
        return { credited: true, duplicate: true, balance: r.balance };
      }
      const cap = await tx<{ n: string }[]>`
        select count(*) as n from ledger.entries
        where user_id = ${referrerId} and reason = 'referral'
          and created_at >= (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC')`;
      if (Number(cap[0]?.n ?? 0) >= REFERRAL_DAILY_CAP) return { credited: false, reason: 'DAILY_CAP' };

      const r = await applyEntry(tx, referrerId, POINT_EARN.referral, 'referral', key, key);
      await emitPoints(tx, referrerId, POINT_EARN.referral, r.balance, 'referral');
      return { credited: true, duplicate: r.duplicate, balance: r.balance };
    });
    return c.json(res);
  });

  return app;
}
