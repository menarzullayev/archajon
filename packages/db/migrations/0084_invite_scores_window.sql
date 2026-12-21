-- 0084 (2026-12-21): core.marathon_invite_scores reads only the invitees whose first moment can fall in the local day.
-- The old version checked every referred user with two correlated sub-selects (577 897 loops on prod, not finished in 120 s, limit 15 s).
-- Same result: a candidate is any user with a personal tree or a guess created in the day window; the exact moment (least of the two) and the
-- exact day filter are applied as before, so a user whose first moment is outside the day is still excluded.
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
           where u.referrer_id is not null and u.deleted_at is null) q
    join core.users r on r.id = q.referrer_id and r.deleted_at is null and r.timezone = p_tz
   where q.at >= (p_day::timestamp at time zone p_tz) and q.at < ((p_day + 1)::timestamp at time zone p_tz)
   group by q.referrer_id;
$$;
