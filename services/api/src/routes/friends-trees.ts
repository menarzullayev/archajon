import type { Hono } from 'hono';
import { ApiError } from '../errors.ts';
import type { AppEnv, Deps } from '../http.ts';

/**
 * Idea 37 "Do'stlarim archalari": the trees I answered, and the named people who answered my trees (their own tree, when it is open).
 * Anonymity: a hidden name never appears (the guess row keeps name_hidden); no user id leaves the API; a closed tree is not listed.
 * Limit 50 each; no full scans (guesses are read by guesser and by tree owner, through indexes).
 */
export function registerFriendsTrees(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/me/friends-trees', async (c) => {
    const uid = c.get('userId');
    if (!uid) throw new ApiError(401, 'UNAUTHORIZED');
    const played = await sql<{ tree_id: string; title: string; score: number; owner_name: string | null }[]>`
      select g.tree_id, t.title, g.score, case when coalesce(us.show_name_publicly, true) then u.first_name end as owner_name
      from core.guesses g
      join core.trees t on t.id = g.tree_id and t.deleted_at is null
      join core.users u on u.id = t.owner_id
      left join core.user_settings us on us.user_id = t.owner_id
      where g.guesser_id = ${uid} and g.deleted_at is null and t.visibility <> 'closed'
      order by g.created_at desc limit 50`;
    const answeredMe = await sql<{ display_name: string; score: number; their_tree: string | null }[]>`
      select g.display_name, g.score,
             (select t2.id::text from core.trees t2 where t2.owner_id = g.guesser_id and t2.deleted_at is null and t2.visibility <> 'closed'
              order by t2.created_at desc limit 1) as their_tree
      from core.guesses g join core.trees t on t.id = g.tree_id and t.deleted_at is null
      where t.owner_id = ${uid} and g.deleted_at is null and g.name_hidden = false
      order by g.created_at desc limit 50`;
    return c.json({
      played: played.map((r) => ({ treeId: r.tree_id, title: r.title, myScore: r.score, ownerName: r.owner_name })),
      answeredMe: answeredMe.map((r) => ({ name: r.display_name, score: r.score, treeId: r.their_tree })),
    });
  });
}
