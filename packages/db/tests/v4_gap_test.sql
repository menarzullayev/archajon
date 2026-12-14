-- ARCHA.20 tests (migration 0013): partitions, config-driven retention, soft delete, uploads, moderation + appeals,
-- field-encryption columns, schedules, trace ids.
do $$
declare
  a bigint; b bigint; c bigint; aid bigint; apid bigint; lid bigint; lid2 bigint; mid bigint; gid bigint; sid uuid; n int; r record; jid uuid;
  t1 constant uuid := '00000000-0000-0000-0000-0000000094a1';
  t2 constant uuid := '00000000-0000-0000-0000-0000000094a2';
  tx text;
begin
  insert into core.users(id, first_name) values (9401, 'Owner'), (9402, 'Guest'), (9403, 'Third'), (9404, 'Mod');
  insert into core.admin_users(user_id, role) values (9404, 'moderator');
  insert into core.trees(id, owner_id, title, topic) values (t1, 9401, 'T1', 'friends');

  -- ===== partitions =====
  assert (select count(*) from pg_inherits where inhparent = 'core.audit_log'::regclass) >= 5, 'audit_log has month partitions + default';
  assert (select count(*) from pg_inherits where inhparent = 'analytics.events'::regclass) >= 5, 'events has month partitions + default';
  insert into core.audit_log(action, target_id) values ('t.now', 'p-now');
  assert (select tableoid::regclass::text from core.audit_log where target_id = 'p-now') = 'core.audit_log_' || to_char(now() at time zone 'UTC', 'YYYY_MM'), 'a row lands in its month';
  insert into core.audit_log(at, action, target_id) values (now() - interval '20 years', 't.old', 'p-old');
  assert (select tableoid::regclass::text from core.audit_log where target_id = 'p-old') = 'core.audit_log_default', 'out-of-range rows are kept in the default partition, never rejected';
  -- a row parked in default for a future month moves into the new partition when that month is created
  insert into core.audit_log(at, action, target_id) values (now() + interval '7 months', 't.future', 'p-future');
  assert (select tableoid::regclass::text from core.audit_log where target_id = 'p-future') = 'core.audit_log_default', 'future row parked';
  assert core.ensure_audit_partitions(0, 8) >= 1, 'future partitions created';
  assert (select tableoid::regclass::text from core.audit_log where target_id = 'p-future') like 'core.audit_log_2%', 'parked row moved into its month';
  assert (select count(*) from core.audit_log where target_id = 'p-future') = 1, 'moved exactly once';
  assert core.ensure_audit_partitions(0, 8) = 0, 'idempotent';
  insert into analytics.events(user_hash, name) values (repeat('e', 64), 'p.now');
  assert (select tableoid::regclass::text from analytics.events where name = 'p.now') = 'analytics.events_' || to_char(now() at time zone 'UTC', 'YYYY_MM'), 'event lands in its month';
  perform analytics.ensure_event_partitions(8, 0);
  insert into analytics.events(at, user_hash, name) values (now() - interval '6 months', repeat('e', 64), 'p.old6'), (now() - interval '40 days', repeat('e', 64), 'p.old40');
  assert analytics.drop_old_event_partitions(90) >= 1, 'old months dropped';
  assert (select count(*) from analytics.events where name = 'p.old6') = 0, 'a month older than 90 days is gone';
  assert (select count(*) from analytics.events where name in ('p.old40', 'p.now')) = 2, 'recent months kept';
  begin perform analytics.drop_old_event_partitions(0); raise exception 'zero retention accepted'; exception when sqlstate 'AJ016' then null; end;

  -- ===== config-driven retention: a bad value can never wipe data =====
  assert core.retention_days('retention.notifications_days', 99) = 30, 'seeded value';
  assert core.retention_days('no.such.key', 99) = 99, 'default when missing';
  update core.app_config set value = '0' where key = 'retention.notifications_days';
  assert core.retention_days('retention.notifications_days', 99) = 1, 'zero is floored to 1 day';
  update core.app_config set value = '"abc"' where key = 'retention.notifications_days';
  assert core.retention_days('retention.notifications_days', 99) = 99, 'non-number falls back to the default';
  update core.app_config set value = '30' where key = 'retention.notifications_days';
  insert into core.notifications(user_id, kind, dedupe_key, status, created_at, transactional) values (9401, 'guess', 'ret-1', 'sent', now() - interval '10 days', true);
  assert (select deleted from core.purge_expired() where item = 'notifications') = 0, '10-day-old sent notification kept at 30 days';
  update core.app_config set value = '7' where key = 'retention.notifications_days';
  assert (select deleted from core.purge_expired() where item = 'notifications') = 1, 'purged once the config says 7 days';

  -- ===== soft delete =====
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t1, 9402, 'Guest', 5, '[]') returning id into gid;
  insert into core.letters(tree_id, author_id, body) values (t1, 9402, 'a letter') returning id into lid;
  insert into core.letters(tree_id, author_id, body) values (t1, 9403, 'another letter') returning id into lid2;
  update core.letters set opens_at = now() - interval '1 day' where id in (lid, lid2);
  insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (lid, 'voice', 'AgADBAADfile_id_1', 5, 1000) returning id into mid;
  assert core.letter_is_open(lid), 'open letter';
  begin perform core.soft_delete('letter', lid::text, 9403); raise exception 'stranger deleted a letter'; exception when sqlstate 'AJ014' then null; end;
  begin perform core.soft_delete('nonsense', '1', 9402); raise exception 'bad kind'; exception when sqlstate 'AJ014' then null; end;
  begin perform core.soft_delete('letter', '999999', 9402); raise exception 'missing row'; exception when sqlstate 'AJ014' then null; end;
  assert core.soft_delete('letter', lid::text, 9402) = true, 'author deletes own letter';
  assert core.soft_delete('letter', lid::text, 9402) = false, 'second delete is a no-op';
  assert (select count(*) from core.audit_log where action = 'soft_delete' and target_id = lid::text) = 1, 'audited once';
  assert not core.letter_is_open(lid), 'a deleted letter is never open';
  assert core.soft_delete('letter', lid2::text, 9401) = true, 'tree owner may delete a letter on their tree';
  begin perform core.restore_deleted('letter', lid::text, 9403); raise exception 'stranger restored'; exception when sqlstate 'AJ014' then null; end;
  assert core.restore_deleted('letter', lid::text, 9402) = true, 'author restores inside the window';
  assert core.letter_is_open(lid), 'open again after restore';
  assert core.restore_deleted('letter', lid::text, 9402) = false, 'restoring a live row is a no-op';
  update core.letters set deleted_at = now() - interval '40 days' where id = lid;
  begin perform core.restore_deleted('letter', lid::text, 9402); raise exception 'restored after the window'; exception when sqlstate 'AJ014' then null; end;
  assert core.restore_deleted('letter', lid::text, 9404, true) = true, 'staff may restore after the window';
  -- a deleted tree hides its letters even though they are not deleted themselves
  assert core.soft_delete('tree', t1::text, 9401), 'owner deletes tree';
  assert not core.letter_is_open(lid), 'letters of a deleted tree are closed';
  -- the owner can start a new personal tree while the old one is deleted; restoring the old one then conflicts
  insert into core.trees(id, owner_id, title, topic) values (t2, 9401, 'T2', 'friends');
  begin perform core.restore_deleted('tree', t1::text, 9401); raise exception 'two live personal trees'; exception when sqlstate 'AJ014' then null; end;
  perform core.soft_delete('tree', t2::text, 9401);
  assert core.restore_deleted('tree', t1::text, 9401), 'restore works once the new tree is gone';
  -- guesses: a guesser can delete and guess again; two live guesses are still impossible
  assert core.soft_delete('guess', gid::text, 9402), 'guesser deletes own guess';
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t1, 9402, 'Guest again', 7, '[]');
  begin insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t1, 9402, 'dup', 1, '[]'); raise exception 'two live guesses';
  exception when unique_violation then null; end;
  -- purge: user-deleted rows go after 30 days, moderation-removed rows after 90, media goes with its letter
  update core.letters set deleted_at = now() - interval '40 days' where id = lid;
  update core.letters set deleted_at = now() - interval '1 day' where id = lid2;
  assert (select deleted from core.purge_soft_deleted() where item = 'letters') = 1, 'only the old letter is purged';
  assert (select count(*) from core.letter_media where id = mid) = 0, 'media cascaded with its letter';
  assert (select count(*) from core.letters where id = lid2) = 1, 'recently deleted letter kept';
  update core.letters set deleted_at = now() - interval '40 days', removed_by_moderation = true where id = lid2;
  assert (select deleted from core.purge_soft_deleted() where item = 'letters') = 0, 'moderation removal keeps its longer window';
  update core.letters set deleted_at = now() - interval '100 days' where id = lid2;
  assert (select deleted from core.purge_soft_deleted() where item = 'letters') = 1, 'purged after 90 days';

  -- ===== uploads =====
  insert into core.letters(tree_id, author_id, body) values (t1, 9402, 'media letter') returning id into lid;
  insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes, mime, sha256) values (lid, 'voice', 'AgADBAADfile_id_2', 5, 1000, 'audio/ogg', repeat('a', 64)) returning id into mid;
  assert (select scan_status from core.letter_media where id = mid) = 'pending' and (select scanned_at from core.letter_media where id = mid) is null, 'new uploads start pending';
  assert (select count(*) from core.letter_media_ready where id = mid) = 0, 'pending media is not readable';
  begin insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes, mime) values (lid, 'video', 'AgADBAADfile_id_3', 5, 1000, 'not a mime'); raise exception 'bad mime'; exception when check_violation or unique_violation then null; end;
  begin update core.letter_media set sha256 = 'xyz' where id = mid; raise exception 'bad sha'; exception when check_violation then null; end;
  begin update core.letter_media set scan_status = 'clean' where id = mid; raise exception 'clean without scan time'; exception when check_violation then null; end;
  assert core.mark_media_scanned(mid, 'clean') = true, 'scan result recorded';
  assert core.mark_media_scanned(mid, 'blocked') = false, 'a second result is refused (only pending media is marked)';
  assert (select count(*) from core.letter_media_ready where id = mid) = 1, 'clean media is readable';
  begin update core.letter_media set scan_status = 'pending', scanned_at = null where id = mid; raise exception 'clean went back to pending'; exception when sqlstate 'AJ017' then null; end;
  update core.letter_media set scan_status = 'blocked' where id = mid;   -- clean -> blocked is allowed (late detection)
  begin update core.letter_media set scan_status = 'clean' where id = mid; raise exception 'blocked became clean'; exception when sqlstate 'AJ017' then null; end;
  begin perform core.mark_media_scanned(mid, 'maybe'); raise exception 'bad status'; exception when sqlstate 'AJ017' then null; end;
  assert core.is_blocked_hash(repeat('a', 64)) and not core.is_blocked_hash(repeat('b', 64)), 'blocked hashes are recognised before storing';
  assert (select count(*) from core.letter_media_ready where id = mid) = 0, 'blocked media is not readable';

  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9401, 'ai_image', '{}', 'v4-j1') returning id into jid;
  begin insert into jobs.job_inputs(job_id, path, expires_at, bytes) values (jid, 'in/a.jpg', now() + interval '1 hour', 0); raise exception 'zero bytes'; exception when check_violation then null; end;
  begin insert into jobs.job_inputs(job_id, path, expires_at, bytes) values (jid, 'in/a.jpg', now() + interval '1 hour', 200000000); raise exception 'over 100 MB'; exception when check_violation then null; end;
  insert into jobs.job_inputs(job_id, path, expires_at, bytes, mime, sha256) values (jid, 'in/ok.jpg', now() + interval '1 hour', 5000, 'image/jpeg', repeat('c', 64));
  update jobs.job_inputs set scan_status = 'clean', scanned_at = now() where path = 'in/ok.jpg';
  begin update jobs.job_inputs set scan_status = 'pending', scanned_at = null where path = 'in/ok.jpg'; raise exception 'job input scan regressed'; exception when sqlstate 'AJ017' then null; end;

  -- ===== moderation + appeals =====
  begin perform core.record_moderation(9403, 'warn', 'user', '9402', 'not a moderator'); raise exception 'non-moderator acted'; exception when sqlstate 'AJ015' then null; end;
  begin perform core.record_moderation(9404, 'ban', 'letter', lid::text, 'bad target kind'); raise exception 'ban on a letter'; exception when sqlstate 'AJ015' then null; end;
  begin perform core.record_moderation(9404, 'dismiss', 'user', '9402', 'dismiss without report'); raise exception 'dismiss without report'; exception when sqlstate 'AJ015' then null; end;
  begin perform core.record_moderation(9404, 'warn', 'user', '424242', 'unknown user'); raise exception 'unknown subject'; exception when sqlstate 'AJ015' then null; end;
  aid := core.record_moderation(9404, 'ban', 'user', '9402', 'repeated spam', null, now() + interval '7 days', 'trace-abc-123');
  assert (select subject_user_id from core.moderation_actions where id = aid) = 9402, 'subject derived from the target';
  assert core.is_banned(9402) and (select banned_at from core.users where id = 9402) is not null, 'ban applied through the action';
  assert (select action_id from core.user_bans where user_id = 9402) = aid, 'ban is linked to its action';
  begin perform core.file_appeal(aid, 9403, 'someone else appeals this ban'); raise exception 'stranger appealed'; exception when sqlstate 'AJ015' then null; end;
  begin perform core.file_appeal(aid, 9402, 'short'); raise exception 'too short'; exception when check_violation then null; end;
  apid := core.file_appeal(aid, 9402, 'I did not spam, please review this');
  begin perform core.file_appeal(aid, 9402, 'a second appeal for the same ban'); raise exception 'two appeals'; exception when sqlstate 'AJ015' then null; end;
  begin perform core.decide_appeal(apid, 9403, true); raise exception 'non-moderator decided'; exception when sqlstate 'AJ015' then null; end;
  perform core.decide_appeal(apid, 9404, true, 'checked, ban was wrong');
  assert not core.is_banned(9402), 'accepted appeal lifts the ban';
  assert (select count(*) from core.moderation_actions where kind = 'unban' and subject_user_id = 9402) = 1, 'the reversal is its own immutable action';
  assert (select status from core.moderation_appeals where id = apid) = 'accepted', 'appeal accepted';
  begin perform core.decide_appeal(apid, 9404, false); raise exception 'decided twice'; exception when sqlstate 'AJ015' then null; end;
  aid := core.record_moderation(9404, 'warn', 'user', '9402', 'first warning for spam');
  update core.moderation_actions set created_at = now() - interval '60 days' where id = aid;
  begin perform core.file_appeal(aid, 9402, 'appeal after the window closed'); raise exception 'late appeal'; exception when sqlstate 'AJ015' then null; end;
  aid := core.record_moderation(9404, 'unban', 'user', '9402', 'clean slate');
  begin perform core.file_appeal(aid, 9402, 'appeal of an unban makes no sense'); raise exception 'unban appealed'; exception when sqlstate 'AJ015' then null; end;
  -- content moderation: removal is a soft delete the user cannot undo, staff can
  aid := core.record_moderation(9404, 'remove', 'letter', lid::text, 'insult');
  assert (select deleted_at is not null and removed_by_moderation from core.letters where id = lid), 'moderation removed the letter';
  begin perform core.restore_deleted('letter', lid::text, 9402); raise exception 'user undid a moderation removal'; exception when sqlstate 'AJ014' then null; end;
  perform core.record_moderation(9404, 'restore', 'letter', lid::text, 'removed by mistake');
  assert (select deleted_at is null and not removed_by_moderation from core.letters where id = lid), 'staff restored it';
  -- reports are resolved by the decision, and a report can be resolved only once (the failed second call leaves no action)
  insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (9403, 'letter', lid::text, 'abuse') returning id into n;
  perform core.record_moderation(9404, 'remove', 'letter', lid::text, 'confirmed abuse', n);
  assert (select status from core.user_reports where id = n) = 'resolved' and (select resolved_by from core.user_reports where id = n) = 9404, 'report resolved by the decision';
  a := (select count(*) from core.moderation_actions);
  begin perform core.record_moderation(9404, 'warn', 'user', '9402', 'second use of the same report', n); raise exception 'report reused'; exception when sqlstate 'AJ015' then null; end;
  assert (select count(*) from core.moderation_actions) = a, 'failed decision left no action behind';
  insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (9403, 'user', '9402', 'spam') returning id into n;
  perform core.record_moderation(9404, 'dismiss', 'user', '9402', 'not a violation', n);
  assert (select status from core.user_reports where id = n) = 'dismissed', 'dismissed report';
  insert into core.groups(chat_id, title) values (-4094, 'G94') on conflict do nothing;
  sid := gen_random_uuid();
  insert into core.anon_secrets(id, chat_id, author_hash, body) values (sid, -4094, repeat('f', 64), 'a secret text');
  perform core.record_moderation(9404, 'hide', 'secret', sid::text, 'targets a person');
  assert (select state from core.anon_secrets where id = sid) = 'hidden', 'secret hidden';
  assert (select subject_user_id from core.moderation_actions where target_id = sid::text) is null, 'anonymous author is never recorded';
  assert (select trace_id from core.audit_log where action = 'moderation.ban' limit 1) = 'trace-abc-123', 'trace id carried into the audit log';

  -- ===== field encryption columns =====
  insert into core.anon_secrets(chat_id, author_hash, body_enc, key_id) values (-4094, repeat('f', 64), decode(repeat('00', 29), 'hex'), 1);
  begin insert into core.anon_secrets(chat_id, author_hash, body, body_enc, key_id) values (-4094, repeat('f', 64), 'both of them', decode(repeat('00', 29), 'hex'), 1); raise exception 'plain and encrypted'; exception when check_violation then null; end;
  begin insert into core.anon_secrets(chat_id, author_hash) values (-4094, repeat('f', 64)); raise exception 'no body at all'; exception when check_violation then null; end;
  begin insert into core.anon_secrets(chat_id, author_hash, body_enc) values (-4094, repeat('f', 64), decode(repeat('00', 29), 'hex')); raise exception 'ciphertext without a key id'; exception when check_violation then null; end;
  begin insert into core.anon_secrets(chat_id, author_hash, body_enc, key_id) values (-4094, repeat('f', 64), decode(repeat('00', 28), 'hex'), 1); raise exception 'ciphertext too short'; exception when check_violation then null; end;
  insert into bot.support_tickets(user_id, topic) values (9402, 'payment') returning id into n;
  insert into bot.support_messages(ticket_id, author, body_enc, key_id) values (n, 'user', decode(repeat('ab', 40), 'hex'), 2);
  insert into bot.support_messages(ticket_id, author, body) values (n, 'staff', 'plain reply');
  begin insert into bot.support_messages(ticket_id, author, body, body_enc, key_id) values (n, 'user', 'x', decode(repeat('ab', 40), 'hex'), 2); raise exception 'support plain and encrypted'; exception when check_violation then null; end;
  assert (bot.export_user_data(9402) -> 'tickets' -> 0 -> 'messages' -> 0 ->> 'body_enc') = encode(decode(repeat('ab', 40), 'hex'), 'base64'), 'export carries base64 ciphertext for the API to decrypt';
  perform bot.anonymize_user(9402);
  assert (select count(*) from bot.support_messages where ticket_id = n and body = '[deleted]' and body_enc is null and key_id is null) = 2, 'anonymization blanks plain and encrypted bodies';

  -- ===== trace ids =====
  begin insert into core.audit_log(action, trace_id) values ('t.trace', 'abc'); raise exception 'short trace id'; exception when check_violation then null; end;
  begin update jobs.jobs set trace_id = 'x' where id = jid; raise exception 'short job trace id'; exception when check_violation then null; end;
  update jobs.jobs set trace_id = 'req-1234-abcd' where id = jid;

  -- ===== schedules =====
  assert (select count(*) from jobs.schedules where enabled) >= 19, 'at least the 19 maintenance schedules of 0013-0016 are seeded (the worker test keeps the list equal to its handlers)';
  begin insert into jobs.schedules(name, cron, next_run_at) values ('bad.cron', 'every day', now()); raise exception 'bad cron'; exception when check_violation then null; end;
  begin insert into jobs.schedules(name, cron, next_run_at) values ('Bad Name', '* * * * *', now()); raise exception 'bad name'; exception when check_violation then null; end;
  select * into r from jobs.claim_schedule('w1');
  assert r.name is not null, 'a due schedule is claimed';
  assert (select name from jobs.claim_schedule('w2')) is distinct from r.name, 'the same schedule is never handed to two workers';
  begin perform jobs.finish_schedule(r.name, 'w2', true, null, now() + interval '1 day'); raise exception 'finished by a worker without the lease'; exception when sqlstate 'AJ016' then null; end;
  begin perform jobs.finish_schedule(r.name, 'w1', true, null, now() - interval '1 minute'); raise exception 'next run in the past'; exception when sqlstate 'AJ016' then null; end;
  perform jobs.finish_schedule(r.name, 'w1', true, null, now() + interval '1 day');
  assert (select run_count = 1 and last_status = 'ok' and locked_by is null and next_run_at > now() from jobs.schedules where name = r.name), 'finish clears the lease and moves next_run_at';
  assert (select name from jobs.claim_schedule('w9')) is distinct from r.name, 'a finished schedule is not due';
  -- expired lease can be taken over, and failure is recorded
  update jobs.schedules set locked_at = now() - interval '10 minutes' where name = (select name from jobs.schedules where locked_by = 'w2');
  select * into r from jobs.claim_schedule('w3', 300);
  assert (select locked_by from jobs.schedules where name = r.name) = 'w3', 'a dead worker lease is taken over';
  perform jobs.finish_schedule(r.name, 'w3', false, 'boom', now() + interval '1 hour');
  assert (select fail_count = 1 and last_status = 'failed' and last_error = 'boom' from jobs.schedules where name = r.name), 'failure recorded';
  update jobs.schedules set enabled = false;
  assert not exists (select 1 from jobs.claim_schedule('w4')), 'disabled schedules are never claimed';
  update jobs.schedules set enabled = true;

  raise notice 'V4 GAP-AUDIT TESTS PASS';
