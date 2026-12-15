-- 0023 ARCHA.28 (worker W17): the daily marathon is closed by the worker (schedule core.close_marathons), in SQL, in the user's LOCAL day.
-- Score = guesses received that local day on the owner's personal tree, only by OTHER users, one per guesser per tree, live rows only.
-- Rank = score desc, then the earlier tree, then tree id. Top 100 get points: 1st 50, 2nd-3rd 30, 4th-10th 15, 11th-100th 5
-- (never above the ledger earn limit daily_marathon = 50 per user per day). payRewards (0021) pays; this function only decides.

create function core.marathon_reward(p_rank integer) returns integer language sql immutable as $$
  select case when p_rank is null or p_rank < 1 or p_rank > 100 then 0
              when p_rank = 1 then 50 when p_rank <= 3 then 30 when p_rank <= 10 then 15 else 5 end;
$$;

-- the guesses that count for one cohort (local day + time zone)
create function core.marathon_scores(p_day date, p_tz text)
returns table(owner_id bigint, tree_id uuid, tree_created timestamptz, score integer) language sql stable as $$
  select t.owner_id, t.id, t.created_at, count(distinct g.guesser_id)::int
    from core.guesses g
    join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null
    join core.users u on u.id = t.owner_id and u.deleted_at is null and u.timezone = p_tz
   where g.created_at >= (p_day::timestamp at time zone p_tz) and g.created_at < ((p_day + 1)::timestamp at time zone p_tz)
     and g.deleted_at is null and g.guesser_id <> t.owner_id
   group by t.owner_id, t.id, t.created_at;
$$;

-- Closes every marathon whose local day has ended. Cohorts without a row yet are created for the last p_lookback days
-- (only if somebody scored), so a worker that was down for a while catches up. Safe to run twice and from two workers at once:
-- a marathon row is locked (skip locked) while it is closed, and a closed marathon is never touched again.
create function core.close_marathons(p_lookback integer default 3)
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
    update core.marathons set status = 'closed' where id = m.id;
    o_marathon_id := m.id; o_day := m.day; o_timezone := m.timezone; o_winners := n;
    return next;
  end loop;
end $$;

insert into jobs.schedules(name, cron, next_run_at) values ('core.close_marathons', '*/10 * * * *', now());
