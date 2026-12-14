-- ARCHA.21 tests (migration 0016): notification queue and triggers, deletion sweeper, retention parameters, partitions, gifts, rates.
do $$
declare
  n int; r record; nid bigint; aid bigint; apid bigint; ord uuid; t uuid := '00000000-0000-0000-0000-0000000096a1';
begin
  insert into core.users(id, first_name, language_code) values (9601,'Owner','ru'),(9602,'Sender','uz'),(9603,'Mod','en'),(9604,'Quiet','uz');
  insert into core.admin_users(user_id, role) values (9603, 'moderator');
  insert into core.user_settings(user_id, language, notify_guess) values (9601, 'ru', true), (9604, 'uz', false);
  insert into core.trees(id, owner_id, title, topic) values (t, 9601, 'T', 'friends');

  -- ===== notifications from database events =====
  aid := core.record_moderation(9603, 'warn', 'user', '9602', 'first warning for spam');
  select * into r from core.notifications where user_id = 9602 and kind = 'moderation_action';
  assert r.id is not null and r.transactional and r.payload @> '{"kind":"warn","appealable":true,"lang":"uz"}', 'a moderation decision reaches its subject, appealable, in their language';
  assert (select count(*) from core.notifications where kind = 'moderation_action' and user_id = 9602) = 1, 'exactly one notification per decision';
  perform core.record_moderation(9603, 'unban', 'user', '9602', 'clean slate after review');
  assert (select (payload->>'appealable')::boolean from core.notifications where kind = 'moderation_action' and user_id = 9602 and payload->>'kind' = 'unban') = false, 'relief decisions are not appealable';
  apid := core.file_appeal(aid, 9602, 'I did not do this, please check');
  perform core.decide_appeal(apid, 9603, true, 'ok');
  assert (select payload @> '{"accepted":true}' from core.notifications where kind = 'moderation_appeal' and user_id = 9602), 'appeal result reaches the user';
  insert into core.data_exports(user_id) values (9601) returning id into ord;
  update core.data_exports set status = 'building', claimed_at = now() where id = ord;
  assert not exists (select 1 from core.notifications where kind = 'export_ready' and user_id = 9601), 'building is silent';
  perform core.finish_export(ord, 'exports/' || ord || '.json', 10);
  assert (select payload->>'lang' from core.notifications where kind = 'export_ready' and user_id = 9601) = 'ru', 'export ready, in the user''s language';
  insert into core.data_exports(user_id, status) values (9601, 'requested') returning id into ord;
  update core.data_exports set status = 'building' where id = ord; perform core.fail_export(ord, 'boom');
  assert exists (select 1 from core.notifications where kind = 'export_failed' and user_id = 9601), 'a failed export is reported too';

  -- settings: guess/gift notifications respect notify_guess, transactional ones never do; unknown and deleted users get nothing
  assert core.enqueue_notification(9604, 'guess_received', '{}', 'dg-1') is null, 'notify_guess=false is respected';
  assert core.enqueue_notification(9604, 'export_ready', '{}', 'dg-2', true) is not null, 'transactional ignores the preference';
  assert core.enqueue_notification(9999999, 'guess_received', '{}', 'dg-3') is null, 'unknown user';
  nid := core.enqueue_notification(9601, 'guess_received', '{"x":1}', 'dg-4');
  assert nid is not null and core.enqueue_notification(9601, 'guess_received', '{"x":1}', 'dg-4') is null, 'dedupe key makes it idempotent';
  update core.users set deleted_at = now() where id = 9604;
  assert core.enqueue_notification(9604, 'export_ready', '{}', 'dg-5', true) is null, 'deleted user';

  -- ===== claim / finish lifecycle =====
  update core.notifications set send_after = now() - interval '1 minute' where id = nid;
  assert (select count(*) from core.notification_claim(1000) where id = nid) = 1, 'a due notification is claimed';
  assert (select status || attempts from core.notifications where id = nid) = 'sending1', 'claimed = sending, attempt 1';
  assert (select count(*) from core.notification_claim(1000) where id = nid) = 0, 'a claimed notification is not handed out twice';
  perform core.notification_finish(nid, 'failed', 'telegram 502');
  assert (select status from core.notifications where id = nid) = 'pending' and (select send_after > now() from core.notifications where id = nid), 'a failure is retried later';
  update core.notifications set send_after = now() - interval '1 minute' where id = nid;
  perform core.notification_claim(1000);
  perform core.notification_finish(nid, 'sent');
  assert (select status from core.notifications where id = nid) = 'sent' and (select sent_at is not null from core.notifications where id = nid), 'sent';
  nid := core.enqueue_notification(9601, 'guess_received', '{}', 'dg-6');
  update core.notifications set send_after = now() - interval '1 minute' where id = nid;
  for n in 1..5 loop
    perform core.notification_claim(1000);
    perform core.notification_finish(nid, 'failed', 'again');
    update core.notifications set send_after = now() - interval '1 minute' where id = nid and status = 'pending';
  end loop;
  assert (select status from core.notifications where id = nid) = 'failed', 'five failed attempts give up';
  nid := core.enqueue_notification(9601, 'guess_received', '{}', 'dg-7');
  update core.notifications set send_after = now() - interval '1 minute' where id = nid;
  perform core.notification_claim(1000);
  perform core.notification_finish(nid, 'blocked', 'bot was blocked by the user');
  assert (select status from core.notifications where id = nid) = 'blocked', 'a blocked bot is final';
  nid := core.enqueue_notification(9601, 'guess_received', '{}', 'dg-8');
  update core.notifications set status = 'sending', send_after = now() - interval '11 minutes' where id = nid;
  assert (select count(*) from core.notification_claim(1000) where id = nid) = 1, 'a sender that died mid-way is replaced after 10 minutes';
  begin perform core.notification_finish(nid, 'maybe'); raise exception 'bad status'; exception when sqlstate 'AJ019' then null; end;
  perform core.notification_finish(nid, 'sent');
  assert (select count(*) from core.notification_claim(1000) where id in (select id from core.notifications where status = 'sent')) = 0, 'sent rows are never claimed';

  -- ===== deletion sweeper =====
  insert into core.users(id, first_name) values (9611,'Due'),(9612,'NotDue');
  perform core.request_deletion(9611); perform core.request_deletion(9612);
  update core.deletion_requests set requested_at = now() - interval '15 days', grace_until = now() - interval '1 day' where user_id = 9611;
  assert core.process_due_deletions() = 1, 'only the request whose 14 days are over is processed';
  assert (select status from core.deletion_requests where user_id = 9611) = 'done' and (select status from core.deletion_requests where user_id = 9612) = 'grace', 'states';
  assert core.process_due_deletions() = 0, 'nothing is processed twice';
  assert (select count(*) from core.outbox where topic = 'user.deleted.v1' and payload->>'userId' = '9611') = 1, 'one deleted event';

  -- ===== gifts =====
  assert (select count(*) from ledger.gift_catalog where active and id in ('candy','bell','star','snowman','golden_ball','big_box')) = 6, 'six virtual gifts';
  ord := gen_random_uuid();
  assert core.record_gift(ord, t, 9602, 'star', 50) = true, 'gift shown';
  assert core.record_gift(ord, t, 9602, 'star', 50) = false, 'replay is a no-op';
  assert (select count(*) from core.notifications where kind = 'gift_received' and user_id = 9601) = 1, 'the owner is told once';
  assert (select count(*) from core.tree_events where tree_id = t and kind = 'ornament') = 1, 'tree event recorded';
  begin perform core.record_gift(gen_random_uuid(), t, 9601, 'star', 50); raise exception 'gift to self'; exception when sqlstate 'AJ019' then null; end;
  assert core.record_gift(gen_random_uuid(), '00000000-0000-0000-0000-0000000099ff', 9602, 'star', 50) = false, 'unknown tree';
  assert core.remove_gift(ord) and not core.remove_gift(ord), 'removal is idempotent';
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('gift-ch-1', 9602, 'p', 50, 'item'), ('gift-ch-2', 9602, 'p', 49, 'item');
  ord := ledger.record_gift_order(t, 9602, 9601, 'star', 'gift-ch-1');
  assert ord is not null and ledger.record_gift_order(t, 9602, 9601, 'star', 'gift-ch-1') = ord, 'order recorded once per charge';
  assert (select count(*) from ledger.outbox where topic = 'gift.paid.v1' and payload->>'orderId' = ord::text) = 1, 'one paid event';
  begin perform ledger.record_gift_order(t, 9602, 9601, 'star', 'gift-ch-2'); raise exception 'wrong amount'; exception when sqlstate 'AJ019' then null; end;
  begin perform ledger.record_gift_order(t, 9602, 9601, 'star', 'no-such-charge'); raise exception 'no payment'; exception when sqlstate 'AJ019' then null; end;
  begin perform ledger.record_gift_order(t, 9603, 9601, 'star', 'gift-ch-1'); raise exception 'someone else''s payment'; exception when sqlstate 'AJ019' then null; end;

  -- ===== AI video price and spending =====
  assert (select points from ledger.price_catalog where item_id = 'ai_video' and valid_to is null) = 35, 'AI video costs 35 points';
  perform * from ledger.apply_entry(9602, 40, 'signup_bonus', null, 'v6-seed');
  assert (select balance from ledger.apply_entry(9602, -35, 'spend_ai_video', 'job:x', 'v6-spend')) = 5, 'AI video spend';

  -- ===== rates =====
  assert ledger.set_rates('{"eur": 0.011, "UZS": 165.5}', 'ecb') = 2 and ledger.set_rates('{"EUR": 0.012}', 'ecb') = 1, 'rates upserted';
  assert (select per_star from ledger.currency_rates where currency = 'EUR') = 0.012 and (select approximate from ledger.currency_rates where currency = 'UZS'), 'latest rate wins, marked approximate';
  begin perform ledger.set_rates('[1]', 'x'); raise exception 'not an object'; exception when sqlstate 'AJ019' then null; end;
  begin perform ledger.set_rates('{"EUR": -1}', 'x'); raise exception 'negative rate'; exception when check_violation then null; end;

  -- ===== retention parameters and partitions =====
  begin perform * from jobs.purge_expired(0, 10); raise exception 'zero days'; exception when sqlstate 'AJ016' then null; end;
  begin perform * from jobs.purge_expired(10, 0); raise exception 'zero days for jobs'; exception when sqlstate 'AJ016' then null; end;
  begin perform * from bot.purge_expired(1, 0); raise exception 'zero days'; exception when sqlstate 'AJ016' then null; end;
  begin perform * from ledger.purge_expired(0); raise exception 'zero days'; exception when sqlstate 'AJ016' then null; end;
  begin perform * from analytics.purge_expired(0); raise exception 'zero days'; exception when sqlstate 'AJ016' then null; end;
  insert into bot.processed_updates(update_id, received_at) values (96001, now() - interval '3 days'), (96002, now());
  assert (select deleted from bot.purge_expired(2, 1) where item = 'processed_updates') = 1, 'the window is a parameter';
  insert into core.tree_events(tree_id, kind, created_at) values (t, 'guess', now()), (t, 'guess', now() - interval '400 days');
  assert (select tableoid::regclass::text from core.tree_events where created_at > now() - interval '1 hour' limit 1) = 'core.tree_events_' || to_char(now() at time zone 'UTC', 'YYYY_MM'), 'tree event lands in its month';
  assert (select deleted from core.purge_expired() where item = 'tree_events') >= 1, 'old tree events go (default partition rows or whole months)';
  assert not exists (select 1 from core.tree_events where created_at < now() - interval '181 days'), 'nothing older than the window is left';
  assert exists (select 1 from core.tree_events where created_at > now() - interval '1 hour'), 'recent events survive the purge';
  insert into core.trees(id, owner_id, title, topic) values ('00000000-0000-0000-0000-0000000096a2', 9602, 'J', 'friends');
  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9602, 'poem', '{}', 'v6-job');
  insert into jobs.job_events(job_id, kind, at) select id, 'queued', now() - interval '200 days' from jobs.jobs where idempotency_key = 'v6-job';
  insert into jobs.job_events(job_id, kind) select id, 'done' from jobs.jobs where idempotency_key = 'v6-job';
  assert (select tableoid::regclass::text from jobs.job_events where kind = 'done' limit 1) = 'jobs.job_events_' || to_char(now() at time zone 'UTC', 'YYYY_MM'), 'job event lands in its month';
  assert jobs.ensure_job_event_partitions(0, 6) >= 1 and jobs.ensure_job_event_partitions(0, 6) = 0, 'future partitions, idempotent';

  -- ===== API rate limit and role timeouts =====
  assert (select bool_and(core.hit_rate_limit('v6-rl', 3600, 3)) from generate_series(1, 3)), 'inside the limit';
  assert not core.hit_rate_limit('v6-rl', 3600, 3), 'the fourth call in the window is refused';
  assert core.hit_rate_limit('v6-rl-other', 3600, 3), 'keys are independent';
  assert (select count(*) from pg_roles where rolname in ('archajon_core','archajon_ledger','archajon_bot','archajon_jobs','archajon_analytics') and rolconfig::text like '%statement_timeout%' and rolconfig::text like '%lock_timeout%' and rolconfig::text like '%idle_in_transaction_session_timeout%') = 5, 'every service role has statement, lock and idle-in-transaction timeouts';
  assert (select proconfig::text from pg_proc where oid = 'core.refresh_leaderboard()'::regprocedure) like '%statement_timeout=300s%', 'heavy maintenance has its own longer timeout';
  update core.rate_limit_counters set window_start = now() - interval '2 days' where key = 'v6-rl-other';
  assert (select deleted from core.purge_expired() where item = 'rate_limit_counters') >= 1, 'old counters are purged';

  -- ===== backup journal view =====
  insert into jobs.backup_runs(kind, ok, bytes, seconds, detail) values ('dump', true, 100, 1, 'a'), ('dump', false, 0, 1, 'b'), ('verify', true, 100, 5, 'c');
  assert (select last_ok_at is not null and failures_7d = 1 from jobs.v_backup_status where kind = 'dump'), 'dump status: last ok known, one failure this week';
  assert (select failures_7d from jobs.v_backup_status where kind = 'verify') = 0, 'verify status';
  begin insert into jobs.backup_runs(kind, ok) values ('restore', true); raise exception 'unknown kind'; exception when check_violation then null; end;

  raise notice 'V6 EVENTS/RETENTION/GIFTS TESTS PASS';
