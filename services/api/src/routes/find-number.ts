import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';

/**
 * Idea 13 (owner decision, variant a, 2026-12-22): a tree is findable by a 6-digit number only when its owner switches it on.
 * Threat model: enumeration of trees by number. Mitigations: 6 random digits (900k values) chosen by the database, off by default,
 * owner's switch removes findability at once, closed and deleted trees are never returned, a miss and an opted-out tree answer the
 * same 404, and every search counts against a per-person hourly limit (30; a miss counts too). Only authenticated people search.
 */
export const FindNumberBody = z.strictObject({ on: z.boolean() });
const NUMBER = /^\d{6}$/;
export const FIND_SEARCHES_PER_HOUR = 30;

export function registerFindNumber(app: Hono<AppEnv>, { sql }: Deps): void {
  app.put('/v1/trees/:id/find-number', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, FindNumberBody);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
    const [r] = await sql<{ n: string | null }[]>`select core.set_find_number(${id}, ${b.on}) as n`;
    return c.json({ treeId: id, findNumber: r?.n ?? null });
  });

  app.get('/v1/trees/by-number/:id', async (c) => {
    const uid = c.get('userId');
    const n = c.req.param('id') ?? '';
    if (!NUMBER.test(n)) throw new ApiError(400, 'INVALID_ID');
    const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`fn:${uid}`}, 3600, ${FIND_SEARCHES_PER_HOUR}) as ok`;
    if (!lim!.ok) { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }
    const [t] = await sql<{ id: string; title: string; n: number; owner_name: string | null }[]>`
      select t.id, t.title, t.guess_count::int as n,
             case when coalesce(us.show_name_publicly, true) then u.first_name end as owner_name
      from core.trees t join core.users u on u.id = t.owner_id left join core.user_settings us on us.user_id = t.owner_id
      where t.find_number = ${n} and t.visibility <> 'closed' and t.deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ treeId: t.id, title: t.title, guessCount: t.n, ownerName: t.owner_name });
  });
}
