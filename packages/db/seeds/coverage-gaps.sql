-- Coverage gaps (2026-12-21, ARCHA.64 request). Synthetic ids only (users >= 9e12, chats <= -9e12). Nothing is deleted.
-- Every row is parked: no live worker, bot or user acts on it. Re-runnable (on conflict do nothing).
\set ON_ERROR_STOP on
begin;

create temp table seed_u as select id, row_number() over (order by id) as n from core.users where id >= 9000000000000 order by id limit 12;

-- core.app_news: inactive, so nobody sees it in the feed
insert into core.app_news(title, link, active) values ('{"uz": "Seed yangilik", "en": "Seed news"}', null, false);

-- core.admin_pending: used and expired; cannot be executed
insert into core.admin_pending(actor_id, action, params, reason, created_at, expires_at, used_at)
select (select id from seed_u where n = 1), 'seed.coverage', '{}', 'coverage seed', now() - interval '2 days', now() - interval '2 days' + interval '5 minutes', now() - interval '2 days' + interval '1 minute';

-- core.idempotency_keys: expires in 2099
insert into core.idempotency_keys(user_id, key, request_hash, status_code, response, expires_at)
select (select id from seed_u where n = 1), 'seed-coverage-key-1', 'seed', 200, '{}', '2099-01-01';

-- core.daily_activity: a few past days
insert into core.daily_activity(user_id, day, actions)
select (select id from seed_u where n = 2), d, 1 from generate_series(date '2000-01-01', date '2000-01-03', interval '1 day') d
on conflict do nothing;

-- core.data_exports: requested (no worker builds them)
insert into core.data_exports(user_id, status) values ((select id from seed_u where n = 3), 'requested');

-- jobs.job_inputs: pending scan, soft-deleted so the scanner never takes it
insert into jobs.job_inputs(job_id, path, scan_status, scanned_at, deleted_at, created_at, expires_at)
select (select id from jobs.jobs order by created_at limit 1), 'seed/coverage.txt', 'pending', null, now(), now(), now() + interval '24 hours';

-- bot.group_game_rewards: pending but parked at 50 attempts (the sweeper stops at 50)
insert into bot.group_game_rewards(game_id, user_id, day, place, points, status, attempts)
select (select id from bot.group_games where state = 'finished' order by id limit 1), (select id from seed_u where n = 4), date '2099-01-01', 1, 1, 'pending', 50
on conflict do nothing;

-- core.marathons: open, far future day (the closer only takes days already over)
insert into core.marathons(day, timezone, status) values ('2099-01-01', 'Asia/Tashkent', 'open') on conflict do nothing;
-- core.marathon_results: for that future marathon, zero reward and paid (no payout)
insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points, paid_at)
select m.id, (select id from seed_u where n = 5), 1, 0, 0, now() from core.marathons m where m.day = '2099-01-01' and m.timezone = 'Asia/Tashkent'
on conflict do nothing;

-- core.app_config: lang and region scopes under a seed key (no code reads this key)
insert into core.app_config(key, scope, scope_value, value) values
  ('seed.coverage', 'lang', 'uz', '{"v": 1}'),
  ('seed.coverage', 'region', 'seed-region', '{"v": 1}')
on conflict do nothing;

-- ledger.audit_log: two rows, no money
insert into ledger.audit_log(actor_id, action, target_kind, target_id, details)
values (null, 'seed.coverage', 'seed', 'b5-1', '{}'), (null, 'seed.coverage', 'seed', 'b5-2', '{}');

-- ledger.referral_claims: a synthetic newcomer and a synthetic inviter (no payment row)
insert into ledger.referral_claims(new_user_id, referrer_id)
values ((select id from seed_u where n = 6), (select id from seed_u where n = 7))
on conflict do nothing;

-- jobs.provider_budgets + provider_usage: a seed provider that is switched off
insert into jobs.provider_budgets(provider, daily_limit_micro_usd, enabled) values ('seed-provider', 0, false) on conflict do nothing;
insert into jobs.provider_usage(day, provider, model, requests, units, cost_micro_usd) values ('2000-01-01', 'seed-provider', 'seed', 1, 1, 1)
on conflict do nothing;

-- jobs.erased_users: a synthetic id with no account behind it
insert into jobs.erased_users(user_id) values (9000600000099) on conflict do nothing;

-- outbox dead letters and deliveries: real outbox rows, under a consumer name no worker runs
insert into core.outbox_deliveries(outbox_id, consumer) select max(id), 'seed-coverage' from core.outbox on conflict do nothing;
insert into core.outbox_dead_letters(outbox_id, consumer, error, attempts) select max(id), 'seed-coverage', 'seed', 5 from core.outbox on conflict do nothing;
insert into jobs.outbox_dead_letters(outbox_id, consumer, error, attempts) select max(id), 'seed-coverage', 'seed', 5 from jobs.outbox on conflict do nothing;
insert into ledger.outbox_dead_letters(outbox_id, consumer, error, attempts) select max(id), 'seed-coverage', 'seed', 5 from ledger.outbox on conflict do nothing;

commit;
