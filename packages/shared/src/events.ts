import { z } from 'zod';

/** Events written to a service's outbox table and consumed by others. Payloads are versioned by the topic name. */
export const EventSchemas = {
  'user.registered.v1': z.object({ userId: z.number().int(), referrerId: z.number().int().nullable() }),
  'tree.created.v1': z.object({ treeId: z.string().uuid(), ownerId: z.number().int() }),
  'guess.submitted.v1': z.object({ treeId: z.string().uuid(), ownerId: z.number().int(), guesserId: z.number().int(), score: z.number().int().min(0).max(10) }),
  'points.changed.v1': z.object({ userId: z.number().int(), delta: z.number().int(), balance: z.number().int().min(0), reason: z.string() }),
  'payment.paid.v1': z.object({ userId: z.number().int(), kind: z.enum(['points_pack', 'subscription', 'item']), stars: z.number().int().positive(), chargeId: z.string() }),
  'job.requested.v1': z.object({ jobId: z.string().uuid(), userId: z.number().int(), kind: z.enum(['ai_image', 'ai_video', 'greeting_video', 'poem', 'card_image', 'card_video', 'card_wish', 'card_fonts', 'card_designs', 'card_preview', 'card_portrait', 'result_picture']) }),
  'user.deletion_requested.v1': z.object({ userId: z.number().int() }),
  'user.deleted.v1': z.object({ userId: z.number().int() }),
  'gift.paid.v1': z.object({ orderId: z.string().uuid(), treeId: z.string().uuid(), senderId: z.number().int(), ownerId: z.number().int(), giftId: z.string(), stars: z.number().int().positive() }),
  'payment.refunded.v1': z.object({ userId: z.number().int(), chargeId: z.string(), kind: z.enum(['points_pack', 'subscription', 'item']), stars: z.number().int().positive() }),
  'refund.rejected.v1': z.object({ userId: z.number().int(), chargeId: z.string() }),
  'letter.unlock_paid.v1': z.object({ ownerId: z.number().int(), letterId: z.number().int().positive().nullable(), chargeId: z.string(), stars: z.number().int().positive(), link: z.boolean().optional() }),
  'gift.refunded.v1': z.object({ orderId: z.string().uuid() }),
  'job.finished.v1': z.object({ jobId: z.string().uuid(), userId: z.number().int(), ok: z.boolean() }),
  // decision 102 B: a gift link was taken / came back unclaimed: the worker tells the sender (the claimer is never named)
  'gift_link.claimed.v1': z.object({ code: z.string(), fromUserId: z.number().int(), amount: z.number().int().min(1) }),
  'gift_link.refunded.v1': z.object({ code: z.string(), fromUserId: z.number().int(), amount: z.number().int().min(1) }),
} as const;
export type EventTopic = keyof typeof EventSchemas;
export type EventPayload<T extends EventTopic> = z.infer<(typeof EventSchemas)[T]>;
