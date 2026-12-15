-- 0036 ARCHA.51 (W6): leaderboard by period (today / week / all) and category (points / gifts / region), plus the caller's own rank.
-- Definitions (one place, the API and the sheet in the app repeat them):
--   points = guesses received on the owner's personal tree in the period (the "baubles" the board always showed); deleted guesses do not count.
--   gifts  = paid, not refunded gifts the user received on the personal tree + gifts the user sent, in the period (each gift counts once for each side).
--   region = points, ranked inside the owner's region.
-- Only personal trees that are alive and visibility = 'link' are ranked; a score of 0 is not ranked.
-- Ties: equal scores share one rank (1, 2, 2, 4); inside a tie the older tree comes first, then the smaller tree id.
-- "today" = the last 24 hours, "week" = the last 7 days, "all" = since the start.

-- every (category, scope_value, tree) with its score for guesses/gifts newer than p_since
create function core.board_scores(p_since timestamptz) returns table(category text, scope_value text, tree_id uuid, owner_id bigint, tree_created timestamptz, score integer)
language sql stable as $$
  with pts as (
    select t.id as tid, t.owner_id as oid, t.created_at as tc, u.region as reg, count(*)::int as n
      from core.guesses g
      join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
      join core.users u on u.id = t.owner_id
     where g.deleted_at is null and g.created_at >= p_since
     group by t.id, t.owner_id, t.created_at, u.region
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
$$;

-- top 100 of every board, and a histogram (score -> number of trees) so that ANY user's rank is 1 + the trees with a higher score: one small range scan
create table core.board_rank (
  category     text not null check (category in ('points','gifts','region')),
  period       text not null check (period in ('today','week','all')),
  scope_value  text not null default '',
  pos          integer not null check (pos between 1 and 100),
  rank         integer not null check (rank >= 1),
  tree_id      uuid not null,
  owner_id     bigint not null,
  score        integer not null check (score > 0),
  computed_at  timestamptz not null default now(),
  primary key (category, period, scope_value, pos)
);
create table core.board_hist (
  category     text not null,
  period       text not null,
  scope_value  text not null default '',
  score        integer not null check (score > 0),
  n            integer not null check (n > 0),
  primary key (category, period, scope_value, score)
);
create index tree_gifts_sender_idx on core.tree_gifts(sender_id, created_at) where deleted_at is null;

create function core.refresh_board_ranks() returns void language plpgsql as $$
declare p record;
begin
  perform pg_advisory_xact_lock(hashtext('leaderboard.refresh.v2'));
  delete from core.board_rank;
  delete from core.board_hist;
  for p in select * from (values ('today', now() - interval '1 day'), ('week', now() - interval '7 days'), ('all', '-infinity'::timestamptz)) v(period, since) loop
    with s as materialized (select * from core.board_scores(p.since)),
    r as (
      insert into core.board_rank(category, period, scope_value, pos, rank, tree_id, owner_id, score)
        select x.category, p.period, x.scope_value, x.pos, x.rk, x.tree_id, x.owner_id, x.score from (
          select s.*, row_number() over w as pos, rank() over (partition by s.category, s.scope_value order by s.score desc) as rk
            from s window w as (partition by s.category, s.scope_value order by s.score desc, s.tree_created, s.tree_id)) x
         where x.pos <= 100
    )
    insert into core.board_hist(category, period, scope_value, score, n)
      select category, p.period, scope_value, score, count(*) from s group by category, scope_value, score;
  end loop;
end $$;
alter function core.refresh_board_ranks() set statement_timeout = '300s';

-- the cron job keeps its name: the old boards first, then the new ones
alter function core.refresh_leaderboard() rename to refresh_leaderboard_legacy;
create function core.refresh_leaderboard() returns table(scope_name text, n_rows bigint) language plpgsql as $$
begin
  perform core.refresh_board_ranks();
  return query select * from core.refresh_leaderboard_legacy();
end $$;
alter function core.refresh_leaderboard() set statement_timeout = '300s';
