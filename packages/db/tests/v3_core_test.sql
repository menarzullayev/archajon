-- ARCHA.19 tests: deletion/export integrity, app_config, timezone-aware letters, quiet hours, age rules, languages, geography.
do $$
declare
  t uuid; n int; ts timestamptz; ex jsonb; cfg jsonb; ok boolean;
begin
  insert into core.users(id, first_name, username, region, language_code) values (9101,'Alice','alice_u','samarqand','uz'),(9102,'Bob','bob_u',null,'ru'),(9103,'Carol',null,null,'en');

  -- D1-D2 deletion: personal data goes, others' data about the user stays pseudonymous, grace period enforced
  insert into core.trees(id, owner_id, title, topic) values ('00000000-0000-0000-0000-0000000091a1', 9101, 'Alice tree', 'friends');
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values ('00000000-0000-0000-0000-0000000091a1', 9102, 'Bob', 8, '[]');
  insert into core.trees(id, owner_id, title, topic) values ('00000000-0000-0000-0000-0000000091b1', 9102, 'Bob tree', 'friends');
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values ('00000000-0000-0000-0000-0000000091b1', 9101, 'Alice real name', 9, '[]');
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000091b1', 9101, 'letter written by alice');
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000091a1', 9102, 'letter written by bob');
  insert into core.user_settings(user_id) values (9101);
  insert into core.user_consents(user_id, kind, version, granted) values (9101, 'privacy', 'v1', true);
  insert into core.friendships(a, b) values (9101, 9102);
  insert into core.user_blocks(blocker, blocked) values (9103, 9101);
  insert into core.daily_activity(user_id, day) values (9101, current_date);
  insert into core.notifications(user_id, kind, dedupe_key, transactional) values (9101, 'guess', 'del-n-1', true);
  perform core.request_deletion(9101);
  begin perform core.request_deletion(9101); raise exception 'second active deletion request';
  exception when unique_violation then null; end;
  begin perform core.process_deletion(9101); raise exception 'deletion before grace period ended';
  exception when sqlstate 'AJ013' then null; end;
  assert (select count(*) from core.users where id = 9101 and deleted_at is null and first_name = 'Alice') = 1, 'nothing changed during grace';
  assert core.cancel_deletion(9101) = true, 'cancel during grace';
  assert core.process_deletion(9101) = false, 'nothing to process after cancel';
  perform core.request_deletion(9101);
  assert core.process_deletion(9101, true) = true, 'forced processing';
  assert (select first_name from core.users where id = 9101) = 'Deleted user', 'name anonymized';
  assert (select username is null and region is null and deleted_at is not null from core.users where id = 9101), 'username/region cleared, deleted_at set';
  assert (select count(*) from core.trees where owner_id = 9101) = 0, 'own tree removed';
  assert (select count(*) from core.guesses where tree_id = '00000000-0000-0000-0000-0000000091a1') = 0, 'guesses on the removed tree gone (cascade)';
  assert (select count(*) from core.letters where author_id = 9101) = 0, 'letters written by the user removed';
  assert (select count(*) from core.letters where author_id = 9102) = 0, 'letters inside the removed tree gone with it';
  assert (select display_name from core.guesses where guesser_id = 9101) = 'Deleted user', 'name on others'' trees anonymized';
  assert (select count(*) from core.user_settings where user_id = 9101) = 0 and (select count(*) from core.friendships where a = 9101 or b = 9101) = 0
     and (select count(*) from core.user_blocks where blocked = 9101) = 0 and (select count(*) from core.daily_activity where user_id = 9101) = 0
     and (select count(*) from core.notifications where user_id = 9101) = 0, 'personal rows deleted';
  assert (select count(*) from core.user_consents where user_id = 9101) = 1, 'consent log is kept as legal proof';
  assert (select count(*) from core.trees where owner_id = 9102) = 1, 'other users'' trees untouched';
  assert (select count(*) from core.outbox where topic = 'user.deleted.v1' and payload->>'userId' = '9101') = 1, 'user.deleted.v1 emitted once';
  assert core.process_deletion(9101, true) = false, 'processing twice is a no-op (idempotent)';
  assert (select count(*) from core.audit_log where target_id = '9101' and action like 'deletion.%') >= 3, 'deletion steps audited';
  -- team tree handover
  insert into core.users(id, first_name) values (9104,'Dave'),(9105,'Erin');
  insert into core.trees(id, owner_id, kind, title, topic) values ('00000000-0000-0000-0000-0000000091c1', 9104, 'team', 'Team', 'team');
  insert into core.team_members(tree_id, user_id, role) values ('00000000-0000-0000-0000-0000000091c1', 9104, 'owner'), ('00000000-0000-0000-0000-0000000091c1', 9105, 'member');
  perform core.request_deletion(9104); perform core.process_deletion(9104, true);
  assert (select owner_id from core.trees where id = '00000000-0000-0000-0000-0000000091c1') = 9105, 'team tree handed to a member';

  -- D3 export: one per 24 h, own data only, never other people's names/bodies
  insert into core.trees(id, owner_id, title, topic) values ('00000000-0000-0000-0000-0000000091d1', 9103, 'Carol tree', 'friends');
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values ('00000000-0000-0000-0000-0000000091d1', 9102, 'BobSecretName', 7, '[]');
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000091d1', 9102, 'BobSecretLetter');
  perform core.request_export(9103);
  begin perform core.request_export(9103); raise exception 'second export within 24h';
  exception when sqlstate 'AJ010' then null; end;
  ex := core.export_user_data(9103);
  assert ex->'profile'->>'first_name' = 'Carol', 'export has own profile';
  assert (ex->'trees'->0->>'guesses_received')::int = 1 and (ex->'trees'->0->>'letters_received')::int = 1, 'received items are counted only';
  assert position('BobSecretName' in ex::text) = 0 and position('BobSecretLetter' in ex::text) = 0, 'no other person''s name or letter text leaks into the export';
  assert not (ex->'profile' ? 'referrer_id'), 'referrer link not exported';
  begin insert into core.data_exports(user_id, status) values (9103, 'ready'); raise exception 'ready export without file';
  exception when check_violation then null; end;
  begin insert into core.data_exports(user_id, status, ready_at, expires_at, asset_path) values (9103, 'ready', now(), now() + interval '30 days', 'x/a.json'); raise exception 'export kept 30 days';
  exception when check_violation then null; end;
  begin insert into core.data_exports(user_id, status, ready_at, expires_at, asset_path) values (9103, 'ready', now(), now() + interval '1 day', '../a.json'); raise exception 'path traversal';
  exception when check_violation then null; end;

  -- D4 app_config: scope precedence, history, secret keys rejected
  begin insert into core.app_config(key, value) values ('payments.api_key', '"x"'); raise exception 'secret-looking key accepted';
  exception when check_violation then null; end;
  begin insert into core.app_config(key, scope, scope_value, value) values ('promo.text', 'global', 'uz', '"x"'); raise exception 'global scope with a value';
  exception when check_violation then null; end;
  begin insert into core.app_config(key, scope, scope_value, value) values ('promo.text', 'lang', '', '"x"'); raise exception 'lang scope without a value';
  exception when check_violation then null; end;
  insert into core.app_config(key, value) values ('promo.text', '"global text"');
  insert into core.app_config(key, scope, scope_value, value) values ('promo.text', 'lang', 'ru', '"russian text"'), ('promo.text', 'region', 'UZ', '"uz region text"');
  assert core.get_config('promo.text') = '"global text"', 'global default';
  assert core.get_config('promo.text', 'ru') = '"russian text"', 'lang beats global';
  assert core.get_config('promo.text', 'ru', 'UZ') = '"uz region text"', 'region beats lang';
  assert core.get_config('promo.text', 'en', 'DE') = '"global text"', 'unmatched scopes fall back to global';
  assert core.get_config('no.such.key') is null, 'unknown key is null';
  update core.app_config set value = '"global v2"' where key = 'promo.text' and scope = 'global';
  assert (select version from core.app_config where key = 'promo.text' and scope = 'global') = 2, 'version increments on change';
  assert (select count(*) from core.app_config_history where key = 'promo.text' and scope = 'global') = 2, 'insert and update are journaled';
  delete from core.app_config where key = 'promo.text' and scope = 'region';
  assert (select new_value is null from core.app_config_history where key = 'promo.text' and scope = 'region' order by id desc limit 1), 'delete is journaled';
  begin insert into core.app_config(key, value) values ('big.value', to_jsonb(repeat('x', 20000))); raise exception 'oversized config value';
  exception when check_violation then null; end;

  -- G3/G4 timezone and local-midnight letters
  begin update core.users set timezone = 'Mars/Olympus' where id = 9103; raise exception 'invalid timezone accepted';
  exception when sqlstate 'AJ011' then null; end;
  update core.users set timezone = 'Pacific/Auckland' where id = 9103;
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000091d1', 9102, 'tz letter') returning opens_at into ts;
  assert ts = core.next_new_year('Pacific/Auckland'), 'letters open at the OWNER''s local midnight';
  assert (ts at time zone 'Pacific/Auckland')::time = '00:00' and extract(month from ts at time zone 'Pacific/Auckland') = 1 and extract(day from ts at time zone 'Pacific/Auckland') = 1, 'local 1 January 00:00';
  insert into core.letters(tree_id, author_id, body, opens_at) values ('00000000-0000-0000-0000-0000000091d1', 9102, 'explicit date', now() - interval '1 day') returning opens_at into ts;
  assert ts < now(), 'an explicit opens_at is respected';
  update core.users set timezone = 'America/Los_Angeles' where id = 9103;
  assert core.reschedule_letters(9103) >= 1, 'closed letters move once when the timezone changes';
  assert core.reschedule_letters(9103) = 0, 'a second reschedule is refused (anti-cheat)';
  begin update core.letters set reschedule_count = 2; raise exception 'reschedule_count above 1';
  exception when check_violation then null; end;
  -- paid early unlock
  insert into core.letters(tree_id, author_id, body) values ('00000000-0000-0000-0000-0000000091d1', 9102, 'to unlock') returning id into n;
  assert core.letter_is_open(n) = false, 'closed before unlock';
  insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (n, 9103, 'spend:letter:' || n);
  assert core.letter_is_open(n) = true, 'open after unlock';
  begin insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (n, 9103, 'spend:letter:' || n); raise exception 'unlocked twice';
  exception when unique_violation then null; end;
  begin insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (n, 9103, 'x'); raise exception 'unlock without a real ledger ref';
  exception when check_violation or unique_violation then null; end;

  -- G5 marathon per timezone cohort
  insert into core.marathons(day, timezone) values (current_date, 'Asia/Almaty'), (current_date, 'Europe/Berlin');
  begin insert into core.marathons(day, timezone) values (current_date, 'Europe/Berlin'); raise exception 'duplicate cohort day';
  exception when unique_violation then null; end;

  -- G6 quiet hours: marketing is shifted out of the window, transactional is not
  update core.users set timezone = 'Asia/Tashkent' where id = 9103;
  insert into core.user_settings(user_id) values (9103);
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9103, 'promo', 'q-night', timestamptz '2027-03-10 03:00:00+05') returning send_after into ts;
  assert ts = timestamptz '2027-03-10 08:00:00+05', '03:00 local moves to 08:00 local';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9103, 'promo', 'q-late', timestamptz '2027-03-10 23:30:00+05') returning send_after into ts;
  assert ts = timestamptz '2027-03-11 08:00:00+05', '23:30 local moves to next-day 08:00 (window crosses midnight)';
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9103, 'promo', 'q-day', timestamptz '2027-03-10 12:00:00+05') returning send_after into ts;
  assert ts = timestamptz '2027-03-10 12:00:00+05', 'daytime unchanged';
  insert into core.notifications(user_id, kind, dedupe_key, send_after, transactional) values (9103, 'payment', 'q-tx', timestamptz '2027-03-10 03:00:00+05', true) returning send_after into ts;
  assert ts = timestamptz '2027-03-10 03:00:00+05', 'transactional ignores quiet hours';
  update core.user_settings set quiet_enabled = false where user_id = 9103;
  insert into core.notifications(user_id, kind, dedupe_key, send_after) values (9103, 'promo', 'q-off', timestamptz '2027-03-10 03:00:00+05') returning send_after into ts;
  assert ts = timestamptz '2027-03-10 03:00:00+05', 'quiet hours can be turned off';
  begin update core.user_settings set locale = 'not a locale' where user_id = 9103; raise exception 'bad locale';
  exception when check_violation then null; end;
  update core.user_settings set locale = 'uz-Latn-UZ' where user_id = 9103;

  -- G10 age rules
  assert core.age_ok(9103) = false, 'undeclared age is not allowed';
  begin update core.users set age_band = '18plus' where id = 9103; raise exception 'age band without confirmation time';
  exception when check_violation then null; end;
  update core.users set age_band = '13_15', age_confirmed_at = now() where id = 9103;
  assert core.age_ok(9103) = true and core.age_ok(9103, true) = false, '13-15 may play but not buy (default rule 13/16)';
  update core.users set age_band = '16_17' where id = 9103;
  assert core.age_ok(9103, true) = true, '16+ may buy';
  update core.users set age_band = 'under13' where id = 9103;
  assert core.age_ok(9103) = false, 'under 13 never allowed';
  insert into core.age_rules(country_code, min_age, purchase_min_age) values ('DE', 16, 18);
  update core.users set age_band = '16_17', country_code = 'DE', country_source = 'self' where id = 9103;
  assert core.age_ok(9103) = true and core.age_ok(9103, true) = false, 'country rule overrides the default (DE: buy at 18)';
  begin insert into core.age_rules(country_code, min_age, purchase_min_age) values ('FR', 18, 13); raise exception 'purchase age below play age';
  exception when check_violation then null; end;
  begin update core.users set country_source = null where id = 9103; raise exception 'country without source';
  exception when check_violation then null; end;

  -- G7/G8 geography: districts and regions are views over admin_areas; countries are validated
  assert (select count(*) from core.regions) = 14 and (select count(*) from core.districts) >= 20, 'migrated areas visible through views';
  begin update core.users set country_code = 'ZZ', country_source = 'self' where id = 9103; raise exception 'unknown country';
  exception when foreign_key_violation then null; end;
  begin insert into core.admin_areas(code, country_code, level, name_uz) values ('bad_level','UZ',9,'X'); raise exception 'level 9';
  exception when check_violation then null; end;
  insert into core.admin_areas(code, country_code, level, name_uz, name_en) values ('de_bavaria','DE',1,'Bavariya','Bavaria');
  assert (select count(*) from core.regions where code = 'de_bavaria') = 0, 'non-UZ area is not in the UZ view';

  -- G1/G2/G14 languages
  assert core.resolve_lang('uz') = 'uz_latn' and core.resolve_lang('uz_cyrl') = 'uz_cyrl' and core.resolve_lang('xx') = 'en', 'alias resolves, unknown falls back to en';
  assert (select rtl from core.languages where code = 'ar') and not (select rtl from core.languages where code = 'en'), 'RTL flag';
  begin insert into core.languages(code, base_lang, script, name_native, name_en) values ('uz-Latn', 'uz', 'Latn', 'x', 'x'); raise exception 'bad language code';
  exception when check_violation then null; end;
  begin insert into core.languages(code, alias_of, base_lang, script, name_native, name_en) values ('qq', 'qq', 'qq', 'Latn', 'x', 'x'); raise exception 'alias of itself';
  exception when check_violation then null; end;
  begin insert into core.user_settings(user_id, language) values (9102, 'klingon'); raise exception 'unknown language in settings';
  exception when foreign_key_violation then null; end;
  insert into core.questions(topic, lang, body, options) values ('friends','uz_cyrl','Савол матни шу?','["a","b","c","d"]');
  insert into core.question_translations(question_id, lang, body, options, origin) select id, 'uz_latn26', 'Savol matni şu?', '["a","b","c","d"]', 'transliteration' from core.questions where lang = 'uz_cyrl' limit 1;
  begin insert into core.question_translations(question_id, lang, body, options, origin) select id, 'uz_cyrl', 'Савол матни шу?', '["a","b","c","d"]', 'magic' from core.questions limit 1; raise exception 'bad translation origin';
  exception when check_violation then null; end;

  -- G11/G12/G13/G17 policies
  insert into core.content_restrictions(target_kind, target_id, country_code) values ('season', 'christmas', 'SA');
  assert core.is_restricted('season', 'christmas', 'SA') and not core.is_restricted('season', 'christmas', 'DE'), 'restriction applies only to that country';
  begin insert into core.content_restrictions(target_kind, target_id, country_code) values ('season', 'christmas', 'SA'); raise exception 'duplicate restriction';
  exception when unique_violation then null; end;
  assert core.country_mode('US') = 'allowed', 'default mode is allowed';
  insert into core.country_policies(country_code, mode) values ('IR', 'blocked');
  assert core.country_mode('IR') = 'blocked', 'blocked country';
  begin insert into core.country_policies(country_code, mode) values ('DE', 'maybe'); raise exception 'bad mode';
  exception when check_violation then null; end;
  assert (select active from core.seasons where code = 'christmas') = false and (select sensitive from core.seasons where code = 'ramadan'), 'regional sensitive seasons start inactive';
  begin update core.seasons set countries = '{}' where code = 'navruz'; raise exception 'empty country list';
  exception when check_violation then null; end;
  insert into core.legal_documents(kind, version, lang, jurisdiction, url, effective_at) values
    ('privacy','v1','en','*','https://example.org/privacy/en', now() - interval '1 day'),
    ('privacy','v1','uz','*','https://example.org/privacy/uz', now() - interval '1 day'),
    ('privacy','v1','de','DE','https://example.org/privacy/de-de', now() - interval '1 day');
  assert (select lang from core.legal_documents where id = core.current_document('privacy','uz')) = 'uz', 'own language wins';
  assert (select lang from core.legal_documents where id = core.current_document('privacy','ru')) = 'en', 'falls back to en';
  assert (select jurisdiction from core.legal_documents where id = core.current_document('privacy','de','DE')) = 'DE', 'jurisdiction-specific document wins';
  begin insert into core.legal_documents(kind, version, lang, url, effective_at) values ('terms','v1','en','http://insecure.example', now()); raise exception 'non-https document url';
  exception when check_violation then null; end;
  insert into core.user_consents(user_id, kind, version, granted, document_id) values (9103, 'privacy', 'v1', true, core.current_document('privacy','uz'));
  begin insert into core.user_consents(user_id, kind, version, granted, document_id) values (9103, 'privacy', 'v1', true, 999999); raise exception 'consent to a missing document';
  exception when foreign_key_violation then null; end;

  -- G16 data region
  begin update core.users set data_region = 'EU West' where id = 9103; raise exception 'bad data_region';
  exception when check_violation then null; end;
  assert (select data_region from core.users where id = 9103) = 'primary', 'default region is primary';

  raise notice 'V3 CORE TESTS PASS';
end $$;
