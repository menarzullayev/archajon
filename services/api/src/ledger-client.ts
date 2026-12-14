import { createHmac } from 'node:crypto';
import { InvoiceResponse, type InvoiceRequest } from '@archajon/shared';

/** The ledger answered with an error code the caller may act on (UNKNOWN_ITEM, TOO_MANY_OPEN_INVOICES ...). */
export class LedgerError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`ledger: ${code}`);
    this.name = 'LedgerError';
  }
}

/** Port to services/ledger. Only what the API needs; the ledger owns anti-fraud and idempotency. */
export interface LedgerClient {
  /** Credit the referrer for a genuinely new user. Idempotent on the ledger side (key ref:<referrer>:<newUser>). */
  creditReferral(args: { referrerId: number; newUserId: number }): Promise<void>;
  /** Asks the ledger for a Stars invoice. The ledger decides the price; throws LedgerError for 4xx answers. */
  createInvoice(req: InvoiceRequest): Promise<InvoiceResponse>;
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

  async createInvoice(req: InvoiceRequest): Promise<InvoiceResponse> {
    const rawBody = JSON.stringify(req);
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}/v1/invoices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, rawBody) },
      body: rawBody,
      signal: AbortSignal.timeout(12_000),   // Telegram is called inside
    });
    const json = (await res.json().catch(() => ({}))) as { error?: unknown };
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && typeof json.error === 'string') throw new LedgerError(res.status, json.error);
      throw new Error(`ledger responded ${res.status}`);
    }
    return InvoiceResponse.parse(json);
  }
}
