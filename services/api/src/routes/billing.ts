import type { Hono } from 'hono';
import { ApiError } from '../errors.ts';
import type { AppEnv, Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';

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
