-- ARCHA.19 tests: ledger, bot, jobs additions and privileges of 0011/0012.
do $$
declare r record; csv text; n int;
begin
  -- paid letter unlock is a real, priced ledger reason
  assert (select points from ledger.price_catalog where item_id = 'letter_unlock' and valid_to is null) = 3, 'letter_unlock costs 3 points';
  perform * from ledger.apply_entry(9301, 10, 'signup_bonus', null, 'v3-seed-9301');
  select * into r from ledger.apply_entry(9301, -3, 'spend_letter_unlock', 'letter:77', 'unlock:9301:77');
  assert r.balance = 7 and r.duplicate = false, 'spend for unlock';
  select * into r from ledger.apply_entry(9301, -3, 'spend_letter_unlock', 'letter:77', 'unlock:9301:77');
  assert r.balance = 7 and r.duplicate = true, 'unlock replay is free (idempotent)';
  begin perform * from ledger.apply_entry(9302, -3, 'spend_letter_unlock', 'letter:1', 'unlock:9302:1'); raise exception 'unlock without points';
  exception when sqlstate 'AJ001' then null; end;
  begin perform * from ledger.apply_entry(9301, -1, 'spend_unknown_thing', null, 'v3-bad-reason'); raise exception 'unknown reason';
  exception when check_violation then null; end;

  -- G9 regional promo and price restrictions
  insert into ledger.promo_codes(code, reward_points, allowed_countries) values ('UZONLY', 2, array['UZ','KZ']);
  begin perform * from ledger.redeem_promo('UZONLY', 9303, 'rp-9303a', 'DE'); raise exception 'promo outside allowed countries';
  exception when sqlstate 'AJ012' then null; end;
  begin perform * from ledger.redeem_promo('UZONLY', 9303, 'rp-9303b'); raise exception 'country-restricted promo without a country';
  exception when sqlstate 'AJ012' then null; end;
  select * into r from ledger.redeem_promo('UZONLY', 9303, 'rp-9303c', 'UZ');
  assert r.balance = 2, 'promo inside the allowed country works';
  assert (select count(*) from ledger.promo_redemptions where code = 'UZONLY') = 1, 'rejected attempts left no redemption';
  begin insert into ledger.promo_codes(code, reward_points, allowed_countries) values ('EMPTYLIST', 1, '{}'); raise exception 'empty country list';
  exception when check_violation then null; end;
  begin update ledger.price_catalog set country_codes = '{}' where item_id = 'pack_5'; raise exception 'empty price country list';
  exception when check_violation then null; end;

  -- G15 rates (informational): must be positive and a 3-letter code
  insert into ledger.currency_rates(currency, per_star) values ('UZS', 250.5);
  begin insert into ledger.currency_rates(currency, per_star) values ('EUR', 0); raise exception 'zero rate';
  exception when check_violation then null; end;
  begin insert into ledger.currency_rates(currency, per_star) values ('euro', 1); raise exception 'bad currency code';
  exception when check_violation then null; end;

  -- G19 reports and CSV
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('v3-p1', 9301, 'p', 19, 'points_pack'), ('v3-p2', 9301, 'p', 35, 'points_pack');
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind, status, refunded_at) values ('v3-p3', 9301, 'p', 19, 'points_pack', 'refunded', now());
  assert (select stars from ledger.v_revenue_daily where day = (now() at time zone 'UTC')::date and kind = 'points_pack') >= 54, 'revenue view sums paid only';
  assert (select stars from ledger.v_refunds_daily where day = (now() at time zone 'UTC')::date and kind = 'points_pack') >= 19, 'refund view';
  csv := ledger.export_revenue_csv(current_date - 1, current_date + 1);
  assert csv like 'day,kind,payments,stars' || chr(10) || '%points_pack%', 'csv has header and rows';
  assert ledger.export_revenue_csv(date '2000-01-01', date '2000-01-02') = 'day,kind,payments,stars' || chr(10), 'empty range = header only';

  -- D1 ledger side: financial data stays, a deletion note is audited; export carries no charge ids
  perform ledger.record_user_deletion(9301);
  assert (select count(*) from ledger.audit_log where action = 'user.deleted' and target_id = '9301') = 1, 'deletion audited in the ledger';
  assert (select count(*) from ledger.entries where user_id = 9301) >= 2, 'ledger entries are retained after deletion';
  assert position('v3-p1' in ledger.export_user_data(9301)::text) = 0, 'export hides telegram charge ids';
  assert jsonb_array_length(ledger.export_user_data(9301)->'entries') >= 2, 'export lists the user''s entries';

  -- bot and jobs share of deletion/export
  insert into bot.user_state(user_id, lang) values (9301, 'uz_cyrl');
  insert into bot.support_tickets(user_id, topic, lang) values (9301, 'payment', 'uz_cyrl') returning id into n;
  insert into bot.support_messages(ticket_id, author, body) values (n, 'user', 'my card number problem'), (n, 'staff', 'we are checking');
  begin insert into bot.support_tickets(user_id, topic, lang) values (9301, 'payment', 'BAD LANG'); raise exception 'bad ticket lang';
  exception when check_violation then null; end;
  assert position('my card number problem' in bot.export_user_data(9301)::text) > 0, 'bot export includes own ticket text';
  perform bot.anonymize_user(9301);
  assert (select count(*) from bot.user_state where user_id = 9301) = 0, 'bot state removed';
  assert (select count(*) from bot.support_messages m join bot.support_tickets t on t.id = m.ticket_id where t.user_id = 9301 and m.body <> '[deleted]') = 0, 'ticket messages redacted';
  assert (select count(*) from bot.support_tickets where user_id = 9301) = 1, 'ticket row kept for payment disputes';

  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9301, 'poem', '{"name":"PrivateName"}', 'v3-job-1') returning id into r;
  insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime, ledger_ref, expires_at) select id, 'image', 'final', 'a/9301.png', 1, 'image/png', 'spend:1', now() + interval '30 days' from jobs.jobs where idempotency_key = 'v3-job-1';
  assert jsonb_array_length(jobs.export_user_data(9301)) = 1, 'jobs export lists the job';
  assert jobs.erase_user_files(9301) = 1, 'asset scheduled for deletion';
  assert (select count(*) from jobs.files_to_delete where path = 'a/9301.png') = 1, 'worker will now delete the file';
  assert (select params from jobs.jobs where idempotency_key = 'v3-job-1') = '{}'::jsonb, 'job params wiped';

  raise notice 'V3 OTHER TESTS PASS';
