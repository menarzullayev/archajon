import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';

const RefundBody = z.strictObject({ chargeId: z.string().min(1).max(200), reason: z.string().max(500).optional() });
const REFUND_ERRORS: Record<string, [ApiError['status'], string]> = {
  PAYMENT_NOT_FOUND: [404, 'PAYMENT_NOT_FOUND'], NOT_REFUNDABLE: [409, 'NOT_REFUNDABLE'], REFUND_WINDOW_CLOSED: [409, 'REFUND_WINDOW_CLOSED'],
  POINTS_USED: [409, 'POINTS_USED'], ALREADY_REQUESTED: [409, 'ALREADY_REQUESTED'],
};

/** What the user has bought and the Pro subscription controls. All money logic stays in the ledger. */
export function registerBilling(app: Hono<AppEnv>, { ledger }: Deps): void {
  app.get('/v1/me/entitlements', async (c) => {
    try {
      const e = await ledger.entitlements(c.get('userId'));
      return c.json({ pro: e.pro, items: e.items });
    } catch {
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // D7: the user asks for a refund of an unspent points pack; an admin approves or rejects it in the ledger
  app.post('/v1/me/refund-requests', async (c) => {
    const b = await parseBody(c, RefundBody);
    try {
      return c.json(await ledger.requestRefund(c.get('userId'), b.chargeId, b.reason), 201);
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
