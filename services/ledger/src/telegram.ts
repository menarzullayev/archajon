/** Port to the Telegram Bot API. Tests use a fake; the HTTP implementation must never run in tests. */
export interface TelegramPort {
  /** Throws when Telegram refuses the refund. */
  refundStarPayment(userId: number, chargeId: string): Promise<void>;
  /** createInvoiceLink in Stars (XTR). Returns the t.me link. Throws on any failure; the message never contains the token. */
  /** Switches the automatic renewal of a Stars subscription off (or on). Throws on any failure. */
  setSubscriptionCanceled(userId: number, chargeId: string, canceled: boolean): Promise<void>;
  createInvoiceLink(i: { title: string; description: string; payload: string; stars: number; subscriptionPeriodSeconds?: number }): Promise<string>;
}

export function httpTelegram(botToken: string): TelegramPort {
  return {
    async refundStarPayment(userId, chargeId) {
      // The URL contains the token: never let it reach an error message or a log.
      const res = await fetch(`https://api.telegram.org/bot${botToken}/refundStarPayment`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user_id: userId, telegram_payment_charge_id: chargeId }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {
        throw new Error('telegram request failed');
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean };
      if (!res.ok || body.ok !== true) throw new Error(`telegram refused refund (HTTP ${res.status})`);
    },
    async setSubscriptionCanceled(userId, chargeId, canceled) {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/editUserStarSubscription`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user_id: userId, telegram_payment_charge_id: chargeId, is_canceled: canceled }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {
        throw new Error('telegram request failed');
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean };
      if (!res.ok || body.ok !== true) throw new Error(`telegram refused the subscription change (HTTP ${res.status})`);
    },
    async createInvoiceLink(i) {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/createInvoiceLink`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: i.title.slice(0, 32), description: i.description.slice(0, 255), payload: i.payload, provider_token: '', currency: 'XTR',
          prices: [{ label: i.title.slice(0, 32), amount: i.stars }], ...(i.subscriptionPeriodSeconds ? { subscription_period: i.subscriptionPeriodSeconds } : {}),
        }),
        signal: AbortSignal.timeout(5_000)   // two attempts (invoices.ts) must fit the API's 12 s wait,
      }).catch(() => {
        throw new Error('telegram request failed');
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown };
      if (!res.ok || body.ok !== true || typeof body.result !== 'string') throw new Error(`telegram refused the invoice (HTTP ${res.status})`);
      return body.result;
    },
  };
}
