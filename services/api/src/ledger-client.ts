import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { ApplyEntryResponse, EntitlementsResponse, EntriesResponse, GiftClaimResponse, GiftCreateResponse, GiftInfoResponse, InvoiceResponse, PaymentsResponse, ReferralSummaryResponse, SpendResponse, type ApplyEntryRequest, type GiftCreateRequest, type InvoiceRequest, type SpendRefundRequest, type SpendRequest } from '@archajon/shared';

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
  /** Charges points for an item at the ledger's price; `idempotencyKey` identifies this purchase (replays are free). Throws LedgerError (INSUFFICIENT_POINTS 409, ALREADY_OWNED 409, UNKNOWN_ITEM 404 ...). */
  spend(req: SpendRequest): Promise<SpendResponse>;
  /** Pro status and everything the user owns. */
  entitlements(userId: number): Promise<EntitlementsResponse>;
  /** Switches Pro auto-renewal off; Pro stays valid until the paid period ends. */
  cancelSubscription(userId: number): Promise<{ cancelled: true; validUntil: string }>;
  /** The user's points balance. */
  balanceOf(userId: number): Promise<number>;
  /** Redeems a promo code (once per user). */
  redeemPromo(userId: number, code: string, country?: string): Promise<{ balance: number; duplicate: boolean }>;
  /** D6: points from one user to another, 50 a day per sender. */
  transfer(req: { fromUserId: number; toUserId: number; amount: number; idempotencyKey: string }): Promise<{ balance: number; duplicate: boolean }>;
  /** decision 92 A: holds the points in a new gift link (same key = same link). Throws LedgerError (INSUFFICIENT_POINTS 409, TRANSFER_DAILY_LIMIT 429). */
  createGift(req: GiftCreateRequest): Promise<GiftCreateResponse>;
  /** decision 92 A: the first other person to claim gets the points. Throws LedgerError (GIFT_NOT_FOUND 404, GIFT_CLAIMED 409, GIFT_SELF 422, GIFT_EXPIRED 410). */
  claimGift(code: string, userId: number): Promise<GiftClaimResponse>;
  /** decision 92 A: what a link is worth and whether it is still open. Throws LedgerError (GIFT_NOT_FOUND 404). */
  giftInfo(code: string): Promise<GiftInfoResponse>;
  /** D7: the user asks to have an unspent points pack refunded; an admin decides later. */
  requestRefund(userId: number, ref: { chargeId: string } | { paymentId: number }, reason?: string): Promise<{ id: number; status: 'requested' }>;
  /** One page of the person's paid, not yet refunded points packs, newest first (ids only, no charge ids). */
  payments(userId: number, limit: number, cursor?: number): Promise<PaymentsResponse>;
  /** One page of the person's points history, newest first (`cursor` = nextCursor of the previous page). */
  entries(userId: number, limit: number, cursor?: number): Promise<EntriesResponse>;
  /** Gives a spend back when the paid work failed. Idempotent. */
  refundSpend(req: SpendRefundRequest): Promise<{ credited: number; balance: number; duplicate: boolean }>;
  /** ARCHA.51c: books a free grant (daily_gift / daily_task) under the caller's idempotency key; a replay answers duplicate:true. */
  credit(req: ApplyEntryRequest): Promise<ApplyEntryResponse>;
  /** ARCHA.51c: how many referral credits the person got and their points. */
  referralSummary(userId: number): Promise<ReferralSummaryResponse>;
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

  private async post<T>(path: string, body: unknown, schema: { parse(x: unknown): T }, timeoutMs: number): Promise<T> {
    const rawBody = JSON.stringify(body);
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, rawBody) },
      body: rawBody,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: unknown };
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && typeof json.error === 'string') throw new LedgerError(res.status, json.error);
      throw new Error(`ledger responded ${res.status}`);
    }
    return schema.parse(json);
  }

  createInvoice(req: InvoiceRequest): Promise<InvoiceResponse> { return this.post('/v1/invoices', req, InvoiceResponse, 12_000); }   // Telegram is called inside
  async entitlements(userId: number): Promise<EntitlementsResponse> {
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}/v1/entitlements/${userId}`, { headers: { 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, '') }, signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`ledger responded ${res.status}`);
    return EntitlementsResponse.parse(await res.json());
  }
  async balanceOf(userId: number): Promise<number> {
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}/v1/balance/${userId}`, { headers: { 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, '') }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error(`ledger responded ${res.status}`);
    return z.object({ balance: z.number().int().min(0) }).parse(await res.json()).balance;
  }
  async entries(userId: number, limit: number, cursor?: number): Promise<EntriesResponse> {
    const timestamp = String(Math.floor(this.now() / 1000));
    const qs = `?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`;
    const res = await this.fetchImpl(`${this.baseUrl}/v1/entries/${userId}${qs}`, { headers: { 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, '') }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error(`ledger responded ${res.status}`);
    return EntriesResponse.parse(await res.json());
  }
  async payments(userId: number, limit: number, cursor?: number): Promise<PaymentsResponse> {
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}/v1/payments/${userId}?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`, { headers: { 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, '') }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error(`ledger responded ${res.status}`);
    return PaymentsResponse.parse(await res.json());
  }
  credit(req: ApplyEntryRequest): Promise<ApplyEntryResponse> { return this.post('/v1/entries', req, ApplyEntryResponse, 5_000); }
  async referralSummary(userId: number): Promise<ReferralSummaryResponse> {
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}/v1/referrals/${userId}`, { headers: { 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, '') }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error(`ledger responded ${res.status}`);
    return ReferralSummaryResponse.parse(await res.json());
  }
  cancelSubscription(userId: number) { return this.post('/v1/subscriptions/cancel', { userId }, z.object({ cancelled: z.literal(true), validUntil: z.string() }), 12_000); }
  redeemPromo(userId: number, code: string, country?: string) {
    return this.post('/v1/promo/redeem', { userId, code, ...(country ? { country } : {}) }, z.object({ balance: z.number().int(), duplicate: z.boolean() }), 5_000);
  }
  transfer(req: { fromUserId: number; toUserId: number; amount: number; idempotencyKey: string }) {
    return this.post('/v1/transfers', req, z.object({ balance: z.number().int(), duplicate: z.boolean() }), 5_000);
  }
  createGift(req: GiftCreateRequest): Promise<GiftCreateResponse> { return this.post('/v1/gifts', req, GiftCreateResponse, 5_000); }
  claimGift(code: string, userId: number): Promise<GiftClaimResponse> { return this.post(`/v1/gifts/${code}/claim`, { userId }, GiftClaimResponse, 5_000); }
  async giftInfo(code: string): Promise<GiftInfoResponse> {
    const timestamp = String(Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(`${this.baseUrl}/v1/gifts/${code}`, { headers: { 'X-Internal-Timestamp': timestamp, 'X-Internal-Signature': signInternal(this.hmacKey, timestamp, '') }, signal: AbortSignal.timeout(5_000) });
    const json = (await res.json().catch(() => ({}))) as { error?: unknown };
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500 && typeof json.error === 'string') throw new LedgerError(res.status, json.error);
      throw new Error(`ledger responded ${res.status}`);
    }
    return GiftInfoResponse.parse(json);
  }
  requestRefund(userId: number, ref: { chargeId: string } | { paymentId: number }, reason?: string) {
    return this.post('/v1/refund-requests', { userId, ...('chargeId' in ref ? { telegramChargeId: ref.chargeId } : { paymentId: ref.paymentId }), ...(reason ? { reason } : {}) }, z.object({ id: z.number().int(), status: z.literal('requested') }), 5_000);
  }
  spend(req: SpendRequest): Promise<SpendResponse> { return this.post('/v1/spend', req, SpendResponse, 5_000); }
  refundSpend(req: SpendRefundRequest): Promise<{ credited: number; balance: number; duplicate: boolean }> {
    return this.post('/v1/spend/refund', req, z.object({ credited: z.number().int().min(0), balance: z.number().int().min(0), duplicate: z.boolean() }), 5_000);
  }
}
