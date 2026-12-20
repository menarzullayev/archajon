import { z } from 'zod';
import { LANGS } from './i18n/index.js';

/** Internal HTTP contract of services/ledger. Callers must send a stable idempotency key; replays return the original result. */
export const LEDGER_REASONS = [
  'referral', 'signup_bonus', 'purchase_pack', 'subscription_grant', 'spend_design', 'spend_video',
  'spend_ai_image', 'spend_retry', 'refund', 'admin_adjust', 'daily_marathon', 'promo_redeem', 'transfer_in', 'transfer_out', 'achievement', 'spend_letter_unlock', 'spend_ai_video',
  'daily_gift', 'daily_task', 'spend_pro', 'marathon_invites', 'spend_look', 'group_game',
  'gift_hold', 'gift_claim', 'gift_refund',
] as const;

export const ApplyEntryRequest = z.object({
  userId: z.number().int().positive(),
  delta: z.number().int().refine((n) => n !== 0, 'delta must not be 0').refine((n) => Math.abs(n) <= 100_000, 'delta out of range'),
  reason: z.enum(LEDGER_REASONS),
  ref: z.string().max(200).optional(),
  idempotencyKey: z.string().min(8).max(200),
});
export type ApplyEntryRequest = z.infer<typeof ApplyEntryRequest>;

export const ApplyEntryResponse = z.object({
  entryId: z.number().int(),
  balance: z.number().int().min(0),
  duplicate: z.boolean(),
});
export type ApplyEntryResponse = z.infer<typeof ApplyEntryResponse>;

export const LEDGER_ERRORS = {
  INSUFFICIENT_POINTS: 'AJ001', ZERO_DELTA: 'AJ002', EARN_LIMIT: 'AJ004', PROMO_INVALID: 'AJ006', PROMO_EXHAUSTED: 'AJ007', TRANSFER_SELF: 'AJ008', TRANSFER_DAILY_LIMIT: 'AJ009', PROMO_REGION: 'AJ012',
  GIFT_NOT_FOUND: 'AJ018', GIFT_CLAIMED: 'AJ019', GIFT_SELF: 'AJ020', GIFT_EXPIRED: 'AJ021',
} as const;

/** Stars invoice payload we put into sendInvoice/createInvoiceLink; the ledger validates it again on pre_checkout_query. */
export const InvoicePayload = z.object({
  v: z.literal(1),
  kind: z.enum(['points_pack', 'subscription', 'item']),
  itemId: z.string().min(1).max(64),
  userId: z.number().int().positive(),
});
export type InvoicePayload = z.infer<typeof InvoicePayload>;

/** POST /v1/referrals. The ledger derives the idempotency key itself (`ref:<referrer>:<newUser>`); first referrer wins, 50 credits/day cap. */
export const ReferralRequest = z.object({
  referrerId: z.number().int().positive(),
  newUserId: z.number().int().positive(),
});
export type ReferralRequest = z.infer<typeof ReferralRequest>;

export const ReferralResponse = z.object({
  credited: z.boolean(),
  duplicate: z.boolean().optional(),
  balance: z.number().int().min(0).optional(),
  reason: z.enum(['SELF_REFERRAL', 'ALREADY_REFERRED', 'DAILY_CAP']).optional(),
});
export type ReferralResponse = z.infer<typeof ReferralResponse>;

/** POST /v1/invoices (API -> ledger). `treeId` and `ownerId` are only for gifts; the ledger decides the price, never the caller. */
export const InvoiceRequest = z.strictObject({
  userId: z.number().int().positive(),
  itemId: z.string().regex(/^[a-z0-9_]{2,40}$/),
  lang: z.enum(LANGS).default('uz'),
  treeId: z.string().uuid().optional(),
  ownerId: z.number().int().positive().optional(),
  /** ARCHA.63 M9: the closed letter an early opening is bought for (itemId letter_unlock_stars); with letters_unlock_all_stars it is absent and ownerId names the box owner */
  letterId: z.number().int().positive().optional(),
  /** letters by link (migration 0046): letterId names a core.link_letters row, not a tree letter */
  link: z.boolean().optional(),
});
export type InvoiceRequest = z.infer<typeof InvoiceRequest>;
export const InvoiceResponse = z.object({ invoiceId: z.string().uuid(), link: z.string().url(), stars: z.number().int().positive(), expiresAt: z.string() });
export type InvoiceResponse = z.infer<typeof InvoiceResponse>;