end $$;

-- ===== privileges of the new objects =====
do $$
declare aid bigint;
begin
  set local role archajon_core;
  perform core.ensure_audit_partitions(0, 1);
  insert into core.audit_log(action, target_id) values ('role.test', 'v4');
  begin delete from core.audit_log; raise exception 'audit deleted via parent'; exception when insufficient_privilege then null; end;
  begin delete from core.audit_log_default; raise exception 'audit deleted via the default partition'; exception when insufficient_privilege then null; end;
  begin execute format('delete from core.%I', 'audit_log_' || to_char(now() at time zone 'UTC', 'YYYY_MM')); raise exception 'audit deleted via a month partition'; exception when insufficient_privilege then null; end;
  begin execute format('update core.%I set action = ''x''', 'audit_log_' || to_char(now() at time zone 'UTC', 'YYYY_MM')); raise exception 'audit rewritten via a month partition'; exception when insufficient_privilege then null; end;
  aid := core.record_moderation(9404, 'warn', 'user', '9403', 'role test warning');
  begin update core.moderation_actions set reason = 'rewritten history'; raise exception 'moderation history rewritten'; exception when insufficient_privilege then null; end;
  begin delete from core.moderation_actions; raise exception 'moderation history deleted'; exception when insufficient_privilege then null; end;
  perform core.file_appeal(aid, 9403, 'role test appeal text here');
  begin update core.moderation_appeals set body = 'rewritten appeal text'; raise exception 'appeal body rewritten'; exception when insufficient_privilege then null; end;
  perform core.decide_appeal((select id from core.moderation_appeals where action_id = aid), 9404, false, 'rejected in role test');
  begin perform public.ensure_month_partitions('core.audit_log', current_date, current_date); raise exception 'raw partition helper reachable'; exception when insufficient_privilege then null; end;
  begin perform analytics.ensure_event_partitions(0, 1); raise exception 'core reaches analytics'; exception when insufficient_privilege then null; end;
  perform core.purge_soft_deleted();
  reset role;

  set local role archajon_analytics;
  perform analytics.ensure_event_partitions(0, 1);
  perform analytics.drop_old_event_partitions(90);
  begin perform core.ensure_audit_partitions(0, 1); raise exception 'analytics reaches core'; exception when insufficient_privilege then null; end;
  reset role;

  set local role archajon_jobs;
  perform count(*) from jobs.claim_schedule('role-worker');
  begin perform 1 from core.users limit 1; raise exception 'jobs reads core'; exception when insufficient_privilege then null; end;
  reset role;

  set local role archajon_bot;
  perform bot.anonymize_user(9403);
  reset role;
  raise notice 'V4 ROLE TESTS PASS';
end $$;
