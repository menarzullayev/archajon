-- 0024 ARCHA.29: users report content errors (a wrong question, a bad translation, a wrong bot text). Data model only; the admin review flow comes later.
-- Separate from core.user_reports (0007), which is abuse moderation of people and their content: different reasons, different statuses, different reviewers.
create table core.content_reports (
  id           bigserial primary key,
  reporter_id  bigint not null references core.users(id),
  target_kind  text not null check (target_kind in ('question', 'translation', 'bot_text')),
  question_id  integer references core.questions(id),     -- the question (kind question) or the question whose translation is wrong (kind translation)
  text_key     text check (text_key ~ '^[a-z0-9_.]{1,100}$'), -- i18n key of a bot text (kind bot_text)
  lang         text not null references core.languages(code), -- the language the reporter saw
  reason       text not null check (reason in ('translation_error', 'wrong_meaning', 'offensive', 'typo', 'other')),
  comment      text check (char_length(comment) <= 500),
  status       text not null default 'new' check (status in ('new', 'reviewed', 'fixed', 'dismissed')),
  created_at   timestamptz not null default now(),
  check (target_kind = 'bot_text' or (question_id is not null and text_key is null)),
  check (target_kind <> 'bot_text' or (text_key is not null and question_id is null))
);
-- "open" = new or reviewed: one open report per reporter and target (and language)
create unique index content_reports_one_open on core.content_reports(reporter_id, target_kind, (coalesce(question_id::text, text_key)), lang)
  where status in ('new', 'reviewed');
create index content_reports_queue_idx on core.content_reports(status, created_at);
create index content_reports_question_idx on core.content_reports(question_id) where question_id is not null;

-- Idempotent filing: the same open report again returns the existing id and created = false (also under a race).
create function core.file_content_report(p_reporter bigint, p_kind text, p_question integer, p_text_key text, p_lang text, p_reason text, p_comment text)
returns table(id bigint, created boolean) language plpgsql as $$
declare rid bigint;
begin
  loop
    insert into core.content_reports(reporter_id, target_kind, question_id, text_key, lang, reason, comment)
    values (p_reporter, p_kind, p_question, p_text_key, p_lang, p_reason, p_comment)
    on conflict (reporter_id, target_kind, (coalesce(question_id::text, text_key)), lang) where status in ('new', 'reviewed') do nothing
    returning content_reports.id into rid;
    if rid is not null then return query select rid, true; return; end if;
    select r.id into rid from core.content_reports r
     where r.reporter_id = p_reporter and r.target_kind = p_kind and coalesce(r.question_id::text, r.text_key) = coalesce(p_question::text, p_text_key)
       and r.lang = p_lang and r.status in ('new', 'reviewed');
    if rid is not null then return query select rid, false; return; end if;
    -- the open report was closed between the two statements: try the insert again
  end loop;
end $$;

grant select, insert, update, delete on core.content_reports to archajon_core;
grant usage, select on sequence core.content_reports_id_seq to archajon_core;
grant execute on function core.file_content_report(bigint, text, integer, text, text, text, text) to archajon_core;
