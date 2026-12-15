import type { Hono } from 'hono';
import { z } from 'zod';
import { MAX_LIST_LIMIT, anonLabel } from '../domain.ts';
import { ApiError } from '../errors.ts';
import { parseQuery, treeIdParam, type AppEnv, type Deps } from '../http.ts';

export const LimitQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_LIST_LIMIT).default(MAX_LIST_LIMIT),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
/** Ornaments: `cursor` (the `nextCursor` of the previous page) replaces `offset`: it has no depth limit and stays correct while new guesses arrive. */
export const OrnamentsQuery = LimitQuery.extend({ cursor: z.string().max(200).optional() })
  .refine((q) => q.cursor === undefined || !('offset' in q && q.offset !== 0));
const Cursor = z.tuple([z.number().int().min(0), z.string().regex(/^[0-9][0-9 :.+TZ-]{9,39}$/), z.number().int().positive(), z.number().int().min(0)]);
const encodeCursor = (score: number, ts: string, id: number, slot: number) => Buffer.from(JSON.stringify([score, ts, id, slot])).toString('base64url');
function decodeCursor(raw: string): z.infer<typeof Cursor> {
  try { return Cursor.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))); } catch { throw new ApiError(400, 'INVALID_QUERY'); }
}
export const BoardQuery = z.object({ scope: z.enum(['day', 'region', 'friends']), limit: LimitQuery.shape.limit });

interface Row { id: string; title: string; level: string; owner_name: string; owner_id: number; guess_count: number }

export function registerLeaderboard(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/trees/:id/ornaments', async (c) => {
    const id = treeIdParam(c);
    const q = parseQuery(c, OrnamentsQuery);
    const cur = q.cursor === undefined ? null : decodeCursor(q.cursor);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    // served by guesses_tree_score_idx (tree_id, score desc, created_at); one row more than asked tells whether a next page exists
    const rows = await sql<{ id: number; display_name: string; name_hidden: boolean; score: number; created_at: Date; ts: string }[]>`
      select id, display_name, name_hidden, score::int as score, created_at, created_at::text as ts from core.guesses
      where tree_id = ${id} and deleted_at is null
        and (${cur === null} or score < ${cur?.[0] ?? 0} or (score = ${cur?.[0] ?? 0} and (created_at, id) > (${cur?.[1] ?? '1970-01-01'}::timestamptz, ${cur?.[2] ?? 0})))
      order by score desc, created_at, id limit ${q.limit + 1} offset ${cur === null ? q.offset : 0}`;
    const page = rows.slice(0, q.limit);
    const first = cur === null ? q.offset : cur[3] + 1;
    const last = page[page.length - 1];
    const anon = page.some((r) => r.name_hidden) ? await anonLabel(sql, c.get('userId')) : '';
    return c.json({
      ornaments: page.map((r, i) => ({ ...(t.owner_id === c.get('userId') ? { id: r.id } : {}), displayName: r.name_hidden ? anon : r.display_name, hidden: r.name_hidden, score: r.score, slot: first + i, createdAt: r.created_at })),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last.score, last.ts, last.id, first + page.length - 1) : null,
    });
  });

  /**
   * Ranks personal trees by number of guesses received:
   *   day     = guesses in the last 24 h, all users
   *   region  = all-time guesses, trees whose owner has the caller's region
   *   friends = all-time guesses, trees of the caller, of people who guessed the caller's tree or whose tree the caller guessed,
   *             and of the caller's referral neighbours (referrer / referred)
   */
  app.get('/v1/leaderboard', async (c) => {
    const uid = c.get('userId');
    const q = parseQuery(c, BoardQuery);
    let rows: Row[] = [];
    let computedAt: Date | null = null;
    // 0015: day/region boards are recomputed every 5 minutes (core.refresh_leaderboard). Only ids and counts are cached; names, titles and
    // deletions are read live. A cache older than 15 minutes (cron stopped) or an empty board falls back to the live query below.
    if (q.scope !== 'friends') {
      const region = q.scope === 'region' ? (await sql<{ region: string | null }[]>`select region from core.users where id = ${uid}`)[0]?.region ?? null : '';
      if (q.scope === 'region' && !region) throw new ApiError(409, 'REGION_REQUIRED');
      const cached = await sql<(Row & { computed_at: Date })[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, lc.guess_count::int as guess_count, lc.computed_at
        from core.leaderboard_cache lc join core.trees t on t.id = lc.tree_id and t.deleted_at is null and t.visibility = 'link' join core.users u on u.id = t.owner_id
        where lc.scope = ${q.scope} and lc.scope_value = ${region ?? ''} and lc.computed_at > now() - interval '15 minutes'
        order by lc.rank limit ${q.limit}`;
      if (cached.length > 0) { rows = cached; computedAt = cached[0]!.computed_at; }
    }
    if (rows.length > 0) {
      // served from the cache
    } else if (q.scope === 'day') {
      rows = await sql<Row[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, count(*)::int as guess_count
        from core.guesses g join core.trees t on t.id = g.tree_id join core.users u on u.id = t.owner_id
        where g.created_at >= now() - interval '1 day' and t.kind = 'personal' and g.deleted_at is null and t.deleted_at is null and t.visibility = 'link'
        group by t.id, u.id order by guess_count desc, t.created_at, t.id limit ${q.limit}`;
    } else if (q.scope === 'region') {
      const [me] = await sql<{ region: string | null }[]>`select region from core.users where id = ${uid}`;
      if (!me?.region) throw new ApiError(409, 'REGION_REQUIRED');
      rows = await sql<Row[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, count(g.id)::int as guess_count
        from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
        left join core.guesses g on g.tree_id = t.id and g.deleted_at is null
        where u.region = ${me.region}
        group by t.id, u.id order by guess_count desc, t.created_at, t.id limit ${q.limit}`;
    } else {
      rows = await sql<Row[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, count(g.id)::int as guess_count
        from core.trees t join core.users u on u.id = t.owner_id
        left join core.guesses g on g.tree_id = t.id and g.deleted_at is null
        where t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' and t.owner_id in (
          select g1.guesser_id from core.guesses g1 join core.trees m on m.id = g1.tree_id where m.owner_id = ${uid} and g1.deleted_at is null and m.deleted_at is null
          union select m2.owner_id from core.guesses g2 join core.trees m2 on m2.id = g2.tree_id where g2.guesser_id = ${uid} and g2.deleted_at is null and m2.deleted_at is null
          union select referrer_id from core.users where id = ${uid} and referrer_id is not null
          union select id from core.users where referrer_id = ${uid}
          union select ${uid}::bigint)
        group by t.id, u.id order by guess_count desc, t.created_at, t.id limit ${q.limit}`;
    }
    return c.json({
      scope: q.scope,
      computedAt,
      entries: rows.map((r, i) => ({ rank: i + 1, treeId: r.id, title: r.title, level: r.level, ownerName: r.owner_name, guessCount: r.guess_count, isMe: r.owner_id === uid })),
    });
  });
}
