-- 0105 (2026-12-22): the two failing schedules, measured on prod (read-only EXPLAIN ANALYZE, 2026-12-22).
--
-- core.close_marathons (core role 15 s) failed every run because it was one statement doing, for every time zone and every day of
-- the lookback, a full day scan of the answers (core.marathon_scores / marathon_invite_scores: 2-7 s each even for an empty zone),
-- plus a scan of all 1M users to list the time zones (4.6-7 s). It never reached the day that had answers, so it never closed.
-- Now: the zones come from core.marathon_zones (kept by a trigger on core.users), and each run does at most ~5 s of work: it takes the
-- (day, zone, kind) units without a marathon row, least recently checked first, and stops once 5 s have passed. A unit checked in the
-- last 10 minutes is skipped, so an empty unit is not recomputed on every run. A late answer on an empty unit still counts once its
-- check is older than 10 minutes (the existing rule: days with no row are re-scored while they are in the lookback).
--
-- ledger.balance_mismatches (ledger role 10 s): the join aggregated the entries of 10 000 users with a hash on the whole entries table
-- (22 s on prod, cold). A lateral per-account sum uses ledger_entries_user_idx (1.5 s measured for the same 10 000 accounts).
-- Same result: the accounts of the given users whose balance differs from the sum of their entries.

create table core.marathon_zones (timezone text primary key);
insert into core.marathon_zones(timezone) select distinct timezone from core.users where deleted_at is null and timezone is not null on conflict do nothing;

-- security definer: any role that writes users may write the zone list
create or replace function core.zone_seen() returns trigger language plpgsql security definer set search_path = core, pg_temp as $$
begin
  if new.timezone is not null then insert into core.marathon_zones(timezone) values (new.timezone) on conflict do nothing; end if;
  return new;
end $$;
create trigger users_zone_seen after insert or update of timezone on core.users for each row execute function core.zone_seen();

create table core.marathon_checks (
  day        date not null,
  timezone   text not null,
  kind       text not null,
  checked_at timestamptz not null default now(),
  primary key (day, timezone, kind)
);

create or replace function core.close_marathons(p_lookback integer default 3)
returns table(o_marathon_id bigint, o_day date, o_timezone text, o_winners integer) language plpgsql as $$
declare u record; m_id bigint; n integer; t0 timestamptz := clock_timestamp();
begin
  if p_lookback is null or p_lookback < 1 or p_lookback > 30 then raise exception 'AJ_BAD_LOOKBACK' using errcode = 'AJ021'; end if;
  create temp table if not exists marathon_rank_tmp (owner_id bigint, score integer, rk integer) on commit delete rows;
  -- marathons already open (made by hand or by an earlier run) whose day has ended: closed once, as before (row locks skip what another closer holds)
  for u in select x.id as mid, x.day, x.timezone as tz, x.kind from core.marathons x
            where x.status = 'open' and (x.day + 1)::timestamp at time zone x.timezone <= now()
            order by x.day, x.id for update skip locked
  loop
    m_id := u.mid;
    if u.kind = 'guesses' then
      insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points)
        select m_id, r.owner_id, r.rk, r.score, core.marathon_reward(r.rk)
          from (select s.owner_id, s.score, (row_number() over (order by s.score desc, s.tree_created, s.tree_id))::int as rk from core.marathon_scores(u.day, u.tz) s) r
         where r.rk <= 100;
      get diagnostics n = row_count;
      perform core.flag_marathon(m_id);
    else
      insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points)
        select m_id, r.owner_id, r.rk, r.score, core.marathon_reward(r.rk)
          from (select s.owner_id, s.score, (row_number() over (order by s.score desc, s.first_at, s.owner_id))::int as rk from core.marathon_invite_scores(u.day, u.tz) s) r
         where r.rk <= 100;
      get diagnostics n = row_count;
    end if;
    update core.marathons set status = 'closed' where id = m_id;
    o_marathon_id := m_id; o_day := u.day; o_timezone := u.tz; o_winners := n;
    return next;
  end loop;

  for u in
    select x.tz, x.day, x.kind, c.checked_at
      from (select z.timezone as tz, ((now() at time zone z.timezone)::date - k) as day, kd.kind
              from core.marathon_zones z
              cross join generate_series(1, p_lookback) k
              cross join (values ('guesses'), ('invites')) kd(kind)) x
      left join core.marathon_checks c on c.day = x.day and c.timezone = x.tz and c.kind = x.kind
     where not exists (select 1 from core.marathons m where m.day = x.day and m.timezone = x.tz and m.kind = x.kind)
       and (c.checked_at is null or c.checked_at < now() - interval '10 minutes')
     order by c.checked_at nulls first, x.day, x.tz, x.kind
  loop
    exit when clock_timestamp() - t0 > interval '5 seconds';
    insert into core.marathon_checks(day, timezone, kind, checked_at) values (u.day, u.tz, u.kind, now())
      on conflict (day, timezone, kind) do update set checked_at = excluded.checked_at;
    delete from marathon_rank_tmp;
    if u.kind = 'guesses' then
      insert into marathon_rank_tmp select s.owner_id, s.score, (row_number() over (order by s.score desc, s.tree_created, s.tree_id))::int
        from core.marathon_scores(u.day, u.tz) s;
    else
      insert into marathon_rank_tmp select s.owner_id, s.score, (row_number() over (order by s.score desc, s.first_at, s.owner_id))::int
        from core.marathon_invite_scores(u.day, u.tz) s;
    end if;
    get diagnostics n = row_count;
    if n = 0 then continue; end if;
    insert into core.marathons(day, timezone, kind, status) values (u.day, u.tz, u.kind, 'closed') on conflict (day, timezone, kind) do nothing returning id into m_id;
    if m_id is null then continue; end if;
    insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points)
      select m_id, r.owner_id, r.rk, r.score, core.marathon_reward(r.rk) from marathon_rank_tmp r where r.rk <= 100;
    get diagnostics n = row_count;
    if u.kind = 'guesses' then perform core.flag_marathon(m_id); end if;
    o_marathon_id := m_id; o_day := u.day; o_timezone := u.tz; o_winners := n;
    return next;
  end loop;
end $$;

create or replace function ledger.balance_mismatches(p_users bigint[])
returns table(user_id bigint, balance bigint, s bigint) language sql stable as $$
  select a.user_id, a.balance, x.s
    from ledger.accounts a
    cross join lateral (select coalesce(sum(e.delta), 0)::bigint as s from ledger.entries e where e.user_id = a.user_id) x
   where a.user_id = any(p_users) and a.balance <> x.s;
$$;

grant select, insert, update, delete on core.marathon_zones, core.marathon_checks to archajon_core;
