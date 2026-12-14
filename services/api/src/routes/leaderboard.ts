import type { Hono } from 'hono';
import { z } from 'zod';
import { MAX_LIST_LIMIT } from '../domain.ts';
import { ApiError } from '../errors.ts';
import { parseQuery, treeIdParam, type AppEnv, type Deps } from '../http.ts';

const LimitQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_LIST_LIMIT).default(MAX_LIST_LIMIT),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
const BoardQuery = z.object({ scope: z.enum(['day', 'region', 'friends']), limit: LimitQuery.shape.limit });

interface Row { id: string; title: string; level: string; owner_name: string; owner_id: number; guess_count: number }

export function registerLeaderboard(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/trees/:id/ornaments', async (c) => {
    const id = treeIdParam(c);
    const q = parseQuery(c, LimitQuery);
    const [t] = await sql`select 1 from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    // served by guesses_tree_score_idx (tree_id, score desc, created_at)
    const rows = await sql<{ display_name: string; score: number; created_at: Date }[]>`
      select display_name, score::int as score, created_at from core.guesses where tree_id = ${id} and deleted_at is null
      order by score desc, created_at, id limit ${q.limit} offset ${q.offset}`;
    return c.json({ ornaments: rows.map((r, i) => ({ displayName: r.display_name, score: r.score, slot: q.offset + i, createdAt: r.created_at })) });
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
    let rows: Row[];
    if (q.scope === 'day') {
      rows = await sql<Row[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, count(*)::int as guess_count
        from core.guesses g join core.trees t on t.id = g.tree_id join core.users u on u.id = t.owner_id
        where g.created_at >= now() - interval '1 day' and t.kind = 'personal' and g.deleted_at is null and t.deleted_at is null
        group by t.id, u.id order by guess_count desc, t.created_at, t.id limit ${q.limit}`;
    } else if (q.scope === 'region') {
      const [me] = await sql<{ region: string | null }[]>`select region from core.users where id = ${uid}`;
      if (!me?.region) throw new ApiError(409, 'REGION_REQUIRED');
      rows = await sql<Row[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, count(g.id)::int as guess_count
        from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null
        left join core.guesses g on g.tree_id = t.id and g.deleted_at is null
        where u.region = ${me.region}
        group by t.id, u.id order by guess_count desc, t.created_at, t.id limit ${q.limit}`;
    } else {
      rows = await sql<Row[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, count(g.id)::int as guess_count
        from core.trees t join core.users u on u.id = t.owner_id
        left join core.guesses g on g.tree_id = t.id and g.deleted_at is null
        where t.kind = 'personal' and t.deleted_at is null and t.owner_id in (
          select g1.guesser_id from core.guesses g1 join core.trees m on m.id = g1.tree_id where m.owner_id = ${uid} and g1.deleted_at is null and m.deleted_at is null
          union select m2.owner_id from core.guesses g2 join core.trees m2 on m2.id = g2.tree_id where g2.guesser_id = ${uid} and g2.deleted_at is null and m2.deleted_at is null
          union select referrer_id from core.users where id = ${uid} and referrer_id is not null
          union select id from core.users where referrer_id = ${uid}
          union select ${uid}::bigint)
        group by t.id, u.id order by guess_count desc, t.created_at, t.id limit ${q.limit}`;
    }
    return c.json({
      scope: q.scope,
      entries: rows.map((r, i) => ({ rank: i + 1, treeId: r.id, title: r.title, level: r.level, ownerName: r.owner_name, guessCount: r.guess_count, isMe: r.owner_id === uid })),
    });
  });
}
