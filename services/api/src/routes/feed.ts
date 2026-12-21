import type { Hono } from 'hono';
import type { AppEnv, Deps } from '../http.ts';

const CACHE_MS = 30_000;
const MAX_EVENTS = 20;

interface FeedRow { kind: 'tree_created' | 'friends_milestone'; name: string | null; region: string | null; count: number | null; at: Date; owner_id: number }

/** Owner decision 35 (2026-12-20): the live feed of the first screen. New trees and friends-count milestones (5, 10, 15, 25, 40 guesses) from the
 *  last 48 h, newest first. The first name is shown only when the tree is public on the leaderboard (personal, alive, visibility 'link') and the
 *  owner shows their name publicly; otherwise null and the Mini App says "Someone". No ids, usernames or tree ids leave the API. The raw rows are
 *  cached 30 s in memory per app and filtered per viewer (their own events never come back). */
export function registerFeed(app: Hono<AppEnv>, { sql, now }: Deps): void {
  let cache: { at: number; rows: FeedRow[] } | null = null;
  app.get('/v1/feed/recent', async (c) => {
    const uid = c.get('userId');
    const t = now();
    if (!cache || t - cache.at >= CACHE_MS) {
      const rows = await sql<FeedRow[]>`
        select kind, name, region, count, at, owner_id from (
          select 'tree_created'::text as kind,
                 case when t.visibility = 'link' and coalesce(us.show_name_publicly, true) then u.first_name end as name,
                 u.region as region, null::int as count, t.created_at as at, t.owner_id
          from core.trees t join core.users u on u.id = t.owner_id and u.deleted_at is null
          left join core.user_settings us on us.user_id = u.id
          where t.kind = 'personal' and t.deleted_at is null and t.created_at >= now() - interval '48 hours'
            and (core.synthetic_visible() or u.id < 9000000000000)
          union all
          select 'friends_milestone'::text as kind,
                 case when t.visibility = 'link' and coalesce(us.show_name_publicly, true) then u.first_name end as name,
                 u.region as region, g.rn::int as count, g.created_at as at, t.owner_id
          from (
            -- only trees with an answer in the window; the first 40 real answers of each (the milestones are 5..40)
            select c.tree_id, x.created_at, row_number() over (partition by c.tree_id order by x.created_at, x.id) as rn
            from (select distinct tree_id from core.guesses where deleted_at is null and created_at >= now() - interval '48 hours'
                  and (core.synthetic_visible() or guesser_id < 9000000000000)) c
            cross join lateral (select created_at, id from core.guesses where tree_id = c.tree_id and deleted_at is null
                                  and (core.synthetic_visible() or guesser_id < 9000000000000) order by created_at, id limit 40) x
          ) g
          join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null
          join core.users u on u.id = t.owner_id and u.deleted_at is null
          left join core.user_settings us on us.user_id = u.id
          where g.rn in (5, 10, 15, 25, 40) and g.created_at >= now() - interval '48 hours' and (core.synthetic_visible() or u.id < 9000000000000)
        ) e order by at desc, kind, owner_id limit 100`;
      cache = { at: t, rows };
    }
    const events = cache.rows.filter((r) => r.owner_id !== uid).slice(0, MAX_EVENTS).map((r) => ({
      kind: r.kind, name: r.name, region: r.region, ...(r.kind === 'friends_milestone' ? { count: r.count! } : {}), at: new Date(r.at).toISOString(),
    }));
    return c.json({ events });
  });
}