export const PromoRedeemRequest = z.strictObject({ userId: z.number().int().positive(), code: z.string().regex(/^[A-Za-z0-9_-]{4,32}$/), country: z.string().regex(/^[A-Za-z]{2}$/).optional() });
export const TransferRequest = z.strictObject({
  fromUserId: z.number().int().positive(), toUserId: z.number().int().positive(),
  amount: z.number().int().min(1).max(50), idempotencyKey: z.string().min(8).max(100),
});
// decision 92 A: gift links. Points are held at creation, paid to the first other person who claims, returned to the sender when unclaimed (7 days).
export const GiftCreateRequest = z.strictObject({ fromUserId: z.number().int().positive(), amount: z.number().int().positive().max(50), idempotencyKey: z.string().min(8).max(100) });
export type GiftCreateRequest = z.infer<typeof GiftCreateRequest>;
export const GiftCreateResponse = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{12}$/), expiresAt: z.string(), balance: z.number().int().min(0), duplicate: z.boolean() });
export type GiftCreateResponse = z.infer<typeof GiftCreateResponse>;
export const GiftClaimRequest = z.strictObject({ userId: z.number().int().positive() });
export type GiftClaimRequest = z.infer<typeof GiftClaimRequest>;
export const GiftClaimResponse = z.object({ amount: z.number().int().min(1), balance: z.number().int().min(0), duplicate: z.boolean() });
export type GiftClaimResponse = z.infer<typeof GiftClaimResponse>;
export const GiftInfoResponse = z.object({ amount: z.number().int().min(1), status: z.enum(['open', 'claimed', 'expired']), expiresAt: z.string(), fromUserId: z.number().int().positive(), toUserId: z.number().int().positive().nullable() });
export type GiftInfoResponse = z.infer<typeof GiftInfoResponse>;
export const RefundRequestInput = z.strictObject({ userId: z.number().int().positive(), telegramChargeId: z.string().min(1).max(200), reason: z.string().max(500).optional() });
/** Same request, naming the payment by its ledger id from GET /v1/payments/:userId (the Mini App never sees a charge id). */
export const RefundRequestByPaymentInput = z.strictObject({ userId: z.number().int().positive(), paymentId: z.number().int().positive(), reason: z.string().max(500).optional() });
export const RefundDecisionInput = z.strictObject({ decidedBy: z.number().int().positive(), decision: z.enum(['approve', 'reject']) });

/** Reasons POST /v1/entries accepts. Everything else has its own endpoint (spend, paid, refund, referral, promo, transfer). */
export const ENTRY_REASONS = ['admin_adjust', 'signup_bonus', 'daily_marathon', 'achievement', 'daily_gift', 'daily_task', 'marathon_invites', 'group_game'] as const;
/** The first three are credits only; admin_adjust may go either way and is audited. */
export const CREDIT_ONLY_ENTRY_REASONS = ['signup_bonus', 'daily_marathon', 'achievement', 'daily_gift', 'daily_task', 'marathon_invites', 'group_game'] as const;

/** POST /v1/spend: the ledger prices the item itself; `idempotencyKey` is the caller's id of THIS purchase (e.g. job:<id>). */
export const SpendRequest = z.strictObject({
  userId: z.number().int().positive(),
  itemId: z.string().regex(/^[a-z0-9_]{2,40}$/),
  idempotencyKey: z.string().min(8).max(100),
  ref: z.string().regex(/^[A-Za-z0-9_:-]{1,64}$/).optional(),
});
export type SpendRequest = z.infer<typeof SpendRequest>;
export const SpendResponse = z.object({ charged: z.number().int().min(0), balance: z.number().int().min(0), duplicate: z.boolean(), free: z.boolean().optional(), proUntil: z.string().optional() });
export type SpendResponse = z.infer<typeof SpendResponse>;
export const SpendRefundRequest = z.strictObject({ userId: z.number().int().positive(), idempotencyKey: z.string().min(8).max(100) });
export type SpendRefundRequest = z.infer<typeof SpendRefundRequest>;

export const EntitlementsResponse = z.object({
  userId: z.number().int().positive(),
  pro: z.object({ active: z.boolean(), until: z.string().optional(), renews: z.boolean().optional() }),
  items: z.array(z.object({ id: z.string(), source: z.enum(['points', 'stars', 'subscription', 'gift']) })),
});
export type EntitlementsResponse = z.infer<typeof EntitlementsResponse>;

/** GET /v1/entries/:userId (API -> ledger): one page of a person's points history, newest first. `cursor` = `nextCursor` of the previous page. */
export const EntriesQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20), cursor: z.coerce.number().int().positive().optional() });
export const EntriesResponse = z.object({
  userId: z.number().int().positive(),
  entries: z.array(z.object({
    id: z.number().int().positive(), delta: z.number().int(), balanceAfter: z.number().int().min(0), reason: z.string(),
    /** the Telegram payment id (what POST /v1/me/refund-requests needs); null for anything that was not a purchase */
    chargeId: z.string().nullable(), createdAt: z.string(),
  })),
  nextCursor: z.number().int().positive().nullable(),
});
export type EntriesResponse = z.infer<typeof EntriesResponse>;

/** GET /v1/payments/:userId (API -> ledger): the person's paid, not yet refunded points packs, newest first (same cursor rules as entries). `id` is the ledger's payment id; the charge id never leaves the ledger. */
export const PaymentsResponse = z.object({
  userId: z.number().int().positive(),
  payments: z.array(z.object({
    id: z.number().int().positive(), stars: z.number().int().positive(), points: z.number().int().nullable(),
    /** a refund request for this payment is already open (requested, approved or being refunded) */
    requested: z.boolean(), createdAt: z.string(),
  })),
  nextCursor: z.number().int().positive().nullable(),
});
export type PaymentsResponse = z.infer<typeof PaymentsResponse>;

/** GET /v1/referrals/:userId (API -> ledger): what the person earned from referrals. Counts and points only, never who. */
export const ReferralSummaryResponse = z.object({ userId: z.number().int().positive(), credited: z.number().int().min(0), points: z.number().int().min(0) });
export type ReferralSummaryResponse = z.infer<typeof ReferralSummaryResponse>;

/** ARCHA.51c: the daily task catalogue (docs/ledger/RETENTION-DESIGN.md). The database picks three a day; amounts and targets are app_config. */
export const DAILY_TASK_CODES = ['guess_1', 'friend_guessed', 'guess_3', 'wish_1', 'friends_guessed_3', 'high_score'] as const;
export type DailyTaskCode = (typeof DAILY_TASK_CODES)[number];
