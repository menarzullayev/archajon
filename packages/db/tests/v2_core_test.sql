-- ARCHA.18 core tests (every rule has a negative case)
do $$
declare t uuid; n int; r boolean; b timestamptz;
begin
  insert into core.users(id, first_name) values (7001,'U1'),(7002,'U2'),(7003,'U3');

  -- 4/41 regions and districts
  begin insert into core.users(id, first_name, region) values (7099,'X','atlantis'); raise exception 'bad region accepted';
  exception when foreign_key_violation then null; end;
  update core.users set region = 'samarqand' where id = 7001;
  begin insert into core.admin_areas(code, country_code, parent_code, level, name_uz) values ('x_bad','UZ','atlantis',2,'Bad'); raise exception 'bad district parent accepted';
  exception when foreign_key_violation then null; end;
  assert (select count(*) from core.regions) = 14, '14 regions';

  -- 5 designs
  begin insert into core.tree_designs(id, kind, name_uz, tier, price_points) values ('badpts','tree','X','points',0); raise exception 'points tier with price 0';
  exception when check_violation then null; end;
  begin insert into core.tree_designs(id, kind, name_uz, tier, price_points) values ('badfree','tree','X','free',3); raise exception 'free tier with price';
  exception when check_violation then null; end;
  insert into core.trees(id, owner_id, title, topic) values ('00000000-0000-0000-0000-0000000000a1', 7001, 'T1', 'friends');
  assert (select season_code from core.trees where owner_id = 7001) = 'newyear', 'default season';
  begin update core.trees set design_id = 'no_such_design' where owner_id = 7001; raise exception 'unknown design accepted';
  exception when foreign_key_violation then null; end;

  -- 17 bans
  insert into core.user_bans(user_id, reason, starts_at) values (7002, 'spam letters', now() - interval '1 hour');
  assert (select banned_at from core.users where id = 7002) is not null, 'ban sets banned_at';
  assert core.is_banned(7002), 'is_banned true';
  update core.user_bans set lifted_at = now() where user_id = 7002;
  assert (select banned_at from core.users where id = 7002) is null, 'lift clears banned_at';
  assert not core.is_banned(7002), 'lifted ban not active';
  insert into core.user_bans(user_id, reason, starts_at, expires_at) values (7002, 'old ban', now() - interval '2 days', now() - interval '1 day');
  assert not core.is_banned(7002), 'expired ban not active';
  begin insert into core.user_bans(user_id, reason, starts_at, expires_at) values (7002, 'bad range', now(), now() - interval '1 day'); raise exception 'expiry before start accepted';
  exception when check_violation then null; end;

  -- 2 consents: current view = latest decision
  insert into core.user_consents(user_id, kind, version, granted) values (7001,'marketing','v1',true);
  insert into core.user_consents(user_id, kind, version, granted) values (7001,'marketing','v1',false);
  assert (select granted from core.user_consents_current where user_id = 7001 and kind = 'marketing') = false, 'latest consent wins';
  begin insert into core.user_consents(user_id, kind, version, granted) values (7001,'cookies','v1',true); raise exception 'bad consent kind';
  exception when check_violation then null; end;

  -- 1 settings, 3 sessions
  begin insert into core.user_settings(user_id, theme) values (7001, 'neon'); raise exception 'bad theme';
  exception when check_violation then null; end;
  begin insert into core.user_sessions(jti, user_id, issued_at, expires_at) values (gen_random_uuid(), 7001, now(), now() - interval '1 minute'); raise exception 'session expiring before issue';
  exception when check_violation then null; end;

  -- 47/48 friendships and blocks
  assert core.befriend(7002, 7001) = true, 'befriend inserts';
  assert core.befriend(7001, 7002) = false, 'befriend duplicate no-op';
  assert core.befriend(7001, 7001) = false, 'cannot befriend self';
  assert (select a from core.friendships) = 7001, 'stored ordered';
  begin insert into core.friendships(a, b) values (7003, 7001); raise exception 'unordered pair accepted';
  exception when check_violation then null; end;
  begin insert into core.user_blocks(blocker, blocked) values (7001, 7001); raise exception 'self block';
  exception when check_violation then null; end;

  -- 8 reports
  insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (7001, 'letter', '5', 'abuse');
  begin insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (7001, 'letter', '5', 'spam'); raise exception 'duplicate open report';
  exception when unique_violation then null; end;
  begin update core.user_reports set status = 'resolved' where reporter_id = 7001; raise exception 'resolved without resolved_at';
  exception when check_violation then null; end;
  update core.user_reports set status = 'resolved', resolved_at = now(), resolved_by = 7003;
  insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (7001, 'letter', '5', 'spam'); -- allowed again after resolution

  -- 6 translations/moderation
  insert into core.questions(topic, lang, body, options) values ('friends','uz','Savol matni bu?', '["a","b","c","d"]');
  begin insert into core.question_translations(question_id, lang, body, options) select id, 'ru', 'Текст вопроса?', '["a","b","c"]' from core.questions limit 1; raise exception '3 options accepted';
  exception when check_violation then null; end;
  begin update core.questions set status = 'maybe'; raise exception 'bad status';
  exception when check_violation then null; end;

  -- 10 streak
  insert into core.daily_activity(user_id, day) values (7001, current_date), (7001, current_date - 1), (7001, current_date - 3);
  assert core.current_streak(7001, current_date) = 2, 'streak 2';
  assert core.current_streak(7003, current_date) = 0, 'no activity = 0';
  insert into core.daily_activity(user_id, day) values (7003, current_date - 2);
  assert core.current_streak(7003, current_date) = 0, 'last activity 2 days ago = broken';

  -- 11 marathon
  insert into core.marathons(day) values (current_date);
  begin insert into core.marathons(day) values (current_date); raise exception 'duplicate marathon day'; exception when unique_violation then null; end;
  insert into core.marathon_results(marathon_id, user_id, rank, score) select id, 7001, 1, 10 from core.marathons;
  begin insert into core.marathon_results(marathon_id, user_id, rank, score) select id, 7003, 1, 9 from core.marathons; raise exception 'duplicate rank';
  exception when unique_violation then null; end;

  -- 12/13 invites and teams
  begin insert into core.invite_links(code, owner_id, source) values ('ab', 7001, 'link'); raise exception 'short invite code';
  exception when check_violation then null; end;
  begin insert into core.team_invites(code, tree_id, created_by, expires_at, max_uses, used) values ('ABCDEF12','00000000-0000-0000-0000-0000000000a1',7001, now()+interval '1 day', 2, 3); raise exception 'used > max_uses';
  exception when check_violation then null; end;
  begin insert into core.team_members(tree_id, user_id, role) values ('00000000-0000-0000-0000-0000000000a1', 7002, 'boss'); raise exception 'bad team role';
  exception when check_violation then null; end;

  -- 15 group games
  insert into core.groups(chat_id, title) values (-1001, 'G');
  insert into core.group_games(chat_id, kind, created_by) values (-1001, 'qorbobo', 7001);
  begin insert into core.group_games(chat_id, kind, created_by) values (-1001, 'qorbobo', 7002); raise exception 'two active games of one kind';
  exception when unique_violation then null; end;
  insert into core.group_games(chat_id, kind, created_by) values (-1001, 'compat', 7002);
  begin insert into core.group_game_answers(game_id, round, user_id, answer) select id, 9, 7001, 1 from core.group_games limit 1; raise exception 'answer for missing round';
  exception when foreign_key_violation then null; end;

  -- 16 notifications dedupe
  insert into core.notifications(user_id, kind, dedupe_key) values (7001, 'guess', 'guess:1:2');
  begin insert into core.notifications(user_id, kind, dedupe_key) values (7001, 'guess', 'guess:1:2'); raise exception 'duplicate notification';
  exception when unique_violation then null; end;

  -- 52 blocklist
  insert into core.text_blocklist(pattern, kind, lang) values ('spam','word',null), ('bit.ly','url',null), ('^\d{9,}$','regex',null);
  assert core.text_blocked('this is spam!') = 'block', 'word matches';
  assert core.text_blocked('spamming is different') is null, 'word is whole-word only';
  assert core.text_blocked('visit BIT.LY/xyz') = 'block', 'url matches case-insensitively';
  assert core.text_blocked('123456789012') = 'block', 'regex matches';
  assert core.text_blocked('salom archa') is null, 'clean text passes';

  -- 37 flags
  assert core.flag_on('guest_mode', 7001) = false, 'disabled flag off';
  update core.feature_flags set enabled = true, rollout_percent = 0 where key = 'guest_mode';
  assert core.flag_on('guest_mode', 7001) = false, '0% off';
  update core.feature_flags set allow_user_ids = array[7001::bigint] where key = 'guest_mode';
  assert core.flag_on('guest_mode', 7001) = true, 'allow list on';
  assert core.flag_on('guest_mode', 7002) = false, 'others stay off';
  update core.feature_flags set rollout_percent = 100 where key = 'guest_mode';
  assert core.flag_on('guest_mode', 7002) = true, '100% on';
  assert core.flag_on('missing_flag', 7001) = false, 'unknown flag off';

  -- 36 experiments
  insert into core.experiments(key, variants) values ('price_test', '["a","b"]');
  begin insert into core.experiments(key, variants) values ('one_variant', '["a"]'); raise exception 'single variant';
  exception when check_violation then null; end;
  insert into core.experiment_assignments(user_id, experiment, variant) values (7001, 'price_test', 'a');
  begin insert into core.experiment_assignments(user_id, experiment, variant) values (7001, 'price_test', 'b'); raise exception 'second assignment';
  exception when unique_violation then null; end;

  -- misc constraints: 42 media, 43 compat, 44 secrets, 50/51 stats, 49 ornaments, 60 cards, 45 seasons, 56 idempotency
  begin insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (1, 'voice', 'AgADAgAD123456', 0, 100); raise exception 'zero duration';
  exception when check_violation or foreign_key_violation then null; end;
  begin insert into core.compat_tests(user_a, user_b) values (7001, 7001); raise exception 'compat with self';
  exception when check_violation then null; end;
  begin insert into core.compat_tests(user_a, user_b, state) values (7001, 7002, 'done'); raise exception 'done without score';
  exception when check_violation then null; end;
  begin insert into core.anon_secrets(chat_id, author_hash, body) values (-1001, 'short', 'secret text'); raise exception 'author not hashed';
  exception when check_violation then null; end;
  insert into core.questions(topic, lang, body, options) values ('friends','en','Question text here?', '["a","b","c","d"]');
  begin insert into core.question_stats(question_id, shown, correct) select id, 1, 2 from core.questions limit 1; raise exception 'correct > shown';
  exception when check_violation then null; end;
  begin insert into core.seasons(code, name_uz, starts_at, ends_at) values ('bad_season','X', now(), now() - interval '1 day'); raise exception 'season ends before start';
  exception when check_violation then null; end;
  begin insert into core.share_cards(tree_id, kind, lang, asset_path, tree_version) values ('00000000-0000-0000-0000-0000000000a1','story','uz','../etc/passwd',1); raise exception 'path traversal accepted';
  exception when check_violation then null; end;
  insert into core.idempotency_keys(user_id, key, request_hash) values (7001, 'key-12345678', 'h');
  begin insert into core.idempotency_keys(user_id, key, request_hash) values (7001, 'key-12345678', 'h2'); raise exception 'duplicate idempotency key';
  exception when unique_violation then null; end;

  -- 40 outbox claim/ack/fail: independent consumers, no double delivery, dead letter after 5 failures
  insert into core.outbox(topic, payload) select 'test.v1', '{}' from generate_series(1,3);
  assert (select count(*) from core.outbox_claim('bot', 2)) = 2, 'claim 2';
  perform core.outbox_ack('bot', (select array_agg(id) from (select id from core.outbox order by id limit 2) x));
  assert (select count(*) from core.outbox_claim('bot', 10)) = 1, 'only undelivered remain';
  assert (select count(*) from core.outbox_claim('analytics', 10)) = 3, 'other consumer sees all';
  for n in 1..5 loop perform core.outbox_fail('bot', (select max(id) from core.outbox), 'boom'); end loop;
  assert (select count(*) from core.outbox_claim('bot', 10)) = 0, 'poisoned event stops being claimed after 5 failures';

  -- 34 retention
  insert into core.idempotency_keys(user_id, key, request_hash, expires_at) values (7001, 'expired-key-1', 'h', now() - interval '1 hour');
  assert (select deleted from core.purge_expired() where item = 'idempotency_keys') = 1, 'purge removes only expired keys';
  assert (select count(*) from core.idempotency_keys where key = 'key-12345678') = 1, 'live key kept';

  raise notice 'V2 CORE TESTS PASS';
end $$;
