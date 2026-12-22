-- ARCHA.32 tests (migration 0025, cap and friend answers per 0111): quiet hours 22:00-08:00, 50 a day (friend answers exempt from the cap, not from quiet hours), /stop master switch, 'cancelled' notifications, core.track_event.
do $$
declare sa timestamptz; r bigint; cid bigint; st text; failed boolean;
begin
  insert into core.users(id, first_name) values (9901, 'Quiet1'), (9902, 'Cap1'), (9903, 'Stop1'), (9904, 'Tx1');   -- timezone defaults to Asia/Tashkent (+05)

  -- quiet hours: 22:30 local = 17:30 UTC moves to 08:00 local next day (03:00 UTC); the edges stay put
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9901, 'gift_received', 'quiet-1', '2030-06-10 17:30:00+00') returning send_after into sa;
  assert sa = '2030-06-11 03:00:00+00', 'ARCHA.32: 22:30 local is moved to 08:00 local';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9901, 'gift_received', 'quiet-2', '2030-06-20 16:59:00+00') returning send_after into sa;
  assert sa = '2030-06-20 16:59:00+00', 'ARCHA.32: 21:59 local is NOT quiet (the window starts at 22:00, not 23:00)';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9901, 'gift_received', 'quiet-3', '2030-06-21 02:59:00+00') returning send_after into sa;
  assert sa = '2030-06-21 03:00:00+00', 'ARCHA.32: 07:59 local waits for 08:00';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9901, 'gift_received', 'quiet-4', '2030-07-02 03:00:00+00') returning send_after into sa;
  assert sa = '2030-07-02 03:00:00+00', 'ARCHA.32: 08:00 local is allowed';
  -- a stored quiet window still wins over the default
  insert into core.user_settings(user_id, quiet_start, quiet_end) values (9901, '23:00', '07:00');
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9901, 'gift_received', 'quiet-5', '2030-08-01 17:30:00+00') returning send_after into sa;
  assert sa = '2030-08-01 17:30:00+00', 'ARCHA.32: a user who chose 23:00 keeps 22:30 allowed';

  -- at most 50 a day (owner 2026-12-22, migration 0111; was 3): the 51st of one local day is moved to the next day (after quiet hours), none is dropped
  insert into core.notifications(user_id, kind, dedupe_key, send_after)
    select 9902, case when k % 2 = 0 then 'gift_received' else 'job_done' end, 'cap-' || k, '2030-06-12 05:00:00+00'::timestamptz + k * interval '1 minute' from generate_series(1, 50) k;
  assert (select count(*) from core.notifications where user_id = 9902 and send_after < '2030-06-12 19:00:00+00') = 50, '0111: fifty fit in the day';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9902, 'gift_received', 'cap-51', '2030-06-12 08:00:00+00') returning send_after into sa;
  assert sa = '2030-06-13 03:00:00+00', '0111: the 51st ordinary notification of the day goes to 08:00 local of the next day';
  assert (select count(*) from core.notifications where user_id = 9902) = 51, '0111: nothing is dropped';
  -- a friend's answer is exempt from the daily cap only: due at once on a full day; quiet hours still move it (22:30 local -> 08:00 next day)
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9902, 'guess_received', 'friend-full-day', '2030-06-12 08:30:00+00') returning send_after into sa;
  assert sa = '2030-06-12 08:30:00+00', '0111: a friend answer is not moved by the daily cap';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9902, 'guess_received', 'friend-night', '2030-06-12 17:30:00+00') returning send_after into sa;
  assert sa = '2030-06-13 03:00:00+00', '0111: quiet hours still apply to a friend answer';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9902, 'gift_received', 'cap-after-friends', '2030-06-12 08:40:00+00') returning send_after into sa;
  assert sa = '2030-06-13 03:00:00+00', '0111: friend answers do not free or take ordinary slots';
  -- another user is not affected by 9902's day
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9901, 'gift_received', 'cap-other', '2030-06-12 08:00:00+00') returning send_after into sa;
  assert sa = '2030-06-12 08:00:00+00', 'ARCHA.32: the cap is per user';
  -- transactional notifications (moderation, refund, export) ignore both quiet hours and the cap
  insert into core.notifications(user_id, kind, dedupe_key, send_after, transactional) values
    (9904, 'export_ready', 'trans-1', '2030-06-12 17:30:00+00', true), (9904, 'export_ready', 'trans-2', '2030-06-12 17:31:00+00', true),
    (9904, 'export_ready', 'trans-3', '2030-06-12 17:32:00+00', true), (9904, 'export_ready', 'trans-4', '2030-06-12 17:33:00+00', true);
  assert (select count(*) from core.notifications where user_id = 9904 and send_after < '2030-06-12 18:00:00+00') = 4, 'ARCHA.32: transactional ones are never delayed or capped';
  -- sent ones count too, cancelled / failed ones do not
  update core.notifications set status = 'cancelled' where user_id = 9902 and dedupe_key = 'cap-1';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9902, 'gift_received', 'cap-freed', '2030-06-12 09:00:00+00') returning send_after into sa;
  assert sa = '2030-06-12 09:00:00+00', 'ARCHA.32: a cancelled notification frees its slot';

  -- /stop: the master switch is honoured by enqueue_notification for non-transactional kinds only
  r := core.enqueue_notification(9903, 'guess_received', '{}', 'stop-1');
  assert r is not null, 'a user starts with notifications on';
  insert into core.user_settings(user_id, notify_all) values (9903, false);
  assert core.enqueue_notification(9903, 'guess_received', '{}', 'stop-2') is null, 'ARCHA.32: /stop switches guess notifications off';
  assert core.enqueue_notification(9903, 'job_done', '{}', 'stop-3') is null, 'ARCHA.32: /stop switches every non-transactional kind off, not only guess/gift';
  assert core.enqueue_notification(9903, 'moderation_action', '{}', 'stop-4', true) is not null, 'ARCHA.32: transactional notifications still arrive after /stop';
  update core.user_settings set notify_all = true where user_id = 9903;
  assert core.enqueue_notification(9903, 'guess_received', '{}', 'stop-5') is not null, 'ARCHA.32: switching back on works';

  -- the bot can cancel a queued notification (user pressed /stop after it was queued) and the status check still rejects nonsense
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9903, 'guess_received', 'fin-1', '2020-06-10 07:00:00+00') returning id into cid;
  perform core.notification_claim(100);
  assert (select status from core.notifications where id = cid) = 'sending', 'claimed';
  perform core.notification_finish(cid, 'cancelled', 'user pressed /stop');
  select status into st from core.notifications where id = cid;
  assert st = 'cancelled', 'ARCHA.32: notification_finish accepts cancelled';
  failed := false;
  begin perform core.notification_finish(cid, 'whatever'); exception when others then failed := true; end;
  assert failed, 'notification_finish still rejects an unknown status';

  -- funnel events: only a versioned name, written by the definer function; the roles' rights are exact
  perform core.track_event(repeat('a', 64), 'start_pressed.v1', '{"source":"plain"}');
  assert (select count(*) from analytics.events where name = 'start_pressed.v1' and user_hash = repeat('a', 64)) = 1, 'ARCHA.32: funnel event stored';
  failed := false;
  begin perform core.track_event(repeat('a', 64), 'start_pressed', '{}'); exception when others then failed := true; end;
  assert failed, 'ARCHA.32: an unversioned or odd event name is refused';
  failed := false;
  begin perform core.track_event('short', 'start_pressed.v1', '{}'); exception when others then failed := true; end;
  assert failed, 'ARCHA.32: the analytics id must be a 64 character hash (not a Telegram id)';
  assert has_function_privilege('archajon_core', 'core.track_event(text,text,jsonb)', 'execute'), 'core service may call track_event';
  assert not has_function_privilege('archajon_bot', 'core.track_event(text,text,jsonb)', 'execute'), 'ARCHA.32: the bot role cannot write analytics directly (it goes through the API)';
  assert not has_function_privilege('archajon_ledger', 'core.track_event(text,text,jsonb)', 'execute'), 'ledger role cannot either';
  delete from analytics.events where user_hash = repeat('a', 64);
  raise notice 'ARCHA.32 first start: PASS';
end $$;
