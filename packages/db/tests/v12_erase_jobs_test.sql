-- 0030 tests (FLOWS-3): jobs.erase_user_jobs, the claim filter, erase_user_files and declare_age(under13) stopping the child's jobs in the same transaction.
do $$
declare r record; j1 uuid; j2 uuid; j3 uuid; j4 uuid; k1 uuid; n integer; failed boolean;
begin
  insert into core.users(id, first_name) values (9301, 'Kid'), (9302, 'Adult'), (9303, 'Leaver');
  insert into jobs.jobs(user_id, kind, params, idempotency_key, state, result, finished_at) values (9301, 'poem', '{"prompt":"kid-secret"}', 'job:9301:a', 'done', '{"text":"generated from kid-secret"}', now()) returning id into j1;
  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9301, 'poem', '{"prompt":"kid-secret-2"}', 'job:9301:b') returning id into j2;
  insert into jobs.jobs(user_id, kind, params, idempotency_key, state, locked_by, locked_at) values (9301, 'ai_image', '{"prompt":"kid-secret-3"}', 'job:9301:c', 'running', 'w1', now()) returning id into j3;
  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9302, 'poem', '{"prompt":"adult"}', 'job:9302:a') returning id into j4;

  -- erase_user_jobs(…, false): the ordinary-deletion form
  assert jobs.erase_user_jobs(9303, false) = 0, '0030: a user with no jobs erases nothing';
  assert not exists (select 1 from jobs.erased_users where user_id = 9303), '0030: a non-permanent erase writes no marker';

  -- the real thing: a child declares under13, the same transaction stops everything
  perform core.declare_age(9301, 'under13');
  assert (select count(*) from jobs.jobs where user_id = 9301 and state = 'failed' and error = 'erased') = 2, '0030: the queued and the running job are stopped';
  assert (select state from jobs.jobs where id = j1) = 'done', '0030: a finished job stays finished';
  assert not exists (select 1 from jobs.jobs where user_id = 9301 and (params::text like '%kid-secret%' or coalesce(result::text, '') like '%kid-secret%')), '0030: no prompt and no generated text is left';
  assert (select count(*) from jobs.jobs where user_id = 9301 and params = '{}'::jsonb and result is null) = 3, '0030: params and result are emptied on every job of the child';
  assert exists (select 1 from jobs.erased_users where user_id = 9301), '0030: the child is marked permanently erased';
  assert (select locked_by from jobs.jobs where id = j3) is null, '0030: the running job loses its lock';
  assert not exists (select 1 from jobs.outbox where topic = 'job.finished.v1' and payload->>'userId' = '9301'), '0030: no finished event (nothing is refunded or announced) for a stopped job';
  -- the other user's job is untouched
  assert (select state from jobs.jobs where id = j4) = 'queued' and (select params from jobs.jobs where id = j4)->>'prompt' = 'adult', '0030: another user is not touched';

  -- the worker never claims a job of an erased user, even one that appears after the erasure
  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9301, 'poem', '{"prompt":"late"}', 'job:9301:late') returning id into k1;
  select count(*) into n from jobs.claim('w2', 10);
  assert n = 1 and (select state from jobs.jobs where id = j4) = 'running', '0030: only the adult''s job is claimed';
  assert (select state from jobs.jobs where id = k1) = 'queued', '0030: the late job of the erased user stays unclaimed';
  -- an expired lock of an erased user's running job is not re-claimed either
  update jobs.jobs set state = 'running', locked_by = 'dead', locked_at = now() - interval '1 day' where id = k1;
  select count(*) into n from jobs.claim('w3', 10);
  assert n = 0, '0030: an expired lock of an erased user is not re-claimed';

  -- the outbox step of any deletion: erase_user_files also stops and empties jobs, without the permanent marker
  insert into jobs.jobs(user_id, kind, params, idempotency_key, result, state, finished_at) values (9303, 'poem', '{"prompt":"leaver"}', 'job:9303:a', '{"text":"leaver text"}', 'done', now());
  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9303, 'poem', '{"prompt":"leaver2"}', 'job:9303:b');
  perform jobs.erase_user_files(9303);
  assert not exists (select 1 from jobs.jobs where user_id = 9303 and (state in ('queued','running') or result is not null or params <> '{}'::jsonb)), '0030: erase_user_files stops queued jobs and empties params and result';
  assert not exists (select 1 from jobs.erased_users where user_id = 9303), '0030: an ordinary deletion is not permanent: the same id may come back';
  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9303, 'poem', '{"prompt":"again"}', 'job:9303:again') returning id into k1;
  select count(*) into n from jobs.claim('w4', 10);
  assert n = 1 and (select state from jobs.jobs where id = k1) = 'running', '0030: after an ordinary deletion the person''s new job runs';

  -- idempotent
  assert jobs.erase_user_jobs(9301, true) = 1 and jobs.erase_user_jobs(9301, true) = 0, '0030: erasing again stops the late job once and is then harmless';

  -- roles: the API role cannot call it, the worker role can
  set local role archajon_core;
  begin perform jobs.erase_user_jobs(9302, true); failed := false; exception when insufficient_privilege then failed := true; end;
  assert failed, '0030: the API role cannot call erase_user_jobs';
  begin perform count(*) from jobs.erased_users; failed := false; exception when insufficient_privilege then failed := true; end;
  assert failed, '0030: the API role cannot read the erased list';
  reset role;
  set local role archajon_jobs;
  assert (select count(*) from jobs.erased_users) = 1, '0030: the worker role can read the erased list';
  reset role;
end $$;
