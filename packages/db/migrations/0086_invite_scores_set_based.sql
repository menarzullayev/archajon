-- 0086 (2026-12-21): core.marathon_invite_scores without the per-user correlated sub-selects (0084 + 0090 filters).
-- The first moment of each candidate invitee is computed set-wise: the earliest personal tree and the earliest guess on the
-- inviter's tree, each in one grouped pass over the candidates. least() ignores a missing side, as the old sub-selects did.
-- Same result as 0090 for the same data; the synthetic exclusion is kept as it was.
-- core.synthetic_visible() is defined here too (same body as 0090) because this file runs before 0090 on a fresh database.
create or replace function core.synthetic_visible() returns boolean
language sql stable as $$ select coalesce(current_setting('archajon.include_load_test', true), '') = 'on' $$;
revoke all on function core.synthetic_visible() from public;
grant execute on function core.synthetic_visible() to public;

create or replace function core.marathon_invite_scores(p_day date, p_tz text)
returns table(owner_id bigint, first_at timestamptz, score integer) language sql stable as $$
  with win as (select (p_day::timestamp at time zone p_tz) as lo, ((p_day + 1)::timestamp at time zone p_tz) as hi),
       cand as (
         select t.owner_id as id from core.trees t, win
          where t.kind = 'personal' and t.created_at >= win.lo and t.created_at < win.hi
         union
         select g.guesser_id from core.guesses g, win
          where g.created_at >= win.lo and g.created_at < win.hi and g.deleted_at is null),
       cu as (
         select u.id, u.referrer_id from cand join core.users u on u.id = cand.id
          where u.referrer_id is not null and u.deleted_at is null
            and (core.synthetic_visible() or (u.id < 9000000000000 and u.referrer_id < 9000000000000))),
       tmin as (
         select t.owner_id as id, min(t.created_at) as at from core.trees t join cu on cu.id = t.owner_id
          where t.kind = 'personal' group by t.owner_id),
       gmin as (
         select g.guesser_id as id, min(g.created_at) as at from core.guesses g
           join cu on cu.id = g.guesser_id
           join core.trees t on t.id = g.tree_id and t.owner_id = cu.referrer_id
          where g.deleted_at is null group by g.guesser_id),
       q as (
         select cu.referrer_id, least(tmin.at, gmin.at) as at
           from cu left join tmin on tmin.id = cu.id left join gmin on gmin.id = cu.id)
  select q.referrer_id, min(q.at), count(*)::int
    from q
    join core.users r on r.id = q.referrer_id and r.deleted_at is null and r.timezone = p_tz
   where q.at >= (p_day::timestamp at time zone p_tz) and q.at < ((p_day + 1)::timestamp at time zone p_tz)
   group by q.referrer_id;
$$;
