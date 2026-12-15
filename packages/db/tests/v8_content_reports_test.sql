-- ARCHA.29 tests (migration 0024): core.content_reports and core.file_content_report.
do $$
declare
  qid int; q2 int; r record; first_id bigint;
begin
  insert into core.users(id, first_name, language_code) values (9851, 'Rep1', 'ru'), (9852, 'Rep2', 'en');
  insert into core.questions(topic, lang, body, options) values ('friends', 'ru', 'Тестовый вопрос для отчёта?', '["a","b","c","d"]') returning id into qid;
  insert into core.questions(topic, lang, body, options) values ('friends', 'en', 'Test question for a report?', '["a","b","c","d"]') returning id into q2;

  -- filing: created once, repeat returns the same id with created = false
  select * into r from core.file_content_report(9851, 'question', qid, null, 'ru', 'typo', 'опечатка');
  assert r.created and r.id is not null, 'first report is created';
  first_id := r.id;
  select * into r from core.file_content_report(9851, 'question', qid, null, 'ru', 'wrong_meaning', 'other words');
  assert not r.created and r.id = first_id, 'the same open report is returned, not duplicated';
  assert (select count(*) from core.content_reports where reporter_id = 9851) = 1, 'one row';
  assert (select reason from core.content_reports where id = first_id) = 'typo', 'the first report is kept untouched';
  assert (select status from core.content_reports where id = first_id) = 'new', 'default status new';

  -- different target / language / kind / reporter are separate reports
  select * into r from core.file_content_report(9851, 'translation', qid, null, 'ru', 'translation_error', null);
  assert r.created, 'translation of the same question is another target';
  select * into r from core.file_content_report(9851, 'question', qid, null, 'en', 'typo', null);
  assert r.created, 'the same question in another language is another target';
  select * into r from core.file_content_report(9851, 'bot_text', null, 'welcome.title', 'ru', 'typo', null);
  assert r.created, 'a bot text key is a target';
  select * into r from core.file_content_report(9851, 'bot_text', null, 'welcome.title', 'ru', 'other', null);
  assert not r.created, 'bot text repeat is idempotent';
  select * into r from core.file_content_report(9852, 'question', qid, null, 'ru', 'typo', null);
  assert r.created, 'another reporter files their own report';

  -- closing a report frees the slot; a reviewed one still blocks
  update core.content_reports set status = 'reviewed' where id = first_id;
  select * into r from core.file_content_report(9851, 'question', qid, null, 'ru', 'typo', null);
  assert not r.created and r.id = first_id, 'reviewed is still open';
  update core.content_reports set status = 'fixed' where id = first_id;
  select * into r from core.file_content_report(9851, 'question', qid, null, 'ru', 'typo', null);
  assert r.created and r.id <> first_id, 'after fixed a new report can be filed';
  update core.content_reports set status = 'dismissed' where id = r.id;
  assert (select count(*) from core.content_reports where reporter_id = 9851 and target_kind = 'question' and lang = 'ru' and status in ('new','reviewed')) = 0, 'none open';

  -- constraints (negative cases)
  begin insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason) values (9851, 'poll', qid, 'ru', 'typo'); raise exception 'bad target_kind';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason) values (9851, 'question', qid, 'ru', 'spam'); raise exception 'bad reason';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason, status) values (9851, 'question', q2, 'en', 'typo', 'open'); raise exception 'bad status';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, lang, reason) values (9851, 'question', 'ru', 'typo'); raise exception 'question kind without question_id';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, question_id, text_key, lang, reason) values (9851, 'question', q2, 'a.b', 'en', 'typo'); raise exception 'question kind with text_key';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, lang, reason) values (9851, 'bot_text', 'ru', 'typo'); raise exception 'bot_text without text_key';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, question_id, text_key, lang, reason) values (9851, 'bot_text', q2, 'a.b', 'en', 'typo'); raise exception 'bot_text with question_id';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, text_key, lang, reason) values (9851, 'bot_text', 'Bad Key!', 'en', 'typo'); raise exception 'bad text_key';
  exception when check_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason, comment) values (9851, 'question', q2, 'en', 'typo', repeat('x', 501)); raise exception '501-char comment';
  exception when check_violation then null; end;
  insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason, comment) values (9852, 'question', q2, 'en', 'typo', repeat('x', 500));
  begin insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason) values (9851, 'question', q2, 'xx', 'typo'); raise exception 'unknown language';
  exception when foreign_key_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason) values (9851, 'question', 2147483000, 'en', 'typo'); raise exception 'unknown question';
  exception when foreign_key_violation then null; end;
  begin insert into core.content_reports(reporter_id, target_kind, question_id, lang, reason) values (9999111, 'question', q2, 'en', 'typo'); raise exception 'unknown reporter';
  exception when foreign_key_violation then null; end;
  begin perform core.file_content_report(9851, 'question', qid, null, 'ru', 'typo', repeat('x', 501)); raise exception 'function accepted a 501-char comment';
  exception when check_violation then null; end;

  -- 0038: the result of an AI job is a target (job kind): idempotent per reporter, another reporter or a closed report is separate
  declare j uuid := gen_random_uuid(); j2 uuid := gen_random_uuid(); r2 record;
  begin
    select * into r2 from core.file_content_report(9851, 'job', null, null, 'ru', 'offensive', 'bad poem', j);
    assert r2.created, 'job report is created';
    first_id := r2.id;
    select * into r2 from core.file_content_report(9851, 'job', null, null, 'ru', 'other', null, j);
    assert not r2.created and r2.id = first_id, 'the same open job report is returned';
    select * into r2 from core.file_content_report(9851, 'job', null, null, 'ru', 'other', null, j2);
    assert r2.created, 'another job is another target';
    select * into r2 from core.file_content_report(9852, 'job', null, null, 'ru', 'other', null, j);
    assert r2.created, 'another reporter files their own job report';
    update core.content_reports set status = 'dismissed' where id = first_id;
    select * into r2 from core.file_content_report(9851, 'job', null, null, 'ru', 'offensive', null, j);
    assert r2.created and r2.id <> first_id, 'after dismissal a new job report can be filed';
    begin insert into core.content_reports(reporter_id, target_kind, lang, reason) values (9851, 'job', 'ru', 'typo'); raise exception 'job without job_id';
    exception when check_violation then null; end;
    begin insert into core.content_reports(reporter_id, target_kind, question_id, job_id, lang, reason) values (9851, 'job', q2, gen_random_uuid(), 'en', 'typo'); raise exception 'job with question_id';
    exception when check_violation then null; end;
    begin insert into core.content_reports(reporter_id, target_kind, question_id, job_id, lang, reason) values (9851, 'question', q2, gen_random_uuid(), 'en', 'typo'); raise exception 'question with job_id';
    exception when check_violation then null; end;
    begin insert into core.content_reports(reporter_id, target_kind, text_key, job_id, lang, reason) values (9851, 'bot_text', 'a.b', gen_random_uuid(), 'en', 'typo'); raise exception 'bot_text with job_id';
    exception when check_violation then null; end;
  end;
end $$;
