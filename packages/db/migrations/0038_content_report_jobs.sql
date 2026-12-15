-- 0038 ARCHA.50-W5: a person can report the result of their own AI job (poem, image, video, greeting) as a content error.
-- Same table, same queue and same admin view as the other content reports (0024); the target is the job id. No foreign key: jobs are erased on account deletion (0030) and a report must stay readable.
alter table core.content_reports drop constraint content_reports_target_kind_check;
alter table core.content_reports drop constraint content_reports_check;
alter table core.content_reports drop constraint content_reports_check1;
alter table core.content_reports add column job_id uuid;
alter table core.content_reports add constraint content_reports_target_kind_check check (target_kind in ('question', 'translation', 'bot_text', 'job'));
alter table core.content_reports add constraint content_reports_target_shape check (
  case target_kind
    when 'bot_text' then text_key is not null and question_id is null and job_id is null
    when 'job'      then job_id is not null and question_id is null and text_key is null
    else question_id is not null and text_key is null and job_id is null
  end);

drop index core.content_reports_one_open;
create unique index content_reports_one_open on core.content_reports(reporter_id, target_kind, (coalesce(question_id::text, text_key, job_id::text)), lang)
  where status in ('new', 'reviewed');

drop function core.file_content_report(bigint, text, integer, text, text, text, text);
create function core.file_content_report(p_reporter bigint, p_kind text, p_question integer, p_text_key text, p_lang text, p_reason text, p_comment text, p_job uuid default null)
returns table(id bigint, created boolean) language plpgsql as $$
declare rid bigint;
begin
  loop
    insert into core.content_reports(reporter_id, target_kind, question_id, text_key, job_id, lang, reason, comment)
    values (p_reporter, p_kind, p_question, p_text_key, p_job, p_lang, p_reason, p_comment)
    on conflict (reporter_id, target_kind, (coalesce(question_id::text, text_key, job_id::text)), lang) where status in ('new', 'reviewed') do nothing
    returning content_reports.id into rid;
    if rid is not null then return query select rid, true; return; end if;
    select r.id into rid from core.content_reports r
     where r.reporter_id = p_reporter and r.target_kind = p_kind and coalesce(r.question_id::text, r.text_key, r.job_id::text) = coalesce(p_question::text, p_text_key, p_job::text)
       and r.lang = p_lang and r.status in ('new', 'reviewed');
    if rid is not null then return query select rid, false; return; end if;
    -- the open report was closed between the two statements: try the insert again
  end loop;
end $$;
grant execute on function core.file_content_report(bigint, text, integer, text, text, text, text, uuid) to archajon_core;
