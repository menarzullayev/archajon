do $$
declare jid uuid; r boolean; n bigint;
begin
  insert into jobs.jobs(user_id, kind, params, idempotency_key) values (1, 'ai_image', '{}', 'v2-j1') returning id into jid;

  -- 31/46 assets: final needs the ledger spend ref, preview must not have one, paths stay relative
  begin insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime) values (jid,'image','final','a/b.png',10,'image/png'); raise exception 'final without ledger_ref';
  exception when check_violation then null; end;
  begin insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime, ledger_ref) values (jid,'image','preview','a/p.png',10,'image/png','spend:1'); raise exception 'preview with ledger_ref';
  exception when check_violation then null; end;
  begin insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime) values (jid,'image','preview','../etc/passwd',10,'image/png'); raise exception 'path traversal';
  exception when check_violation then null; end;
  begin insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime) values (jid,'image','preview','/abs/path.png',10,'image/png'); raise exception 'absolute path';
  exception when check_violation then null; end;
  insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime, expires_at) values (jid,'image','preview','a/p.png',10,'image/png', now() - interval '1 minute');
  insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime, ledger_ref) values (jid,'image','final','a/f.png',10,'image/png','spend:1');

  -- 34 inputs: at most 24 h
  begin insert into jobs.job_inputs(job_id, path, expires_at) values (jid, 'in/selfie.jpg', now() + interval '48 hours'); raise exception 'selfie kept 48h';
  exception when check_violation then null; end;
  insert into jobs.job_inputs(job_id, path, created_at, expires_at) values (jid, 'in/selfie.jpg', now() - interval '25 hours', now() - interval '1 hour');
  assert (select count(*) from jobs.files_to_delete) = 2, 'expired preview and expired selfie are listed';
  perform jobs.mark_file_deleted('input', (select id from jobs.job_inputs limit 1));
  assert (select count(*) from jobs.files_to_delete) = 1, 'marked file leaves the list';
  begin perform jobs.mark_file_deleted('other', gen_random_uuid()); raise exception 'unknown source accepted';
  exception when raise_exception then null; end;

  -- 32 events
  begin insert into jobs.job_events(job_id, kind) values (jid, 'exploded'); raise exception 'bad event kind';
  exception when check_violation then null; end;

  -- 33/59 usage and budgets
  assert jobs.can_spend('openai', 1) = false, 'no budget row = deny';
  insert into jobs.provider_budgets(provider, daily_limit_micro_usd) values ('openai', 100);
  perform jobs.record_usage('openai', 'img', 1, 1, 60);
  perform jobs.record_usage('openai', 'img', 1, 1, 0);
  assert (select requests from jobs.provider_usage where provider = 'openai') = 2, 'usage accumulates';
  assert jobs.can_spend('openai', 40) = true, 'within budget';
  assert jobs.can_spend('openai', 41) = false, 'over budget';
  update jobs.provider_budgets set enabled = false where provider = 'openai';
  assert jobs.can_spend('openai', 1) = false, 'kill switch';

  -- 38 broadcasts need approval; 20 support; 39 rate limit and state
  begin insert into bot.broadcasts(title, texts, status) values ('x', '{"uz":"salom"}', 'running'); raise exception 'running broadcast without approval';
  exception when check_violation then null; end;
  insert into bot.broadcasts(title, texts) values ('ok', '{"uz":"salom"}');
  begin insert into bot.support_tickets(user_id, topic) values (1, 'gossip'); raise exception 'bad topic';
  exception when check_violation then null; end;
  begin insert into bot.user_state(user_id, lang) values (1, 'UZBEK'); raise exception 'bad lang';
  exception when check_violation then null; end;
  assert bot.hit_rate_limit('k1', 60, 2) and bot.hit_rate_limit('k1', 60, 2), 'first two allowed';
  assert not bot.hit_rate_limit('k1', 60, 2), 'third blocked';
  assert bot.hit_rate_limit('k2', 60, 2), 'other key independent';

  -- 35 analytics
  begin insert into analytics.events(user_hash, name) values ('short', 'open'); raise exception 'unhashed user';
  exception when check_violation then null; end;
  begin insert into analytics.events(user_hash, name) values (repeat('a',64), 'Bad Name!'); raise exception 'bad event name';
  exception when check_violation then null; end;
  insert into analytics.events(user_hash, name, at) values (repeat('a',64), 'app.open', now()), (repeat('a',64), 'tree.share', now()), (repeat('b',64), 'app.open', now());
  perform analytics.rollup_day(current_date);
  assert (select value from analytics.daily_aggregates where metric = 'dau' and day = current_date) = 2, 'dau = distinct users';
  assert (select value from analytics.daily_aggregates where metric = 'events' and dim = 'app.open') = 2, 'events by name';

  -- 34 retention
  insert into jobs.job_events(job_id, kind, at) values (jid, 'queued', now() - interval '100 days');
  assert (select deleted from jobs.purge_expired() where item = 'job_events') = 1, 'old job event purged';
  insert into bot.processed_updates(update_id, received_at) values (9001, now() - interval '8 days'), (9002, now());
  assert (select deleted from bot.purge_expired() where item = 'processed_updates') = 1, 'old updates purged';
  insert into analytics.events(user_hash, name, at) values (repeat('c',64), 'old.event', now() - interval '100 days');
  assert (select deleted from analytics.purge_expired() where item = 'events') = 1, 'old analytics purged';
  insert into ledger.payment_events(type, raw, received_at) values ('other', '{"x":1}', now() - interval '200 days');
  perform ledger.purge_expired();
  assert (select raw from ledger.payment_events limit 1) is null, 'old raw webhook blanked';
  assert (select count(*) from ledger.payment_events) = 1, 'row kept for idempotency';

  raise notice 'V2 JOBS/BOT/ANALYTICS TESTS PASS';
end $$;
