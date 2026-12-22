import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';

/**
 * Idea 13 (owner decision, variant a, 2026-12-22): a tree is findable by a 6-digit number only when its owner switched it on.
 * Threat model: enumeration of trees by number. Mitigations: 6 random digits (900k values) chosen by the database, off by default,
 * the owner's switch removes findability at once, closed and deleted trees are never returned, a miss and an opted-out tree answer
 * the same, and every search counts against a per-person hourly limit (30; a miss counts too). Searches come from the Mini App
 * (a signed-in person) or from the bot (an internal call that names the person, signed as a whole).
 */
export const FindNumberBody = z.strictObject({ on: z.boolean() });
const NUMBER = /^\d{6}$/;
export const FIND_SEARCHES_PER_HOUR = 30;
const InternalSearch = z.strictObject({ uid: z.number().int().positive(), n: z.string().regex(NUMBER) });

type Found = { treeId: string; title: string; guessCount: number; ownerName: string | null };
type SearchResult = { result: 'found'; tree: Found } | { result: 'notfound' } | { result: 'limited' };

/** One search for one person: the hourly limit first (a miss counts), then the tree that is open, numbered and not deleted. */
async function searchByNumber(sql: Deps['sql'], uid: number, n: string): Promise<SearchResult> {
  const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`fn:${uid}`}, 3600, ${FIND_SEARCHES_PER_HOUR}) as ok`;
  if (!lim!.ok) return { result: 'limited' };
  const [t] = await sql<{ id: string; title: string; n: number; owner_name: string | null }[]>`
    select t.id, t.title, t.guess_count::int as n,
           case when coalesce(us.show_name_publicly, true) then u.first_name end as owner_name
    from core.trees t join core.users u on u.id = t.owner_id left join core.user_settings us on us.user_id = t.owner_id
    where t.find_number = ${n} and t.visibility <> 'closed' and t.deleted_at is null`;
  if (!t) return { result: 'notfound' };
  return { result: 'found', tree: { treeId: t.id, title: t.title, guessCount: t.n, ownerName: t.owner_name } };
}

export function registerFindNumber(app: Hono<AppEnv>, { sql, config, now }: Deps): void {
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
    const r = await searchByNumber(sql, uid, n);
    if (r.result === 'limited') { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }
    if (r.result === 'notfound') throw new ApiError(404, 'NOT_FOUND');
    return c.json({ treeId: r.tree.treeId, title: r.tree.title, guessCount: r.tree.guessCount, ownerName: r.tree.ownerName });
  });

  // the bot's search: an internal call (the whole body is signed, so the person named in it is the one the bot served)
  app.post('/internal/find-number', async (c) => {
    const raw = await internalBody(c, config.INTERNAL_HMAC_KEY, now());
    let body: z.infer<typeof InternalSearch>;
    try { body = InternalSearch.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    return c.json(await searchByNumber(sql, body.uid, body.n));
  });
}
