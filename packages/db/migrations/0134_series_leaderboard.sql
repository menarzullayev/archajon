-- Idea 49 (leaderboard). A series is one row in the tree ranking: the row of its current round (its score and level). The
-- earlier rounds and an origin whose current round is another tree are left out. effective_tree maps a tree to the one row that stands for it.
-- Additive: one function.

create or replace function core.effective_tree(p_tree uuid) returns uuid language sql stable as $$
  select coalesce(
    (select ts.current_id from core.tree_series ts where ts.origin_id = coalesce(t.series_id, t.id)),
    t.id)
  from core.trees t where t.id = p_tree
$$;
