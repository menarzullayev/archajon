-- 0070 leaderboard and tree view at scale (orchestrator, 2026-12-21; measured on the 1M synthetic dataset).
-- (1) core.refresh_leaderboard (every 5 min) timed out at 1M answers: the 'all' period aggregated every answer. 'all' now reads the
--     exact per-tree counter core.trees.guess_count (0064); 'today'/'week' still count answers in their window (index guesses_day_idx).
-- (2) The tree view ordered every answer of a tree by score to show the first 100: an index in that order makes it a top-N read.

create index if not exists guesses_tree_score_idx on core.guesses (tree_id, score desc, created_at, id) where deleted_at is null;

create or replace function core.board_scores(p_since timestamp with time zone)
 returns table(category text, scope_value text, tree_id uuid, owner_id bigint, tree_created timestamp with time zone, score integer)
 language sql
 stable
as $function$
  with pts_all as (
    -- all time: the counter kept exact by the guesses triggers (0064)
    select t.id as tid, t.owner_id as oid, t.created_at as tc, u.region as reg, t.guess_count as n
      from core.trees t join core.users u on u.id = t.owner_id
     where p_since = '-infinity'::timestamptz and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' and t.guess_count > 0
  ), pts_window as (
    select t.id as tid, t.owner_id as oid, t.created_at as tc, u.region as reg, count(*)::int as n
      from core.guesses g
      join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
      join core.users u on u.id = t.owner_id
     where p_since > '-infinity'::timestamptz and g.deleted_at is null and g.created_at >= p_since
     group by t.id, t.owner_id, t.created_at, u.region
  ), pts as (
    select * from pts_all union all select * from pts_window
  ), gf as (
    select t.id as tid, t.owner_id as oid, t.created_at as tc, sum(x.c)::int as n
      from (select tt.owner_id as uid, count(*) as c from core.tree_gifts g join core.trees tt on tt.id = g.tree_id
             where g.deleted_at is null and g.created_at >= p_since and tt.kind = 'personal' group by tt.owner_id
            union all
            select g.sender_id, count(*) from core.tree_gifts g where g.deleted_at is null and g.created_at >= p_since group by g.sender_id) x
      join core.trees t on t.owner_id = x.uid and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
     group by t.id, t.owner_id, t.created_at
  )
  select 'points', '', tid, oid, tc, n from pts
  union all select 'region', reg, tid, oid, tc, n from pts where reg is not null
  union all select 'gifts', '', tid, oid, tc, n from gf
$function$;

-- (3) the older day/region cache (core.leaderboard_cache, /v1/leaderboard?scope=) counted every answer for the region board: use the counter.
create or replace function core.refresh_leaderboard_legacy()
 returns table(scope_name text, n_rows bigint)
 language plpgsql
as $function$
begin
  perform pg_advisory_xact_lock(hashtext('leaderboard.refresh'));
  delete from core.leaderboard_cache;
  insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count)
    select 'day', '', x.rn, x.id, x.owner_id, x.n from (
      select t.id, t.owner_id, c.n, row_number() over (order by c.n desc, t.created_at, t.id)::int as rn
        from (select g.tree_id, count(*)::int as n from core.guesses g where g.created_at >= now() - interval '1 day' and g.deleted_at is null group by g.tree_id) c
        join core.trees t on t.id = c.tree_id where t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link') x
    where x.rn <= 100;
  insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count)
    select 'region', x.region, x.rn, x.id, x.owner_id, x.n from (
      select t.id, t.owner_id, u.region, t.guess_count as n,
             row_number() over (partition by u.region order by t.guess_count desc, t.created_at, t.id)::int as rn
        from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
       where u.region is not null) x
    where x.rn <= 100;
  return query select lc.scope, count(*) from core.leaderboard_cache lc group by lc.scope order by lc.scope;
end $function$;
