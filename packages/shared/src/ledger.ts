import { z } from 'zod';

/** Internal HTTP contract of services/ledger. Callers must send a stable idempotency key; replays return the original result. */
export const LEDGER_REASONS = [
  'referral', 'signup_bonus', 'purchase_pack', 'subscription_grant', 'spend_design', 'spend_video',
  'spend_ai_image', 'spend_retry', 'refund', 'admin_adjust', 'daily_marathon',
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

export const LEDGER_ERRORS = { INSUFFICIENT_POINTS: 'AJ001', ZERO_DELTA: 'AJ002' } as const;

/** Stars invoice payload we put into sendInvoice/createInvoiceLink; the ledger validates it again on pre_checkout_query. */
export const InvoicePayload = z.object({
  v: z.literal(1),
  kind: z.enum(['points_pack', 'subscription', 'item']),
  itemId: z.string().min(1).max(64),
  userId: z.number().int().positive(),
});
export type InvoicePayload = z.infer<typeof InvoicePayload>;
