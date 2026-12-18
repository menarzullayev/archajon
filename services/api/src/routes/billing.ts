import { needFeature } from '../features.ts';
import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { parseBody, parseQuery, type AppEnv, type Deps } from '../http.ts';
import { EntriesQuery } from '@archajon/shared';
import { LedgerError } from '../ledger-client.ts';

// The Mini App names the payment by its id from GET /v1/me/payments; chargeId stays for older callers. Exactly one.
export const RefundBody = z.strictObject({ chargeId: z.string().min(1).max(200).optional(), paymentId: z.number().int().positive().optional(), reason: z.string().max(500).optional() })
  .refine((b) => (b.chargeId === undefined) !== (b.paymentId === undefined), { message: 'exactly one of chargeId and paymentId' });
export const PromoBody = z.strictObject({ code: z.string().regex(/^[A-Za-z0-9_-]{4,32}$/) });
export const TransferBody = z.strictObject({ toUserId: z.number().int().positive(), amount: z.number().int().min(1).max(50), key: z.string().min(8).max(64) });
const PROMO_ERRORS: Record<string, [ApiError['status'], string]> = { PROMO_INVALID: [404, 'PROMO_INVALID'], PROMO_EXHAUSTED: [409, 'PROMO_EXHAUSTED'], PROMO_REGION: [403, 'PROMO_REGION'], EARN_LIMIT: [429, 'EARN_LIMIT'] };
export const TRANSFER_ERRORS: Record<string, [ApiError['status'], string]> = { INSUFFICIENT_POINTS: [409, 'INSUFFICIENT_POINTS'], TRANSFER_DAILY_LIMIT: [429, 'TRANSFER_DAILY_LIMIT'], TRANSFER_SELF: [422, 'TRANSFER_SELF'] };
const REFUND_ERRORS: Record<string, [ApiError['status'], string]> = {
  PAYMENT_NOT_FOUND: [404, 'PAYMENT_NOT_FOUND'], NOT_REFUNDABLE: [409, 'NOT_REFUNDABLE'], REFUND_WINDOW_CLOSED: [409, 'REFUND_WINDOW_CLOSED'],
  POINTS_USED: [409, 'POINTS_USED'], ALREADY_REQUESTED: [409, 'ALREADY_REQUESTED'],
};

/** What the user has bought and the Pro subscription controls. All money logic stays in the ledger. */
export function registerBilling(app: Hono<AppEnv>, deps: Deps): void {
  const { ledger, sql } = deps;
  // API-GAPS #13: the caller's own points history. The ledger is asked for the SESSION user only; chargeId (purchases) is what a refund request needs.
  app.get('/v1/me/transactions', async (c) => {
    const q = parseQuery(c, EntriesQuery);
    try {
      const r = await ledger.entries(c.get('userId'), q.limit, q.cursor);
      return c.json({ transactions: r.entries, nextCursor: r.nextCursor });
    } catch {
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // The refund picker: the caller's own paid, not yet refunded points packs. The ledger is asked for the SESSION user only; no charge id is returned.
  app.get('/v1/me/payments', async (c) => {
    const q = parseQuery(c, EntriesQuery);
    try {
      const r = await ledger.payments(c.get('userId'), q.limit, q.cursor);
      return c.json({ payments: r.payments, nextCursor: r.nextCursor });
    } catch {
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.get('/v1/me/balance', async (c) => {
    try {
      return c.json({ balance: await ledger.balanceOf(c.get('userId')) });
    } catch {
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.get('/v1/me/entitlements', async (c) => {
    try {
      const e = await ledger.entitlements(c.get('userId'));
      return c.json({ pro: e.pro, items: e.items });
    } catch {
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.post('/v1/me/promo', async (c) => {
    const b = await parseBody(c, PromoBody);
    const uid = c.get('userId');
    const [u] = await sql<{ country_code: string | null }[]>`select country_code from core.users where id = ${uid}`;
    try {
      return c.json(await ledger.redeemPromo(uid, b.code, u?.country_code ?? undefined));
    } catch (e) {
      if (e instanceof LedgerError) { const m = PROMO_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // D6: a friend gift of points. The recipient must be a real, not banned, other user; the daily limit is the ledger's
  app.post('/v1/me/transfers', async (c) => {
    const b = await parseBody(c, TransferBody);
    const uid = c.get('userId');
    await needFeature(deps, 'send_points');
    if (b.toUserId === uid) throw new ApiError(422, 'TRANSFER_SELF');
    const [to] = await sql<{ banned_at: Date | null }[]>`select banned_at from core.users where id = ${b.toUserId} and deleted_at is null`;
    if (!to || to.banned_at) throw new ApiError(404, 'NOT_FOUND');
    try {
      return c.json(await ledger.transfer({ fromUserId: uid, toUserId: b.toUserId, amount: b.amount, idempotencyKey: `tr:${uid}:${b.key}` }));
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = TRANSFER_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // D7: the user asks for a refund of an unspent points pack; an admin approves or rejects it in the ledger
  app.post('/v1/me/refund-requests', async (c) => {
    const b = await parseBody(c, RefundBody);
    try {
      return c.json(await ledger.requestRefund(c.get('userId'), b.paymentId !== undefined ? { paymentId: b.paymentId } : { chargeId: b.chargeId! }, b.reason), 201);
    } catch (e) {
      if (e instanceof LedgerError) { const m = REFUND_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // stops the automatic renewal; Pro stays valid until the paid period ends
  app.delete('/v1/me/subscription', async (c) => {
    try {
      return c.json(await ledger.cancelSubscription(c.get('userId')));
    } catch (e) {
      if (e instanceof LedgerError && e.code === 'NO_ACTIVE_SUBSCRIPTION') throw new ApiError(404, 'NO_ACTIVE_SUBSCRIPTION');
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });
}
