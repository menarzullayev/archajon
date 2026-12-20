-- 0065 seed: synthetic tree with every ornament colour, every tree_events kind and a stats row. Re-runnable.
-- Synthetic people only: Telegram ids >= 9 000 000 000 000 (no real account can be one of them).

insert into core.users(id, first_name)
select x, 'Seed ' || x from generate_series(9000300000001, 9000300000010) x
on conflict (id) do nothing;

insert into core.trees(id, owner_id, title, topic, level)
values ('b4000000-0000-4000-8000-000000000001', 9000300000001, 'B4 seed archa', 'friends', 'silver')
on conflict (id) do nothing;

-- eight guessers, one ornament each, one per palette colour (slots 0..7, branches 0..7)
insert into core.guesses(tree_id, guesser_id, display_name, score, answers)
select 'b4000000-0000-4000-8000-000000000001', x, 'Seed ' || x, 6, '[]'
from generate_series(9000300000002, 9000300000009) x
on conflict do nothing;

insert into core.tree_ornaments(tree_id, guess_id, slot, branch, color)
select 'b4000000-0000-4000-8000-000000000001', g.id, (g.guesser_id - 9000300000002)::smallint, (g.guesser_id - 9000300000002)::smallint,
       (array['#e53935','#d81b60','#8e24aa','#1e88e5','#00897b','#43a047','#fdd835','#ff7043'])[g.guesser_id - 9000300000002 + 1]
from core.guesses g
where g.tree_id = 'b4000000-0000-4000-8000-000000000001' and g.guesser_id between 9000300000002 and 9000300000009
on conflict do nothing;

insert into core.tree_stats(tree_id, views, shares, guesses_count)
values ('b4000000-0000-4000-8000-000000000001', 42, 3, 8)
on conflict (tree_id) do nothing;

-- every kind of the activity feed
insert into core.tree_events(tree_id, kind, actor_id, payload) values
  ('b4000000-0000-4000-8000-000000000001', 'guess',    9000300000002, '{"score": 6}'),
  ('b4000000-0000-4000-8000-000000000001', 'level_up', null,          '{"level": "silver"}'),
  ('b4000000-0000-4000-8000-000000000001', 'letter',   9000300000003, '{}'),
  ('b4000000-0000-4000-8000-000000000001', 'joined',   9000300000004, '{}'),
  ('b4000000-0000-4000-8000-000000000001', 'ornament', 9000300000005, '{"slot": 3, "branch": 3, "color": "#1e88e5"}');
