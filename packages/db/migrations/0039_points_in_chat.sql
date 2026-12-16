-- 0039 ARCHA.62 (points in the bot chat): Pro for points (B3) and the second daily marathon "most invites" (B6).
-- The only writer of points stays the ledger; this migration adds a reason, a catalogue price, an earn limit and the core marathon kind.

-- ===== B3: 30-day Pro for 60 points, one-off =====
alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image','spend_ai_video',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement','spend_letter_unlock',
   'daily_gift','daily_task','spend_pro','marathon_invites'));
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('pro_30d','point_cost',60,null,'2026-12-16+05');
-- B6: the invite marathon pays under its own reason, so a person who wins both marathons the same day is not cut by the daily_marathon limit of 50
insert into ledger.earn_limits(reason, per_user_per_day, max_per_event) values ('marathon_invites', 50, 50);

-- ===== B6: marathon kinds =====
alter table core.marathons add column kind text not null default 'guesses' check (kind in ('guesses','invites'));
alter table core.marathons drop constraint marathons_day_tz_key;
alter table core.marathons add constraint marathons_day_tz_kind_key unique (day, timezone, kind);

-- Invites that count for one cohort (local day of the INVITER + time zone): a person who came through the inviter's link counts once, on the
-- day they first created their own personal tree or first guessed on the inviter's tree (B5, the same moment the ledger pays the referral point).
create function core.marathon_invite_scores(p_day date, p_tz text)
returns table(owner_id bigint, first_at timestamptz, score integer) language sql stable as $$
  select q.referrer_id, min(q.at), count(*)::int
    from (select u.referrer_id,
                 least((select min(t.created_at) from core.trees t where t.owner_id = u.id and t.kind = 'personal'),
                       (select min(g.created_at) from core.guesses g join core.trees t on t.id = g.tree_id and t.owner_id = u.referrer_id
                         where g.guesser_id = u.id and g.deleted_at is null)) as at
            from core.users u where u.referrer_id is not null and u.deleted_at is null) q
    join core.users r on r.id = q.referrer_id and r.deleted_at is null and r.timezone = p_tz
   where q.at >= (p_day::timestamp at time zone p_tz) and q.at < ((p_day + 1)::timestamp at time zone p_tz)
   group by q.referrer_id;
$$;

create or replace function core.close_marathons(p_lookback integer default 3)
returns table(o_marathon_id bigint, o_day date, o_timezone text, o_winners integer) language plpgsql as $$
declare m record; n integer;
begin
  if p_lookback is null or p_lookback < 1 or p_lookback > 30 then raise exception 'AJ_BAD_LOOKBACK' using errcode = 'AJ021'; end if;
  insert into core.marathons(day, timezone, kind)
    select d.day, z.tz, 'guesses'
      from (select distinct u.timezone as tz from core.users u where u.deleted_at is null) z
      cross join lateral (select ((now() at time zone z.tz)::date - k) as day from generate_series(1, p_lookback) k) d
     where exists (select 1 from core.marathon_scores(d.day, z.tz))
    on conflict (day, timezone, kind) do nothing;
  insert into core.marathons(day, timezone, kind)
    select d.day, z.tz, 'invites'
      from (select distinct u.timezone as tz from core.users u where u.deleted_at is null) z
      cross join lateral (select ((now() at time zone z.tz)::date - k) as day from generate_series(1, p_lookback) k) d
     where exists (select 1 from core.marathon_invite_scores(d.day, z.tz))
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

-- pay path: an invite prize is paid under its own ledger reason (kind 'marathon_invites')
create or replace function core.pending_rewards(p_limit integer default 200)
returns table(kind text, user_id bigint, ref text, points integer, key text) language sql stable as $$
  (select 'achievement'::text, ua.user_id, ua.code, a.reward_points, 'ach:' || ua.user_id || ':' || ua.code
     from core.user_achievements ua join core.achievements a on a.code = ua.code
    where ua.paid_at is null and a.reward_points > 0
    order by ua.earned_at limit p_limit)
  union all
  (select case m.kind when 'invites' then 'marathon_invites' else 'marathon' end, r.user_id, r.marathon_id::text, r.reward_points, 'marathon:' || r.marathon_id || ':' || r.user_id
     from core.marathon_results r join core.marathons m on m.id = r.marathon_id
    where r.paid_at is null and r.reward_points > 0 and m.status in ('closed', 'paid')
    order by r.marathon_id, r.rank limit p_limit)
  union all
  (select case d.kind when 'gift' then 'daily_gift' else 'daily_task' end, d.user_id, d.day::text || case when d.code = '' then '' else ':' || d.code end, d.points,
          'daily:' || d.kind || ':' || d.user_id || ':' || d.day::text || case when d.code = '' then '' else ':' || d.code end
     from core.daily_claims d where d.paid_at is null order by d.id limit p_limit);
$$;

create or replace function core.mark_reward_paid(p_kind text, p_user bigint, p_ref text) returns boolean language plpgsql as $$
declare n integer;
begin
  if p_kind = 'achievement' then
    update core.user_achievements set paid_at = now() where user_id = p_user and code = p_ref and paid_at is null;
    get diagnostics n = row_count;
  elsif p_kind in ('marathon', 'marathon_invites') then
    update core.marathon_results set paid_at = now() where user_id = p_user and marathon_id = p_ref::bigint and paid_at is null;
    get diagnostics n = row_count;
    update core.marathons m set status = 'paid'
     where m.id = p_ref::bigint and m.status = 'closed'
       and not exists (select 1 from core.marathon_results r where r.marathon_id = m.id and r.paid_at is null and r.reward_points > 0);
  elsif p_kind in ('daily_gift', 'daily_task') then
    -- ref = '<day>' for a gift, '<day>:<code>' for a task
    update core.daily_claims set paid_at = now()
     where user_id = p_user and paid_at is null and kind = case p_kind when 'daily_gift' then 'gift' else 'task' end
       and day = split_part(p_ref, ':', 1)::date and code = coalesce(nullif(split_part(p_ref, ':', 2), ''), '');
    get diagnostics n = row_count;
  else
    raise exception 'unknown reward kind %', p_kind;
  end if;
  return n > 0;
end $$;
