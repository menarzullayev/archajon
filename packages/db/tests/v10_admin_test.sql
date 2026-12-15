-- ARCHA.30 tests (migration 0026): finance role, two-step confirmations, view log, broadcasts, read-only windows onto jobs/analytics.
do $$
declare t uuid; r record; n bigint; failed boolean; a integer;
begin
  insert into core.users(id, first_name, language_code) values (9801, 'Adm1', 'uz'), (9802, 'Adm2', 'ru'), (9803, 'Plain', 'uz'), (9804, 'Banned', 'uz'), (9805, 'Quiet', 'uz'), (9806, 'Gone', 'uz');

  -- the finance role exists, an unknown one does not
  insert into core.admin_users(user_id, role) values (9801, 'finance'), (9802, 'owner');
  failed := false;
  begin insert into core.admin_users(user_id, role) values (9803, 'superuser'); exception when check_violation then failed := true; end;
  assert failed, 'ARCHA.30: only owner, moderator, support, viewer and finance are roles';

  -- confirmations: one atomic decision
  insert into core.admin_pending(actor_id, action, params, reason) values (9802, 'finance.points_adjust', '{"userId":1,"amount":5}', 'because of a test') returning token into t;
  assert (select expires_at - created_at from core.admin_pending where token = t) = interval '5 minutes', 'ARCHA.30: five minutes';
  assert (select count(*) from core.admin_consume_pending(t, 9801)) = 0, 'ARCHA.30: another person cannot release the token';
  select * into r from core.admin_consume_pending(t, 9802);
  assert r.action = 'finance.points_adjust' and r.params = '{"userId":1,"amount":5}'::jsonb and r.reason = 'because of a test', 'the owner releases it with exactly what was prepared';
  assert (select count(*) from core.admin_consume_pending(t, 9802)) = 0, 'ARCHA.30: a token is single use';
  insert into core.admin_pending(actor_id, action, params, reason) values (9802, 'x.y.z', '{}', null) returning token into t;
  update core.admin_pending set created_at = now() - interval '10 minutes', expires_at = now() - interval '1 second' where token = t;
  assert (select count(*) from core.admin_consume_pending(t, 9802)) = 0, 'ARCHA.30: an expired token is refused';
  insert into core.admin_pending(actor_id, action, params, reason) values (9802, 'x.y.z', '{}', null) returning token into t;
  update core.admin_pending set cancelled_at = now() where token = t;
  assert (select count(*) from core.admin_consume_pending(t, 9802)) = 0, 'ARCHA.30: a cancelled token is refused';

  -- the view log: reason is mandatory, kinds are fixed, and the retention cannot be shortened
  failed := false;
  begin insert into core.admin_view_log(actor_id, role, kind, target_kind, target_id, reason) values (9801, 'finance', 'user_card', 'user', '1', 'x'); exception when check_violation then failed := true; end;
  assert failed, 'ARCHA.30: a view-log row without a real reason is refused';
  failed := false;
  begin insert into core.admin_view_log(actor_id, role, kind, target_kind, target_id, reason) values (9801, 'finance', 'everything', 'user', '1', 'a good reason'); exception when check_violation then failed := true; end;
  assert failed, 'ARCHA.30: only the four kinds of private data are logged';
  insert into core.admin_view_log(at, actor_id, role, kind, target_kind, target_id, reason) values (now() - interval '800 days', 9801, 'finance', 'user_card', 'user', '1', 'old enough to go'), (now() - interval '100 days', 9801, 'finance', 'user_card', 'user', '2', 'young enough to stay');
  failed := false;
  begin perform core.purge_admin_view_log(729); exception when others then failed := true; end;
  assert failed, 'ARCHA.30: the 2-year retention cannot be shortened';
  assert core.purge_admin_view_log(730) = 1, 'only the row older than two years goes';
  assert (select count(*) from core.admin_view_log where reason = 'young enough to stay') = 1, 'the young row stays';
  assert not has_table_privilege('archajon_core', 'core.admin_view_log', 'update') and not has_table_privilege('archajon_core', 'core.admin_view_log', 'delete'), 'ARCHA.30: the view log is append-only for the service role';
  assert has_table_privilege('archajon_core', 'core.admin_view_log', 'insert') and has_table_privilege('archajon_core', 'core.admin_view_log', 'select'), 'the service role can still write and read it';
  assert not has_table_privilege('archajon_core', 'core.audit_log', 'update'), 'the audit log stays append-only';

  -- broadcasts reach only people who may be written to
  update core.users set banned_at = now() where id = 9804;
  update core.users set deleted_at = now() where id = 9806;
  insert into core.user_settings(user_id, notify_all) values (9805, false);
  insert into core.admin_broadcasts(created_by, text) values (9802, 'hello everybody') returning id into n;
  a := core.admin_run_broadcast(n);
  assert exists (select 1 from core.notifications where user_id = 9801 and kind = 'broadcast' and payload ->> 'text' = 'hello everybody' and payload ->> 'lang' = 'uz'), 'the text and the person''s language are in the notification';
  assert exists (select 1 from core.notifications where user_id = 9802 and kind = 'broadcast' and payload ->> 'lang' = 'ru'), 'each person gets it in their own language';
  assert not exists (select 1 from core.notifications where kind = 'broadcast' and user_id in (9804, 9805, 9806)), 'ARCHA.30: banned, /stop and deleted people get no broadcast';
  assert (select audience from core.admin_broadcasts where id = n) = a and a = (select count(*) from core.notifications where kind = 'broadcast'), 'the audience is counted';
  assert core.admin_run_broadcast(n) = 0, 'running the same broadcast twice queues nothing new (dedupe per person)';
  insert into core.admin_broadcasts(created_by, text, lang) values (9802, 'faqat ruscha', 'ru') returning id into n;
  assert core.admin_run_broadcast(n) = 1, 'a broadcast with a language reaches only that language';
  failed := false;
  begin perform core.admin_run_broadcast(999999999); exception when others then failed := true; end;
  assert failed, 'an unknown broadcast is refused';
  assert not has_table_privilege('archajon_core', 'core.admin_broadcasts', 'delete'), 'broadcast history cannot be deleted by the service';

  -- read-only windows onto the other schemas
  insert into jobs.schedules(name, cron, next_run_at, last_run_at, last_status, last_error) values ('test.admin.win', '* * * * *', now(), now(), 'failed', 'boom');
  assert exists (select 1 from core.admin_schedules() where name = 'test.admin.win' and last_status = 'failed' and last_error = 'boom'), 'schedules are visible through the window';
  insert into jobs.backup_runs(kind, ok) values ('dump', true), ('dump', false);
  assert (select failures_7d from core.admin_backup_status() where kind = 'dump') >= 1, 'backup status is visible through the window';
  insert into analytics.daily_aggregates(day, metric, dim, value) values (current_date, 'test_metric', '', 42) on conflict do nothing;
  assert (select value from core.admin_stats(current_date, current_date) where metric = 'test_metric') = 42, 'rollups are visible through the window';
  perform core.track_event(repeat('b', 64), 'start_pressed.v1', '{"source":"plain"}');
  perform core.track_event(repeat('c', 64), 'start_pressed.v1', '{"source":"plain"}');
  perform core.track_event(repeat('c', 64), 'start_pressed.v1', '{"source":"plain"}');
  assert (select events from core.admin_funnel(now() - interval '1 hour', now() + interval '1 hour') where name = 'start_pressed.v1') >= 3 and (select people from core.admin_funnel(now() - interval '1 hour', now() + interval '1 hour') where name = 'start_pressed.v1') >= 2, 'the funnel counts events and distinct people';
  assert not exists (select 1 from core.admin_funnel(now() - interval '1 hour', now() + interval '1 hour') where name !~ '\.v[0-9]+$'), 'only versioned funnel events are reported';
  assert has_function_privilege('archajon_core', 'core.admin_schedules()', 'execute') and not has_function_privilege('archajon_bot', 'core.admin_schedules()', 'execute') and not has_function_privilege('archajon_ledger', 'core.admin_funnel(timestamptz,timestamptz)', 'execute'), 'ARCHA.30: only the core service role reads through the windows';
  assert not has_function_privilege('archajon_bot', 'core.purge_admin_view_log(integer)', 'execute'), 'the bot cannot touch the view log';

  -- revoking sessions is a column the API reads
  update core.users set sessions_revoked_at = now() where id = 9803;
  assert (select sessions_revoked_at is not null from core.users where id = 9803), 'sessions_revoked_at exists';
  -- leave nothing behind for the analytics and jobs tests that run after this file
  delete from analytics.events where user_hash in (repeat('b', 64), repeat('c', 64));
  delete from analytics.daily_aggregates where metric = 'test_metric';
  delete from jobs.schedules where name = 'test.admin.win';
  delete from jobs.backup_runs where kind = 'dump' and detail is null and at > now() - interval '1 hour';
  raise notice 'ARCHA.30 admin: PASS';
end $$;