end $$;
do $$
begin
  set local role archajon_jobs;
  perform * from jobs.purge_expired();                 -- the jobs role runs its own purge (it may not delete job_events rows directly)
  perform jobs.ensure_job_event_partitions(0, 1);
  begin delete from jobs.job_events; raise exception 'job history deleted'; exception when insufficient_privilege then null; end;
  begin execute format('delete from jobs.%I', 'job_events_' || to_char(now() at time zone 'UTC', 'YYYY_MM')); raise exception 'job history deleted via a month partition'; exception when insufficient_privilege then null; end;
  begin update jobs.job_events_default set kind = 'done'; raise exception 'job history rewritten via the default partition'; exception when insufficient_privilege then null; end;
  insert into jobs.backup_runs(kind, ok, bytes) values ('dump', true, 1000);
  begin update jobs.backup_runs set ok = false; raise exception 'backup journal rewritten'; exception when insufficient_privilege then null; end;
  reset role;

  set local role archajon_bot;
  perform * from core.notification_claim(1);
  perform core.notification_finish(-1, 'sent');
  perform * from bot.purge_expired();
  begin perform 1 from core.notifications limit 1; raise exception 'bot reads the notification table'; exception when insufficient_privilege then null; end;
  reset role;

  set local role archajon_ledger;
  perform * from ledger.purge_expired();
  perform ledger.set_rates('{"EUR": 0.01}', 'role test');
  reset role;

  set local role archajon_analytics;
  perform * from analytics.purge_expired();
  reset role;

  set local role archajon_core;
  perform * from core.purge_expired();
  perform core.process_due_deletions();
  perform core.enqueue_notification(9601, 'export_ready', '{}', 'role-test', true);
  begin perform * from core.notification_claim(1); raise exception 'core claims notifications'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'V6 ROLE TESTS PASS';
end $$;
