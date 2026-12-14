do $$
begin
  -- core role: history tables are append-only; bans keep reason immutable
  set local role archajon_core;
  insert into core.user_consents(user_id, kind, version, granted) select id, 'terms', 'v9', true from core.users limit 1;
  begin update core.user_consents set granted = false; raise exception 'consent rewritten'; exception when insufficient_privilege then null; end;
  begin delete from core.audit_log; raise exception 'audit deleted'; exception when insufficient_privilege then null; end;
  begin update core.user_bans set reason = 'rewritten history'; raise exception 'ban reason rewritten'; exception when insufficient_privilege then null; end;
  update core.user_bans set lifted_at = now() where false;  -- allowed column
  begin perform 1 from analytics.events limit 1; raise exception 'core reads analytics'; exception when insufficient_privilege then null; end;
  reset role;

  -- ledger role: audit, transfers, subscription history, reconciliation are append-only; money columns of payments are frozen
  set local role archajon_ledger;
  insert into ledger.audit_log(action) values ('test.action');
  begin update ledger.audit_log set action = 'x'; raise exception 'ledger audit rewritten'; exception when insufficient_privilege then null; end;
  begin delete from ledger.points_transfers; raise exception 'transfers deleted'; exception when insufficient_privilege then null; end;
  begin update ledger.subscription_events set kind = 'started'; raise exception 'subscription history rewritten'; exception when insufficient_privilege then null; end;
  begin update ledger.stars_payments set stars = 1; raise exception 'payment amount rewritten'; exception when insufficient_privilege then null; end;
  begin update ledger.invoices set stars = 1; raise exception 'invoice amount rewritten'; exception when insufficient_privilege then null; end;
  update ledger.stars_payments set status = status where false;  -- allowed column
  begin perform 1 from core.users limit 1; raise exception 'ledger reads core'; exception when insufficient_privilege then null; end;
  reset role;

  -- jobs role
  set local role archajon_jobs;
  begin update jobs.job_events set kind = 'done'; raise exception 'job history rewritten'; exception when insufficient_privilege then null; end;
  begin perform 1 from ledger.entries limit 1; raise exception 'jobs reads ledger'; exception when insufficient_privilege then null; end;
  reset role;

  -- bot role: reaches producer outboxes only through the functions, never the tables
  set local role archajon_bot;
  perform count(*) from core.outbox_claim('bot-role-test', 1);
  perform count(*) from ledger.outbox_claim('bot-role-test', 1);
  perform count(*) from jobs.outbox_claim('bot-role-test', 1);
  begin perform 1 from core.outbox limit 1; raise exception 'bot reads core.outbox directly'; exception when insufficient_privilege then null; end;
  begin perform 1 from ledger.outbox limit 1; raise exception 'bot reads ledger.outbox directly'; exception when insufficient_privilege then null; end;
  begin perform 1 from core.users limit 1; raise exception 'bot reads core.users'; exception when insufficient_privilege then null; end;
  reset role;

  -- analytics role: its own schema only
  set local role archajon_analytics;
  insert into analytics.events(user_hash, name) values (repeat('d',64), 'role.test');
  begin perform 1 from core.users limit 1; raise exception 'analytics reads core'; exception when insufficient_privilege then null; end;
  begin perform 1 from ledger.entries limit 1; raise exception 'analytics reads ledger'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'V2 ROLE TESTS PASS';
end $$;
