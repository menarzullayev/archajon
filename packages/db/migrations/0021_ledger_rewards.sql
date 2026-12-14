-- 0021 ARCHA.22 (ledger F6): achievements and marathon prizes are paid by the worker THROUGH the ledger (D8: the ledger is the only writer of points).
-- core remembers what has been paid; the ledger entry key makes a repeat harmless, so "paid in the ledger, not yet marked here" heals itself.
alter table core.user_achievements add column paid_at timestamptz;

create function core.pending_rewards(p_limit integer default 200)
returns table(kind text, user_id bigint, ref text, points integer, key text) language sql stable as $$
  (select 'achievement'::text, ua.user_id, ua.code, a.reward_points, 'ach:' || ua.user_id || ':' || ua.code
     from core.user_achievements ua join core.achievements a on a.code = ua.code
    where ua.paid_at is null and a.reward_points > 0
    order by ua.earned_at limit p_limit)
  union all
  (select 'marathon'::text, r.user_id, r.marathon_id::text, r.reward_points, 'marathon:' || r.marathon_id || ':' || r.user_id
     from core.marathon_results r join core.marathons m on m.id = r.marathon_id
    where r.paid_at is null and r.reward_points > 0 and m.status in ('closed', 'paid')
    order by r.marathon_id, r.rank limit p_limit);
$$;

-- true when this call marked the reward paid; a marathon becomes 'paid' once none of its prizes is left
create function core.mark_reward_paid(p_kind text, p_user bigint, p_ref text) returns boolean language plpgsql as $$
declare n integer;
begin
  if p_kind = 'achievement' then
    update core.user_achievements set paid_at = now() where user_id = p_user and code = p_ref and paid_at is null;
    get diagnostics n = row_count;
  elsif p_kind = 'marathon' then
    update core.marathon_results set paid_at = now() where user_id = p_user and marathon_id = p_ref::bigint and paid_at is null;
    get diagnostics n = row_count;
    update core.marathons m set status = 'paid'
     where m.id = p_ref::bigint and m.status = 'closed'
       and not exists (select 1 from core.marathon_results r where r.marathon_id = m.id and r.paid_at is null and r.reward_points > 0);
  else
    raise exception 'unknown reward kind %', p_kind;
  end if;
  return n > 0;
end $$;

insert into jobs.schedules(name, cron, next_run_at) values ('ledger.pay_rewards', '*/10 * * * *', now());
