import { createHmac } from 'node:crypto';

/** Port to services/ledger. Only what the API needs; the ledger owns anti-fraud and idempotency. */
export interface LedgerClient {
  /** Credit the referrer for a genuinely new user. Idempotent on the ledger side (key ref:<referrer>:<newUser>). */
  creditReferral(args: { referrerId: number; newUserId: number }): Promise<void>;
}

/** HMAC over `${timestamp}.${rawBody}` (see ARCHITECTURE.md rule 1). timestamp = unix seconds. */
export function signInternal(key: string, timestamp: string, rawBody: string): string {
  return createHmac('sha256', key).update(`${timestamp}.${rawBody}`).digest('hex');
}

export class HttpLedgerClient implements LedgerClient {
  constructor(
    private readonly baseUrl: string,
    private readonly hmacKey: string,
    private readonly now: () => number = Date.now,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async creditReferral({ referrerId, newUserId }: { referrerId: number; newUserId: number }): Promise<void> {
    const rawBody = JSON.stringify({ referrerId, newUserId, idempotencyKey: `ref:${referrerId}:${newUserId}` });
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}/v1/referrals`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Internal-Timestamp': timestamp,
        'X-Internal-Signature': signInternal(this.hmacKey, timestamp, rawBody),
      },
      body: rawBody,
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`ledger responded ${res.status}`);
  }
}
