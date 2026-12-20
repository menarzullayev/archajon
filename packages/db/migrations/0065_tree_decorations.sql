-- 0065 tree decorations and stats: friends hang one ornament on a tree they answered; the tree keeps counters and an activity feed.
-- Tables: core.tree_ornaments, core.tree_stats, core.tree_events already exist (0007/0016); this migration adds the functions that keep them right.

-- the palette is also enforced here (the API takes the same eight colours from packages/shared ORNAMENT_COLORS)
alter table core.tree_ornaments add constraint tree_ornaments_palette_ck check (color in ('#e53935','#d81b60','#8e24aa','#1e88e5','#00897b','#43a047','#fdd835','#ff7043'));

-- one placement per answer (the guesser's own, not deleted); returns ok | NOT_GUESSED | NO_TREE | ALREADY_PLACED | SLOT_TAKEN
create function core.place_ornament(p_tree uuid, p_user bigint, p_slot integer, p_branch integer, p_color text) returns text
language plpgsql as $$
declare v_guess bigint; v_id bigint;
begin
  if not exists (select 1 from core.trees where id = p_tree and deleted_at is null) then return 'NO_TREE'; end if;
  select id into v_guess from core.guesses where tree_id = p_tree and guesser_id = p_user and deleted_at is null;
  if v_guess is null then return 'NOT_GUESSED'; end if;
  -- one ON CONFLICT covers both unique keys (guess, and slot on this tree); the second lookup says which one clashed
  insert into core.tree_ornaments(tree_id, guess_id, slot, branch, color) values (p_tree, v_guess, p_slot, p_branch, p_color)
    on conflict do nothing returning id into v_id;
  if v_id is null then
    if exists (select 1 from core.tree_ornaments where guess_id = v_guess) then return 'ALREADY_PLACED'; end if;
    return 'SLOT_TAKEN';
  end if;
  insert into core.tree_events(tree_id, kind, actor_id, payload)
    values (p_tree, 'ornament', p_user, jsonb_build_object('slot', p_slot, 'branch', p_branch, 'color', p_color));
  return 'ok';
end $$;

-- the person takes their own ornament down (their answer stays); returns whether one was removed
create function core.remove_ornament(p_tree uuid, p_user bigint) returns boolean
language plpgsql as $$
declare n integer;
begin
  delete from core.tree_ornaments o using core.guesses g
   where o.guess_id = g.id and g.tree_id = p_tree and g.guesser_id = p_user and g.deleted_at is null;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- one view of a tree by someone other than its owner (the caller decides who counts)
create function core.tree_record_view(p_tree uuid) returns void language sql as $$
  insert into core.tree_stats(tree_id, views) values (p_tree, 1)
  on conflict (tree_id) do update set views = core.tree_stats.views + 1, updated_at = now();
$$;

-- called in the answer transaction after the guess row exists: the 'guess' event, 'level_up' when the level moved, and the counter
create function core.tree_record_guess(p_tree uuid, p_actor bigint, p_score integer, p_level_before text, p_level_after text, p_count integer) returns void
language plpgsql as $$
begin
  insert into core.tree_events(tree_id, kind, actor_id, payload) values (p_tree, 'guess', p_actor, jsonb_build_object('score', p_score));
  if p_level_after is distinct from p_level_before then
    insert into core.tree_events(tree_id, kind, actor_id, payload) values (p_tree, 'level_up', null, jsonb_build_object('level', p_level_after));
  end if;
  insert into core.tree_stats(tree_id, guesses_count) values (p_tree, p_count)
  on conflict (tree_id) do update set guesses_count = excluded.guesses_count, updated_at = now();
end $$;
