-- 0078 (ARCHA.64 request, 2026-12-21): content restrictions can be lifted without deleting the row, and per-question answer stats.

-- a restriction is active until it is lifted (lifted_at set); rows are never deleted
alter table core.content_restrictions add column lifted_at timestamptz;
create or replace function core.is_restricted(p_kind text, p_id text, p_country text) returns boolean language sql stable as $$
  select exists (select 1 from core.content_restrictions c
                 where c.target_kind = p_kind and c.target_id = p_id and c.country_code = p_country and c.lifted_at is null);
$$;

-- one answered tree: every position counts as shown; a correct answer counts as correct (skipped stays 0: the guess has no skip)
create function core.question_stats_record(p_tree uuid, p_answers integer[]) returns void
language sql as $$
  insert into core.question_stats(question_id, shown, correct, skipped)
  select tq.question_id, 1, (a.ans = tq.correct_option)::int, 0
  from unnest(p_answers) with ordinality as a(ans, pos)
  join core.tree_questions tq on tq.tree_id = p_tree and tq.position = a.pos
  on conflict (question_id) do update set shown = core.question_stats.shown + 1, correct = core.question_stats.correct + excluded.correct;
$$;
