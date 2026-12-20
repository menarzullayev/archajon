import type { Hono } from 'hono';
import { z } from 'zod';
import { AvatarCache, type AvatarPort } from '../avatars.ts';
import { ApiError } from '../errors.ts';
import type { AppEnv, Ctx, Deps } from '../http.ts';
import { treeIdParam } from '../http.ts';

const GuessId = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const guessIdParam = (c: Ctx): number => {
  const r = GuessId.safeParse(c.req.param('guessId'));
  if (!r.success) throw new ApiError(400, 'INVALID_ID');
  return r.data;
};

/** GET /v1/trees/:treeId/avatars/:guessId: the guesser's Telegram profile photo inside their ball (owner decision 32).
 *  The guess must belong to that (not deleted) tree; hidden names, deleted rows and missing photos answer 404. */
export function registerAvatars(app: Hono<AppEnv>, { sql, now, avatars }: Deps): void {
  // shortcut: per-process memory only (lost on restart, not shared between API instances); move to disk/DB when avatars must survive deploys or run multi-instance.
  const cache = new AvatarCache(now);
  app.get('/v1/trees/:treeId/avatars/:guessId', async (c) => {
    const treeId = treeIdParam(c, 'treeId');
    const guessId = guessIdParam(c);
    const [g] = await sql<{ guesser_id: number; name_hidden: boolean; hide_photo: boolean }[]>`
      select g.guesser_id, g.name_hidden, coalesce(us.hide_photo, false) as hide_photo
      from core.guesses g join core.trees t on t.id = g.tree_id left join core.user_settings us on us.user_id = g.guesser_id
      where g.id = ${guessId} and g.tree_id = ${treeId} and g.deleted_at is null and t.deleted_at is null`;
    // owner decision 54: checked on every request and before the memory cache, so hiding takes effect at once and nobody (the tree's owner too) gets the image
    if (!g || g.name_hidden || g.hide_photo) throw new ApiError(404, 'NOT_FOUND');

    const cached = cache.get(guessId);
    let bytes: Uint8Array | null;
    if (cached !== undefined) {
      bytes = cached;
    } else {
      const port: AvatarPort | undefined = avatars;
      if (!port) throw new ApiError(404, 'NOT_FOUND');
      // core.users.id is the Telegram user id (0001_core.sql), and core.guesses.guesser_id references core.users(id).
      bytes = await port.fetchPhoto(Number(g.guesser_id)).catch(() => null);
      cache.set(guessId, bytes);
    }
    if (!bytes) throw new ApiError(404, 'NOT_FOUND');
    const buf = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buf).set(bytes);
    return new Response(buf, { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=300' } });   // decision 54: a day was too long for a photo the person can now hide; 5 minutes bounds a stale copy
  });
}
