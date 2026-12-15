import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import type { AppEnv, Ctx, Deps } from '../http.ts';

const WINDOW_SEC = 30;
const sign = (key: string, ts: string, raw: string) => createHmac('sha256', key).update(`${ts}.${raw}`).digest('hex');

/** `${timestamp}.${rawBody}` HMAC, 30 s window (ARCHITECTURE.md rule 1). Used by the bot; never by the Mini App. */
function verified(key: string, c: Ctx, raw: string, nowMs: number): boolean {
  const ts = c.req.header('x-internal-timestamp') ?? ''; const sig = c.req.header('x-internal-signature') ?? '';
  if (!/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(sig) || Math.abs(nowMs / 1000 - Number(ts)) > WINDOW_SEC) return false;
  return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(sign(key, ts, raw), 'hex'));
}

export const Member = z.strictObject({ userId: z.number().int().positive(), title: z.string().max(100).optional(), present: z.boolean() });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Service-to-service endpoints for the bot. They sit outside /v1 (no session) and are protected only by the HMAC. */
export function registerInternal(app: Hono<AppEnv>, { sql, config, now }: Deps): void {
  const guard = async (c: Ctx): Promise<string> => {
    const raw = await c.req.text();
    if (!verified(config.INTERNAL_HMAC_KEY, c, raw, now())) throw new ApiError(401, 'UNAUTHORIZED');
    return raw;
  };
  const summary = (r: { id: string; title: string; owner_id: number; n: number }) => ({ treeId: r.id, title: r.title, guessCount: r.n, ownerId: r.owner_id });

  app.get('/internal/users/:id/tree', async (c) => {
    await guard(c);
    const uid = Number(c.req.param('id'));
    if (!Number.isSafeInteger(uid) || uid <= 0) throw new ApiError(400, 'INVALID_ID');
    const [t] = await sql<{ id: string; title: string; owner_id: number; n: number }[]>`
      select t.id, t.title, t.owner_id, (select count(*)::int from core.guesses g where g.tree_id = t.id and g.deleted_at is null) as n
      from core.trees t where t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    return c.json(summary(t));
  });

  app.get('/internal/trees/:id', async (c) => {
    await guard(c);
    const id = c.req.param('id') ?? '';
    if (!UUID.test(id)) throw new ApiError(400, 'INVALID_ID');
    const [t] = await sql<{ id: string; title: string; owner_id: number; n: number }[]>`
      select t.id, t.title, t.owner_id, (select count(*)::int from core.guesses g where g.tree_id = t.id and g.deleted_at is null) as n
      from core.trees t where t.id = ${id.toLowerCase()} and t.deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    return c.json(summary(t));
  });

  // The bot saw this person in the group (getChatMember / a command in the group) or saw them leave.
  app.post('/internal/groups/:chatId/members', async (c) => {
    const raw = await guard(c);
    const chatId = Number(c.req.param('chatId'));
    if (!Number.isSafeInteger(chatId) || chatId === 0) throw new ApiError(400, 'INVALID_ID');
    let b: z.infer<typeof Member>;
    try { b = Member.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    await sql`select core.confirm_member(${chatId}, ${b.title ?? null}, ${b.userId}, ${b.present})`;
    return c.json({ ok: true });
  });
}
