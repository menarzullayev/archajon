-- 0028 ARCHA.35: tree privacy (visibility), hidden guesser names, marathon fraud flags.
-- Defaults keep today's behaviour: every tree is 'link', every guess shows its name.

-- ===== tree privacy =====
-- link     = anyone with the link may guess; the tree appears in the friends/day/region rankings (what every tree was until now)
-- unlisted = anyone with the link may guess; the tree is never listed in a ranking
-- closed   = no new guesses (the API answers TREE_CLOSED); the owner may reopen it; not listed either
alter table core.trees add column visibility text not null default 'link' check (visibility in ('link','unlisted','closed'));

-- ===== hidden name =====
-- The guess keeps guesser_id (abuse handling, admin); when name_hidden is true the API shows nobody's name, only a localized "Anonim" label.
-- display_name then holds the constant 'Anonim': the name the guesser typed is not stored.
alter table core.guesses add column name_hidden boolean not null default false;

-- ===== the day/region leaderboard cache lists 'link' trees only =====
create or replace function core.refresh_leaderboard() returns table(scope_name text, n_rows bigint) language plpgsql as $$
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
      select t.id, t.owner_id, u.region, coalesce(c.n, 0) as n,
             row_number() over (partition by u.region order by coalesce(c.n, 0) desc, t.created_at, t.id)::int as rn
        from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
        left join (select g.tree_id, count(*)::int as n from core.guesses g where g.deleted_at is null group by g.tree_id) c on c.tree_id = t.id
       where u.region is not null) x
    where x.rn <= 100;
  return query select lc.scope, count(*) from core.leaderboard_cache lc group by lc.scope order by lc.scope;
end $$;

-- ===== marathon fraud flags =====
-- A winner is only FLAGGED, never banned or stripped of the reward: staff review the flag (admin actions finance.flags_list / finance.marathon_flag_review).
-- details holds counts only (never ids or names). One flag per (marathon, owner, reason), so a second pass adds nothing.
create table core.marathon_flags (
  id           bigserial primary key,
  marathon_id  bigint not null references core.marathons(id) on delete cascade,
  owner_id     bigint not null references core.users(id),
  reason       text not null check (reason in ('fresh_accounts','same_referrer','burst')),
  details      jsonb not null default '{}'::jsonb,
  status       text not null default 'open' check (status in ('open','confirmed','dismissed')),
  created_at   timestamptz not null default now(),
  reviewed_by  bigint references core.users(id),
  reviewed_at  timestamptz,
  unique (marathon_id, owner_id, reason),
  check ((status = 'open') = (reviewed_at is null))
);
create index marathon_flags_status_idx on core.marathon_flags(status, id);

-- Looks at the guesses that earned a rewarded place and flags (returns how many NEW flags):
--   fresh_accounts: at least 5 counted guessers, and 60 % or more of them joined less than 24 h before their guess
--   same_referrer:  at least 5 counted guessers brought by one referrer, and 60 % or more of the guessers
--   burst:          10 or more counted guesses inside one minute
-- Account age, referrer and timing are the only signals the database holds; device and address are not stored (documented, ARCHA.35).
create function core.flag_marathon(p_marathon bigint) returns integer language plpgsql as $$
declare v_day date; v_tz text; n integer;
begin
  select day, timezone into v_day, v_tz from core.marathons where id = p_marathon;
  if not found then return 0; end if;
  with c as (
    select t.owner_id, g.created_at, u.created_at as joined, u.referrer_id,
           (count(*) over (partition by t.owner_id order by g.created_at range between current row and interval '1 minute' following))::int as in_minute
      from core.marathon_results r
      join core.trees t on t.owner_id = r.user_id and t.kind = 'personal' and t.deleted_at is null
      join core.guesses g on g.tree_id = t.id and g.deleted_at is null and g.guesser_id <> t.owner_id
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
end $$;

-- close_marathons (0023) unchanged except for the flag call: flags are written in the same transaction as the results, before the marathon turns 'closed'
create or replace function core.close_marathons(p_lookback integer default 3)
returns table(o_marathon_id bigint, o_day date, o_timezone text, o_winners integer) language plpgsql as $$
declare m record; n integer;
begin
  if p_lookback is null or p_lookback < 1 or p_lookback > 30 then raise exception 'AJ_BAD_LOOKBACK' using errcode = 'AJ021'; end if;
  insert into core.marathons(day, timezone)
    select d.day, z.tz
      from (select distinct u.timezone as tz from core.users u where u.deleted_at is null) z
      cross join lateral (select ((now() at time zone z.tz)::date - k) as day from generate_series(1, p_lookback) k) d
     where exists (select 1 from core.marathon_scores(d.day, z.tz))
    on conflict (day, timezone) do nothing;

  for m in select x.id, x.day, x.timezone from core.marathons x
            where x.status = 'open' and (x.day + 1)::timestamp at time zone x.timezone <= now()
            order by x.day, x.id for update skip locked
  loop
    insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points)
      select m.id, r.owner_id, r.rk, r.score, core.marathon_reward(r.rk)
        from (select s.owner_id, s.score, (row_number() over (order by s.score desc, s.tree_created, s.tree_id))::int as rk from core.marathon_scores(m.day, m.timezone) s) r
       where r.rk <= 100;
    get diagnostics n = row_count;
    perform core.flag_marathon(m.id);
    update core.marathons set status = 'closed' where id = m.id;
    o_marathon_id := m.id; o_day := m.day; o_timezone := m.timezone; o_winners := n;
    return next;
  end loop;
end $$;

grant execute on function core.flag_marathon(bigint) to archajon_core;
