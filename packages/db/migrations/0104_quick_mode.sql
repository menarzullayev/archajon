-- 0104: quick mode (idea 1, 2026-12-21). A quick tree has 8 "this or that" questions with two picture options each.
-- A guess stores one answer per question, so jsonb_array_length(answers) is the tree's question count (8 or 10) and no column is added.
-- The high-score line is 70 % of the questions, rounded up (7 of 10, 6 of 8), in one place: core.high_score_line here and
-- highScoreLine in packages/shared for the apps.

alter table core.questions drop constraint questions_options_check;
alter table core.questions add constraint questions_options_check
  check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = case when topic = 'quick' then 2 else 4 end);
alter table core.questions drop constraint questions_emojis_check;
alter table core.questions add constraint questions_emojis_check
  check (emojis is null or (jsonb_typeof(emojis) = 'array' and jsonb_array_length(emojis) = jsonb_array_length(options)));
alter table core.question_translations drop constraint question_translations_options_check;
alter table core.question_translations add constraint question_translations_options_check
  check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) in (2, 4));

alter table core.trees drop constraint trees_topic_check;
alter table core.trees add constraint trees_topic_check
  check (topic in ('friends','sweetheart','family','colleagues','classmates','sport','followers','students','neighbours','playful','quick','mixed','own','team'));

create function core.high_score_line(p_questions integer) returns integer language sql immutable as $$ select ceil(0.7 * p_questions)::int $$;
comment on function core.high_score_line(integer) is 'Idea 1: a guess is a high score from 70 % of the questions, rounded up (7 of 10, 6 of 8). Mirrors highScoreLine in packages/shared.';

-- daily tasks: as 0102, with the high-score line from the question count
create or replace function core.daily_task_progress(p_user bigint, p_code text, p_day date, p_tz text)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
AS $function$
declare a timestamptz := p_day::timestamp at time zone p_tz; b timestamptz := (p_day + 1)::timestamp at time zone p_tz; n integer;
begin
  if p_code in ('guess_1', 'guess_3') then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id
     where g.guesser_id = p_user and g.deleted_at is null and t.deleted_at is null and t.owner_id <> p_user and g.created_at >= a and g.created_at < b
       and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at);
  elsif p_code in ('friend_guessed', 'friends_guessed_3') then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id join core.users u on u.id = g.guesser_id
     where t.owner_id = p_user and t.deleted_at is null and g.guesser_id <> p_user and g.deleted_at is null
       and u.deleted_at is null and u.banned_at is null and g.created_at >= a and g.created_at < b
       and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at);
  elsif p_code = 'wish_1' then
    select count(distinct t.owner_id) into n from core.letters l join core.trees t on t.id = l.tree_id
     where l.author_id = p_user and l.deleted_at is null and not l.removed_by_moderation and t.deleted_at is null and t.owner_id <> p_user and l.created_at >= a and l.created_at < b;
  elsif p_code = 'high_score' then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id
     where g.guesser_id = p_user and g.deleted_at is null and t.deleted_at is null and t.owner_id <> p_user and g.score >= core.high_score_line(jsonb_array_length(g.answers)) and g.created_at >= a and g.created_at < b
       and core.first_answer(t.owner_id, t.id, g.guesser_id, g.created_at);
  else
    raise exception 'AJ_TASK_NOT_TODAY' using errcode = 'AJ011';
  end if;
  return n;
end $function$;
