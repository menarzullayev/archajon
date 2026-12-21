-- 0102: ranking and rewards per PERSON, not per tree (idea 43, owner decisions 2026-12-21): the score of a person is the number of distinct friends
-- over all of their trees, and a friend who answers several trees of one owner earns, and brings, the points once. With one tree per person the numbers
-- stay as they were. Nobody can have a second tree yet: the index trees_one_personal_per_user is still there (see 0101).

/* True when the guess is this person's first answer to ANY tree of that owner: the only one that counts for a task or a marathon. A deleted tree still
   counts as answered, so a tree made again (or on another topic) does not bring the same friends' points a second time. */
create function core.first_answer(p_owner bigint, p_tree uuid, p_guesser bigint, p_at timestamptz) returns boolean language sql stable as $$
  select not exists (
    select 1 from core.trees o join core.guesses e on e.tree_id = o.id and e.guesser_id = p_guesser and e.deleted_at is null
     where o.owner_id = p_owner and o.kind = 'personal' and o.id <> p_tree and (e.created_at, e.tree_id) < (p_at, p_tree))
$$;

/* All-time points per person: distinct friends over their listed trees; the row shows the most-answered tree, ties go to the person who came first.
   A person with one tree (almost everybody) is read from the tree's own counter; only several trees need the answers themselves. */
create view core.person_points as
  with p as (
    select t.owner_id, count(*) as trees, min(t.created_at) as since, sum(t.real_guess_count)::int as n,
           (array_agg(t.id order by t.real_guess_count desc, t.created_at, t.id))[1] as tree_id
      from core.trees t
     where t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' and t.real_guess_count > 0
       and (core.synthetic_visible() or t.owner_id < 9000000000000)
     group by t.owner_id)
  select p.owner_id, p.tree_id, p.since,
         case when p.trees = 1 then p.n else (
           select count(distinct g.guesser_id)::int from core.trees t join core.guesses g on g.tree_id = t.id and g.deleted_at is null
            where t.owner_id = p.owner_id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
              and (core.synthetic_visible() or g.guesser_id < 9000000000000)) end as score
    from p;

create or replace function core.board_scores(p_since timestamptz) returns table(category text, scope_value text, tree_id uuid, owner_id bigint, tree_created timestamptz, score integer)
language sql stable as $$
  with pts_all as (
    select v.tree_id as tid, v.owner_id as oid, v.since as tc, u.region as reg, v.score as n
      from core.person_points v join core.users u on u.id = v.owner_id
     where p_since = '-infinity'::timestamptz
  ), pts_window as (
    select (array_agg(x.tid order by x.k desc, x.tc, x.tid))[1] as tid, x.oid, min(x.tc) as tc, x.reg,
           (select count(distinct g.guesser_id)::int from core.trees t join core.guesses g on g.tree_id = t.id and g.deleted_at is null and g.created_at >= p_since
             where t.owner_id = x.oid and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
               and (core.synthetic_visible() or g.guesser_id < 9000000000000)) as n
      from (select t.id as tid, t.owner_id as oid, t.created_at as tc, u.region as reg, count(*) as k
              from core.guesses g
              join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
              join core.users u on u.id = t.owner_id
             where p_since > '-infinity'::timestamptz and g.deleted_at is null and g.created_at >= p_since
               and (core.synthetic_visible() or (t.owner_id < 9000000000000 and g.guesser_id < 9000000000000))
             group by t.id, t.owner_id, t.created_at, u.region) x
     group by x.oid, x.reg
  ), pts as (
    select * from pts_all union all select * from pts_window
  ), gf as (
    select s.id as tid, x.uid as oid, s.since as tc, sum(x.c)::int as n
      from (select tt.owner_id as uid, count(*) as c from core.tree_gifts g join core.trees tt on tt.id = g.tree_id
             where g.deleted_at is null and g.created_at >= p_since and tt.kind = 'personal'
               and (core.synthetic_visible() or (tt.owner_id < 9000000000000 and g.sender_id < 9000000000000)) group by tt.owner_id
            union all
            select g.sender_id, count(*) from core.tree_gifts g
             where g.deleted_at is null and g.created_at >= p_since
               and (core.synthetic_visible() or g.sender_id < 9000000000000) group by g.sender_id) x
      cross join lateral (   -- the listed tree the person is shown with: their most-answered one
        select t.id, min(t.created_at) over () as since from core.trees t
         where t.owner_id = x.uid and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
         order by t.real_guess_count desc, t.created_at, t.id limit 1) s
     where core.synthetic_visible() or x.uid < 9000000000000
     group by s.id, x.uid, s.since
  )
  select 'points', '', tid, oid, tc, n from pts
  union all select 'region', reg, tid, oid, tc, n from pts where reg is not null
  union all select 'gifts', '', tid, oid, tc, n from gf
