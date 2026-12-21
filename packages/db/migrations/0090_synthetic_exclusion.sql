-- Synthetic load-test people (ids >= 9e12, LOAD_TEST_MIN_USER_ID) must never be seen, ranked against or paid to a real person.
-- They stay in the database (nothing is deleted). The filters live in the queries that fill the caches and the boards, so a
-- board's top 100 is a real top 100. Load tests can see the synthetic rows only when the database role says so
-- (core.synthetic_visible(): ALTER ROLE ... SET archajon.include_load_test = 'on' by the operator; no request can set it).

create or replace function core.synthetic_visible() returns boolean
language sql stable as $$ select coalesce(current_setting('archajon.include_load_test', true), '') = 'on' $$;
revoke all on function core.synthetic_visible() from public;
grant execute on function core.synthetic_visible() to public;

-- the all-time points counter, real guessers only (the synthetic guessers no longer count for a real tree)
alter table core.trees add column if not exists real_guess_count integer not null default 0 check (real_guess_count >= 0);
update core.trees t set real_guess_count = c.n
  from (select tree_id, count(*)::int as n from core.guesses where deleted_at is null and guesser_id < 9000000000000 group by tree_id) c
 where c.tree_id = t.id;

-- the triggers keep both counters exact (0064 definitions + the real counter)
create or replace function core.inbox_on_guess() returns trigger language plpgsql as $$
declare v_owner bigint; n integer;
begin
  update core.trees set guess_count = guess_count + (case when new.deleted_at is null then 1 else 0 end),
                        real_guess_count = real_guess_count + (case when new.deleted_at is null and new.guesser_id < 9000000000000 then 1 else 0 end)
   where id = new.tree_id returning owner_id, real_guess_count into v_owner, n;
  -- a synthetic answer never reaches the owner's inbox or the tier-up pushes; the tier counts real answers
  if v_owner is null or v_owner = new.guesser_id then return new; end if;
  if new.guesser_id >= 9000000000000 and not core.synthetic_visible() then return new; end if;
  insert into core.inbox_events(user_id, kind, guess_id) values (v_owner, 'friend_guessed', new.id);
  if n in (15, 25) then
    insert into core.inbox_events(user_id, kind, value) values (v_owner, 'tier_up', case n when 15 then 25 else 40 end)
    on conflict (user_id, value) where kind = 'tier_up' do nothing;
  end if;
  return new;
end $$;

create or replace function core.guess_count_sync() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    update core.trees set guess_count = guess_count - 1,
                          real_guess_count = real_guess_count - (case when old.deleted_at is null and old.guesser_id < 9000000000000 then 1 else 0 end)
     where id = old.tree_id;
  elsif old.deleted_at is null then
    update core.trees set guess_count = guess_count - 1,
                          real_guess_count = real_guess_count - (case when old.guesser_id < 9000000000000 then 1 else 0 end)
     where id = new.tree_id;
  else
    update core.trees set guess_count = guess_count + 1,
                          real_guess_count = real_guess_count + (case when new.guesser_id < 9000000000000 then 1 else 0 end)
     where id = new.tree_id;
  end if;
  return null;
end $$;

-- every (category, scope_value, tree) with its score: real owners and real guessers only (0070 definition + the filters)
create or replace function core.board_scores(p_since timestamp with time zone)
 returns table(category text, scope_value text, tree_id uuid, owner_id bigint, tree_created timestamp with time zone, score integer)
 language sql
 stable
as $function$
  with pts_all as (
    select t.id as tid, t.owner_id as oid, t.created_at as tc, u.region as reg, t.real_guess_count as n
      from core.trees t join core.users u on u.id = t.owner_id
     where p_since = '-infinity'::timestamptz and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' and t.real_guess_count > 0
       and (core.synthetic_visible() or (t.owner_id < 9000000000000))
  ), pts_window as (
    select t.id as tid, t.owner_id as oid, t.created_at as tc, u.region as reg, count(*)::int as n
      from core.guesses g
      join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
      join core.users u on u.id = t.owner_id
     where p_since > '-infinity'::timestamptz and g.deleted_at is null and g.created_at >= p_since
       and (core.synthetic_visible() or (t.owner_id < 9000000000000 and g.guesser_id < 9000000000000))
     group by t.id, t.owner_id, t.created_at, u.region
  ), pts as (
    select * from pts_all union all select * from pts_window
  ), gf as (
    select t.id as tid, t.owner_id as oid, t.created_at as tc, sum(x.c)::int as n
      from (select tt.owner_id as uid, count(*) as c from core.tree_gifts g join core.trees tt on tt.id = g.tree_id
             where g.deleted_at is null and g.created_at >= p_since and tt.kind = 'personal'
               and (core.synthetic_visible() or (tt.owner_id < 9000000000000 and g.sender_id < 9000000000000)) group by tt.owner_id
            union all
            select g.sender_id, count(*) from core.tree_gifts g
             where g.deleted_at is null and g.created_at >= p_since
               and (core.synthetic_visible() or g.sender_id < 9000000000000) group by g.sender_id) x
      join core.trees t on t.owner_id = x.uid and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
     where core.synthetic_visible() or x.uid < 9000000000000
     group by t.id, t.owner_id, t.created_at
  )
  select 'points', '', tid, oid, tc, n from pts
  union all select 'region', reg, tid, oid, tc, n from pts where reg is not null
  union all select 'gifts', '', tid, oid, tc, n from gf
