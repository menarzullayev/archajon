-- 0041 ARCHA.62 B7: today's live standings of one marathon (kind 'guesses' or 'invites') for the bot's rating screen.
-- Same cohort (local day + time zone), same scoring functions and the same tie-breaks as core.close_marathons (0039), so the list a person sees
-- is the list that will be paid. Returns the requested slice AND the caller's own row (mine = true) even when it is outside the slice.
-- A person who hides their name (user_settings.show_name_publicly = false) comes back with name_hidden = true and no name.
create function core.marathon_standings(p_kind text, p_day date, p_tz text, p_user bigint, p_offset integer, p_limit integer)
returns table(rank integer, user_id bigint, first_name text, name_hidden boolean, score integer, total integer, mine boolean) language sql stable as $$
  with g as (select s.owner_id, s.score, (row_number() over (order by s.score desc, s.tree_created, s.tree_id))::int as rk
               from core.marathon_scores(p_day, p_tz) s where p_kind = 'guesses'),
       i as (select s.owner_id, s.score, (row_number() over (order by s.score desc, s.first_at, s.owner_id))::int as rk
               from core.marathon_invite_scores(p_day, p_tz) s where p_kind = 'invites'),
       r as (select * from g union all select * from i),
       n as (select count(*)::int as c from r)
  select r.rk, r.owner_id, u.first_name, not coalesce(us.show_name_publicly, true), r.score, n.c, r.owner_id = p_user
    from r cross join n
    join core.users u on u.id = r.owner_id
    left join core.user_settings us on us.user_id = r.owner_id
   where (r.rk > p_offset and r.rk <= p_offset + p_limit) or r.owner_id = p_user
   order by r.rk;
$$;