$$;

-- the old day / region boards: the same scores as above, so the two boards cannot disagree
create or replace function core.refresh_leaderboard_legacy() returns table(scope_name text, n_rows bigint) language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('leaderboard.refresh'));
  delete from core.leaderboard_cache;
  insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count)
    select 'day', '', x.rn, x.tree_id, x.owner_id, x.score from (
      select s.*, row_number() over (order by s.score desc, s.tree_created, s.tree_id)::int as rn from core.board_scores(now() - interval '1 day') s where s.category = 'points') x
    where x.rn <= 100;
  insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count)
    select 'region', x.scope_value, x.rn, x.tree_id, x.owner_id, x.score from (
      select s.*, row_number() over (partition by s.scope_value order by s.score desc, s.tree_created, s.tree_id)::int as rn from core.board_scores('-infinity') s where s.category = 'region') x
    where x.rn <= 100;
  return query select lc.scope, count(*) from core.leaderboard_cache lc group by lc.scope order by lc.scope;
end $$;

-- one row per person and day: the friends who answered this owner for the first time that day, whichever tree it was
create or replace function core.marathon_scores(p_day date, p_tz text) returns table(owner_id bigint, tree_id uuid, tree_created timestamptz, score integer) language sql stable as $$
  select x.owner_id, (array_agg(x.tid order by x.k desc, x.tc, x.tid))[1], min(x.tc), sum(x.k)::int
    from (select t.owner_id, t.id as tid, t.created_at as tc, count(distinct g.guesser_id) as k
            from core.guesses g
            join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null
            join core.users u on u.id = t.owner_id and u.deleted_at is null and u.timezone = p_tz
           where g.created_at >= (p_day::timestamp at time zone p_tz) and g.created_at < ((p_day + 1)::timestamp at time zone p_tz)
             and g.deleted_at is null and g.guesser_id <> t.owner_id
             and (core.synthetic_visible() or (t.owner_id < 9000000000000 and g.guesser_id < 9000000000000))
             and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at)
           group by t.owner_id, t.id, t.created_at) x
   group by x.owner_id
$$;

