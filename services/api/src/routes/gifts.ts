import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { dbCall } from '../db-errors.ts';
import { internalBody } from '../internal-auth.ts';
import { parseBody, type AppEnv, type Ctx, type Deps } from '../http.ts';

/** Owner decision 53 (2026-12-20): the receiver of a gift answers it once, at most 200 characters. The sender's id and name are never part of any answer to the receiver. */
export const GIFT_REPLY_MAX = 200;
/** a person writes a few replies, not hundreds (the daily letter cap plays the same role for letters) */
const REPLIES_PER_HOUR = 20;
const replyText = z.string().trim().min(1).refine((s) => [...s].length <= GIFT_REPLY_MAX);
export const GiftReplyBody = z.strictObject({ text: replyText });
export const GiftReplyInternalBody = z.strictObject({ giftId: z.string().uuid(), text: replyText });

/** The reply: the text goes through the same blocklist as letters, then one database call stores it (once per gift) and queues the sender's push. */
export async function replyToGift(d: Pick<Deps, 'sql'>, uid: number, giftId: string, text: string) {
  const [lim] = await d.sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`gr:${uid}`}, 3600, ${REPLIES_PER_HOUR}) as ok`;
  if (!lim!.ok) throw new ApiError(429, 'RATE_LIMITED');
  const [me] = await d.sql<{ blocked: string | null }[]>`select core.text_blocked(${text}, language_code) as blocked from core.users where id = ${uid}`;
  if (me?.blocked) throw new ApiError(422, 'TEXT_BLOCKED');
  const [r] = await dbCall(() => d.sql<{ at: Date | null }[]>`select core.reply_to_gift(${uid}, ${giftId}, ${text}) as at`);
  if (!r?.at) throw new ApiError(409, 'ALREADY_REPLIED');
  return { id: giftId, text, createdAt: r.at };
}

/** Gifts that sit on the caller's own tree, newest first, with the caller's reply to each. There is no sender in the answer, by design. */
export async function receivedGifts(d: Pick<Deps, 'sql'>, uid: number) {
  const rows = await d.sql<{ id: string; gift_id: string; created_at: Date; body: string | null; replied_at: Date | null }[]>`
    select g.id, g.gift_id, g.created_at, r.body, r.created_at as replied_at
      from core.tree_gifts g join core.trees t on t.id = g.tree_id left join core.gift_replies r on r.gift_id = g.id
     where t.owner_id = ${uid} and t.deleted_at is null and g.deleted_at is null
     order by g.created_at desc, g.id limit 50`;
  return { gifts: rows.map((r) => ({ id: r.id, giftId: r.gift_id, createdAt: r.created_at, reply: r.body === null ? null : { text: r.body, createdAt: r.replied_at! } })) };
}

export function registerGifts(app: Hono<AppEnv>, deps: Deps): void {
  const idParam = (c: Ctx): string => {
    const id = c.req.param('id') ?? '';
    if (!z.string().uuid().safeParse(id).success) throw new ApiError(400, 'INVALID_ID');
    return id;
  };
  app.get('/v1/me/gifts', async (c) => c.json(await receivedGifts(deps, c.get('userId'))));
  app.post('/v1/me/gifts/:id/reply', async (c) => {
    const id = idParam(c);
    const b = await parseBody(c, GiftReplyBody);
    return c.json(await replyToGift(deps, c.get('userId'), id, b.text), 201);
  });

  // the chat: the bot sends the person's reply (the person comes from the signed path, never from the body)
  app.post('/internal/users/:id/gifts/reply', async (c) => {
    const raw = await internalBody(c, deps.config.INTERNAL_HMAC_KEY, deps.now());
    const uid = Number(c.req.param('id'));
    if (!Number.isSafeInteger(uid) || uid <= 0) throw new ApiError(400, 'INVALID_ID');
    let b: z.infer<typeof GiftReplyInternalBody>;
    try { b = GiftReplyInternalBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    return c.json(await replyToGift(deps, uid, b.giftId, b.text), 201);
  });
}