end $$;

-- privileges
do $$
begin
  set local role archajon_core;
  insert into core.app_config(key, value) values ('role.test', '1');
  begin update core.app_config_history set new_value = '2'; raise exception 'config history rewritten'; exception when insufficient_privilege then null; end;
  begin delete from core.app_config_history; raise exception 'config history deleted'; exception when insufficient_privilege then null; end;
  begin delete from core.deletion_requests; raise exception 'deletion requests deleted'; exception when insufficient_privilege then null; end;
  begin update core.letter_unlocks set ledger_ref = 'forged-ref-123'; raise exception 'unlock rewritten'; exception when insufficient_privilege then null; end;
  perform core.get_config('role.test');
  reset role;

  set local role archajon_ledger;
  update ledger.currency_rates set per_star = 260 where currency = 'UZS';
  begin update ledger.currency_rates set currency = 'XXX' where currency = 'UZS'; raise exception 'rate key rewritten'; exception when insufficient_privilege then null; end;
  perform count(*) from ledger.v_revenue_daily;
  begin perform 1 from core.app_config limit 1; raise exception 'ledger reads core config'; exception when insufficient_privilege then null; end;
  reset role;

  set local role archajon_bot;
  perform bot.anonymize_user(1);
  begin perform core.process_deletion(1, true); raise exception 'bot runs core deletion'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'V3 ROLE TESTS PASS';
end $$;
