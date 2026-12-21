-- 0085 (2026-12-21): core.close_marathons (every 10 min, core role 15 s) looked up every (day, timezone, kind) of the 3-day lookback on
-- every run, so the invite scores of the whole window were recomputed every 10 minutes. A day that already has its marathon row is
-- settled (its standings are written once and never change), so the run now only creates rows for days that have no row yet and
-- computes standings only for the marathons that are still open. Ranking, tie-breaks, rewards and the synthetic exclusion (0090 in the
-- scoring functions) are unchanged.
create or replace function core.close_marathons(p_lookback integer default 3)
returns table(o_marathon_id bigint, o_day date, o_timezone text, o_winners integer) language plpgsql as $$
declare m record; n integer;
begin
  if p_lookback is null or p_lookback < 1 or p_lookback > 30 then raise exception 'AJ_BAD_LOOKBACK' using errcode = 'AJ021'; end if;
  insert into core.marathons(day, timezone, kind)
    select d.day, z.tz, 'guesses'
      from (select distinct u.timezone as tz from core.users u where u.deleted_at is null) z
      cross join lateral (select ((now() at time zone z.tz)::date - k) as day from generate_series(1, p_lookback) k) d
     where not exists (select 1 from core.marathons x where x.day = d.day and x.timezone = z.tz and x.kind = 'guesses')
       and exists (select 1 from core.marathon_scores(d.day, z.tz))
    on conflict (day, timezone, kind) do nothing;
  insert into core.marathons(day, timezone, kind)
    select d.day, z.tz, 'invites'
      from (select distinct u.timezone as tz from core.users u where u.deleted_at is null) z
      cross join lateral (select ((now() at time zone z.tz)::date - k) as day from generate_series(1, p_lookback) k) d
     where not exists (select 1 from core.marathons x where x.day = d.day and x.timezone = z.tz and x.kind = 'invites')
       and exists (select 1 from core.marathon_invite_scores(d.day, z.tz))
    on conflict (day, timezone, kind) do nothing;

  for m in select x.id, x.day, x.timezone, x.kind from core.marathons x
            where x.status = 'open' and (x.day + 1)::timestamp at time zone x.timezone <= now()
            order by x.day, x.id for update skip locked
  loop
    if m.kind = 'guesses' then
      insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points)
        select m.id, r.owner_id, r.rk, r.score, core.marathon_reward(r.rk)
          from (select s.owner_id, s.score, (row_number() over (order by s.score desc, s.tree_created, s.tree_id))::int as rk from core.marathon_scores(m.day, m.timezone) s) r
         where r.rk <= 100;
      get diagnostics n = row_count;
      perform core.flag_marathon(m.id);
    else
      insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points)
        select m.id, r.owner_id, r.rk, r.score, core.marathon_reward(r.rk)
          from (select s.owner_id, s.score, (row_number() over (order by s.score desc, s.first_at, s.owner_id))::int as rk from core.marathon_invite_scores(m.day, m.timezone) s) r
         where r.rk <= 100;
      get diagnostics n = row_count;
    end if;
    update core.marathons set status = 'closed' where id = m.id;
    o_marathon_id := m.id; o_day := m.day; o_timezone := m.timezone; o_winners := n;
    return next;
  end loop;
end $$;