$function$;

-- the day and region caches (0070 definition + the filters; the region board uses the real counter)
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
        from (select g.tree_id, count(*)::int as n from core.guesses g
               where g.created_at >= now() - interval '1 day' and g.deleted_at is null
                 and (core.synthetic_visible() or g.guesser_id < 9000000000000) group by g.tree_id) c
        join core.trees t on t.id = c.tree_id where t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
         and (core.synthetic_visible() or t.owner_id < 9000000000000)) x
    where x.rn <= 100;
  insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count)
    select 'region', x.region, x.rn, x.id, x.owner_id, x.n from (
      select t.id, t.owner_id, u.region, t.real_guess_count as n,
             row_number() over (partition by u.region order by t.real_guess_count desc, t.created_at, t.id)::int as rn
        from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
       where u.region is not null and t.real_guess_count > 0 and (core.synthetic_visible() or u.id < 9000000000000)) x
    where x.rn <= 100;
  return query select lc.scope, count(*) from core.leaderboard_cache lc group by lc.scope order by lc.scope;
end $function$;

-- the marathon: a real owner's score counts real guessers only (0023 definition + the filters)
create or replace function core.marathon_scores(p_day date, p_tz text)
returns table(owner_id bigint, tree_id uuid, tree_created timestamptz, score integer) language sql stable as $$
  select t.owner_id, t.id, t.created_at, count(distinct g.guesser_id)::int
    from core.guesses g
    join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null
    join core.users u on u.id = t.owner_id and u.deleted_at is null and u.timezone = p_tz
   where g.created_at >= (p_day::timestamp at time zone p_tz) and g.created_at < ((p_day + 1)::timestamp at time zone p_tz)
     and g.deleted_at is null and g.guesser_id <> t.owner_id
     and (core.synthetic_visible() or (t.owner_id < 9000000000000 and g.guesser_id < 9000000000000))
   group by t.owner_id, t.id, t.created_at;
$$;

-- the invitations of the marathon: real referrers and real invitees only (0084 definition + the filters)
create or replace function core.marathon_invite_scores(p_day date, p_tz text)
returns table(owner_id bigint, first_at timestamptz, score integer) language sql stable as $$
  with win as (select (p_day::timestamp at time zone p_tz) as lo, ((p_day + 1)::timestamp at time zone p_tz) as hi),
       cand as (
         select t.owner_id as id from core.trees t, win
          where t.kind = 'personal' and t.created_at >= win.lo and t.created_at < win.hi
         union
         select g.guesser_id from core.guesses g, win
          where g.created_at >= win.lo and g.created_at < win.hi and g.deleted_at is null)
  select q.referrer_id, min(q.at), count(*)::int
    from (select u.referrer_id,
                 least((select min(t.created_at) from core.trees t where t.owner_id = u.id and t.kind = 'personal'),
                       (select min(g.created_at) from core.guesses g join core.trees t on t.id = g.tree_id and t.owner_id = u.referrer_id
                         where g.guesser_id = u.id and g.deleted_at is null)) as at
            from cand join core.users u on u.id = cand.id
           where u.referrer_id is not null and u.deleted_at is null
             and (core.synthetic_visible() or (u.id < 9000000000000 and u.referrer_id < 9000000000000))) q
    join core.users r on r.id = q.referrer_id and r.deleted_at is null and r.timezone = p_tz
   where q.at >= (p_day::timestamp at time zone p_tz) and q.at < ((p_day + 1)::timestamp at time zone p_tz)
   group by q.referrer_id;
$$;

-- the boards are rebuilt by their 5-minute refresh jobs (a rebuild in the migration would run for minutes at 1M answers)
