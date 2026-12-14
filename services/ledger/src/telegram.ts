/** Port to the Telegram Bot API. Tests use a fake; the HTTP implementation must never run in tests. */
export interface TelegramPort {
  /** Throws when Telegram refuses the refund. */
  refundStarPayment(userId: number, chargeId: string): Promise<void>;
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
  };
}
