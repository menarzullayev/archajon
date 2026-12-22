import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import type { AppEnv, Deps } from '../http.ts';

/**
 * Idea 44 (a channel's tree). Only the bot calls this, signed with the shared HMAC key, and only after it has checked on
 * Telegram that the person is an admin of the channel and that the bot can post there. The channel is tied to the person's own
 * tree (their first one). A channel keeps its first verified admin: another person cannot take it over (409 CHANNEL_TAKEN).
 */
const ChatId = /^-[1-9]\d{3,15}$/;   // a Telegram supergroup or channel id, negative
const Body = z.strictObject({ ownerId: z.number().int().positive() });

export function registerChannelTrees(app: Hono<AppEnv>, { sql, config, now }: Deps): void {
  app.put('/internal/channel-trees/:chatId', async (c) => {
    const raw = await internalBody(c, config.INTERNAL_HMAC_KEY, now());
    const channelId = c.req.param('chatId') ?? '';
    if (!ChatId.test(channelId)) throw new ApiError(400, 'INVALID_ID');
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    const b = Body.safeParse(parsed);
    if (!b.success) throw new ApiError(400, 'INVALID_BODY');
    const ch = Number(channelId);
    const [t] = await sql<{ id: string }[]>`
      select id from core.trees where owner_id = ${b.data.ownerId} and deleted_at is null order by created_at asc limit 1`;
    if (!t) throw new ApiError(404, 'NO_TREE');
    const [cur] = await sql<{ owner_id: number }[]>`select owner_id from core.channel_trees where channel_id = ${ch}`;
    if (cur && cur.owner_id !== b.data.ownerId) throw new ApiError(409, 'CHANNEL_TAKEN');
    await sql`
      insert into core.channel_trees (channel_id, owner_id, tree_id) values (${ch}, ${b.data.ownerId}, ${t.id})
      on conflict (channel_id) do update set tree_id = excluded.tree_id where core.channel_trees.owner_id = excluded.owner_id`;
    return c.json({ channelId: ch, treeId: t.id });
  });
}
