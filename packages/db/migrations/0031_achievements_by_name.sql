-- 0031 FLOWS-1 (owner option A): achievements are granted by their NAME, once per user, by the worker when it handles the outbox events
-- tree.created.v1 / guess.submitted.v1. Points are NOT written here (D8: the ledger is the only writer): ledger.pay_rewards pays
-- core.pending_rewards, key 'ach:<user>:<code>'. streak_7 and midnight_open have no definition and are never granted.
--   first_tree    the owner created a tree
--   first_guess   the user made a guess on someone's tree
--   five_friends  5 DISTINCT people have guessed the user's tree (own trees, guesses not deleted)
--   silver_tree   the user's tree reached level silver (3 guessers, LEVEL_THRESHOLDS)   gold_tree  level gold (10 guessers)
-- Lifetime total of points: first_tree 1 + first_guess 0 + five_friends 2 + silver_tree 1 + gold_tree 3 = 7. A friend's guess adds none of its own.

create function core.grant_achievement(p_user bigint, p_code text) returns boolean language plpgsql as $$
declare n integer;
begin
  if p_code not in ('first_tree','first_guess','five_friends','silver_tree','gold_tree') then
    raise exception 'AJ_BAD_KIND' using errcode = 'AJ011';          -- streak_7 and midnight_open stay ungranted
  end if;
  insert into core.user_achievements(user_id, code)
    select u.id, p_code from core.users u where u.id = p_user and u.deleted_at is null
    on conflict (user_id, code) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- the worker's one call per event; returns the codes granted by THIS call (a repeated event grants nothing)
create function core.grant_achievements(p_topic text, p_owner bigint, p_tree uuid, p_guesser bigint default null) returns text[]
language plpgsql as $$
declare got text[] := '{}'; lvl text; friends integer;
begin
  if p_topic = 'tree.created.v1' then
    if core.grant_achievement(p_owner, 'first_tree') then got := array_append(got, 'first_tree'); end if;
  elsif p_topic = 'guess.submitted.v1' then
    -- nested ifs on purpose: SQL does not promise to stop at the first false operand of AND, and grant_achievement writes
    if p_guesser is not null then
      if core.grant_achievement(p_guesser, 'first_guess') then got := array_append(got, 'first_guess'); end if;
    end if;
    select count(distinct g.guesser_id)::int into friends
      from core.guesses g join core.trees t on t.id = g.tree_id
     where t.owner_id = p_owner and t.deleted_at is null and g.deleted_at is null;
    if friends >= 5 then
      if core.grant_achievement(p_owner, 'five_friends') then got := array_append(got, 'five_friends'); end if;
    end if;
    select level into lvl from core.trees where id = p_tree and owner_id = p_owner and deleted_at is null;
    if lvl in ('silver','gold','diamond') then
      if core.grant_achievement(p_owner, 'silver_tree') then got := array_append(got, 'silver_tree'); end if;
    end if;
    if lvl in ('gold','diamond') then
      if core.grant_achievement(p_owner, 'gold_tree') then got := array_append(got, 'gold_tree'); end if;
    end if;
  else
    raise exception 'AJ_BAD_KIND' using errcode = 'AJ011';
  end if;
  return got;
end $$;