-- the anti-cheat flags look at the same answers the marathon counted
create or replace function core.flag_marathon(p_marathon bigint)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
declare v_day date; v_tz text; n integer;
begin
  select day, timezone into v_day, v_tz from core.marathons where id = p_marathon;
  if not found then return 0; end if;
  with c as (
    select t.owner_id, g.created_at, u.created_at as joined, u.referrer_id,
           (count(*) over (partition by t.owner_id order by g.created_at range between current row and interval '1 minute' following))::int as in_minute
      from core.marathon_results r
      join core.trees t on t.owner_id = r.user_id and t.kind = 'personal' and t.deleted_at is null
      join core.guesses g on g.tree_id = t.id and g.deleted_at is null and g.guesser_id <> t.owner_id and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at)
           and g.created_at >= (v_day::timestamp at time zone v_tz) and g.created_at < ((v_day + 1)::timestamp at time zone v_tz)
      join core.users u on u.id = g.guesser_id
     where r.marathon_id = p_marathon and r.reward_points > 0),
  per_owner as (
    select owner_id, count(*)::int as total,
           (count(*) filter (where joined > created_at - interval '24 hours'))::int as fresh,
           max(in_minute)::int as burst
      from c group by owner_id),
  refs as (
    select owner_id, max(k)::int as top_ref
      from (select owner_id, count(*) as k from c where referrer_id is not null group by owner_id, referrer_id) x group by owner_id),
  f as (
    select p.owner_id, 'fresh_accounts'::text as reason, jsonb_build_object('guessers', p.total, 'fresh', p.fresh) as details
      from per_owner p where p.fresh >= 5 and p.fresh * 10 >= p.total * 6
    union all
    select p.owner_id, 'burst', jsonb_build_object('guessers', p.total, 'perMinute', p.burst)
      from per_owner p where p.burst >= 10
    union all
    select p.owner_id, 'same_referrer', jsonb_build_object('guessers', p.total, 'sameReferrer', r.top_ref)
      from per_owner p join refs r on r.owner_id = p.owner_id where r.top_ref >= 5 and r.top_ref * 10 >= p.total * 6)
  insert into core.marathon_flags(marathon_id, owner_id, reason, details)
    select p_marathon, f.owner_id, f.reason, f.details from f
  on conflict (marathon_id, owner_id, reason) do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

-- daily tasks: one friend, one owner, one point
create or replace function core.daily_task_progress(p_user bigint, p_code text, p_day date, p_tz text)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
AS $function$
declare a timestamptz := p_day::timestamp at time zone p_tz; b timestamptz := (p_day + 1)::timestamp at time zone p_tz; n integer;
begin
  if p_code in ('guess_1', 'guess_3') then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id
     where g.guesser_id = p_user and g.deleted_at is null and t.deleted_at is null and t.owner_id <> p_user and g.created_at >= a and g.created_at < b
       and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at);
  elsif p_code in ('friend_guessed', 'friends_guessed_3') then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id join core.users u on u.id = g.guesser_id
     where t.owner_id = p_user and t.deleted_at is null and g.guesser_id <> p_user and g.deleted_at is null
       and u.deleted_at is null and u.banned_at is null and g.created_at >= a and g.created_at < b
       and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at);
  elsif p_code = 'wish_1' then
    select count(distinct t.owner_id) into n from core.letters l join core.trees t on t.id = l.tree_id
     where l.author_id = p_user and l.deleted_at is null and not l.removed_by_moderation and t.deleted_at is null and t.owner_id <> p_user and l.created_at >= a and l.created_at < b;
  elsif p_code = 'high_score' then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id
     where g.guesser_id = p_user and g.deleted_at is null and t.deleted_at is null and t.owner_id <> p_user and g.score >= 7 and g.created_at >= a and g.created_at < b
       and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at);
  else
    raise exception 'AJ_TASK_NOT_TODAY' using errcode = 'AJ011';
  end if;
  return n;
end $function$;

-- a friend who joined counts once, with their best tree
create or replace function core.referral_stats(p_user bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  with j as (select id from core.users where referrer_id = p_user and deleted_at is null),
  lv as (select b.level, count(*)::int n from (
         select distinct on (t.owner_id) t.level from core.trees t join j on j.id = t.owner_id where t.kind = 'personal' and t.deleted_at is null
          order by t.owner_id, t.guess_count desc, t.created_at) b group by b.level)
  select jsonb_build_object(
    'opened', (select count(distinct o.viewer_id) from core.tree_opens o join core.trees t on t.id = o.tree_id join core.users v on v.id = o.viewer_id where t.owner_id = p_user and v.deleted_at is null),
    'joined', (select count(*) from j),
    'guessed', (select count(*) from j where exists(select 1 from core.guesses g where g.guesser_id = j.id and g.deleted_at is null)),
    'treeLevels', jsonb_build_object('plain', coalesce((select n from lv where level = 'plain'), 0), 'silver', coalesce((select n from lv where level = 'silver'), 0),
                                     'gold', coalesce((select n from lv where level = 'gold'), 0), 'diamond', coalesce((select n from lv where level = 'diamond'), 0)));
$function$;
