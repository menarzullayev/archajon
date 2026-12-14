-- ARCHA.18: jobs, bot, analytics and cross-cutting platform tables. Decisions 20, 31-35, 38-40, 59.

-- ===== jobs =====
alter table jobs.jobs add column provider text;

-- 31 + 46. result files; a FINAL asset must reference the ledger spend that unlocked it, a PREVIEW never does
create table jobs.job_assets (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references jobs.jobs(id) on delete cascade,
  kind        text not null check (kind in ('image','video','audio','text','thumbnail')),
  variant     text not null default 'final' check (variant in ('preview','final')),
  path        text not null check (path !~ '(^/|\.\.|\\)'),
  bytes       bigint not null check (bytes >= 0),
  mime        text not null,
  sha256      text check (sha256 ~ '^[0-9a-f]{64}$'),
  ledger_ref  text,
  expires_at  timestamptz,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  check ((variant = 'final') = (ledger_ref is not null))
);
create index job_assets_job_idx on jobs.job_assets(job_id);
create index job_assets_expiry_idx on jobs.job_assets(expires_at) where deleted_at is null and expires_at is not null;

-- 34. selfie / input files: always expire in 24 h
create table jobs.job_inputs (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references jobs.jobs(id) on delete cascade,
  path        text not null check (path !~ '(^/|\.\.|\\)'),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '24 hours',
  deleted_at  timestamptz,
  check (expires_at <= created_at + interval '24 hours')
);
create index job_inputs_expiry_idx on jobs.job_inputs(expires_at) where deleted_at is null;

-- 32. job events (append-only)
create table jobs.job_events (
  id      bigserial primary key,
  job_id  uuid not null references jobs.jobs(id) on delete cascade,
  kind    text not null check (kind in ('queued','claimed','retry','done','failed','cancelled')),
  attempt integer not null default 0,
  detail  jsonb not null default '{}',
  at      timestamptz not null default now()
);
create index job_events_job_idx on jobs.job_events(job_id, id);

-- 33. provider usage and 59. budgets
create table jobs.provider_usage (
  day             date not null,
  provider        text not null,
  model           text not null default '',
  requests        integer not null default 0 check (requests >= 0),
  units           numeric not null default 0 check (units >= 0),
  cost_micro_usd  bigint not null default 0 check (cost_micro_usd >= 0),
  primary key (day, provider, model)
);
create function jobs.record_usage(p_provider text, p_model text, p_requests integer, p_units numeric, p_cost bigint) returns void
language sql as $$
  insert into jobs.provider_usage(day, provider, model, requests, units, cost_micro_usd)
  values ((now() at time zone 'UTC')::date, p_provider, coalesce(p_model, ''), p_requests, p_units, p_cost)
  on conflict (day, provider, model) do update set requests = jobs.provider_usage.requests + excluded.requests,
    units = jobs.provider_usage.units + excluded.units, cost_micro_usd = jobs.provider_usage.cost_micro_usd + excluded.cost_micro_usd;
$$;
create table jobs.provider_budgets (
  provider               text primary key,
  daily_limit_micro_usd  bigint not null check (daily_limit_micro_usd >= 0),
  enabled                boolean not null default true
);
-- true when the provider is enabled and today's spend plus the planned cost stays within the daily limit
create function jobs.can_spend(p_provider text, p_cost bigint) returns boolean language sql stable as $$
  select coalesce((select b.enabled and (select coalesce(sum(u.cost_micro_usd), 0) from jobs.provider_usage u
                                         where u.provider = p_provider and u.day = (now() at time zone 'UTC')::date) + p_cost <= b.daily_limit_micro_usd
                   from jobs.provider_budgets b where b.provider = p_provider), false);
$$;

-- files whose retention has passed (worker deletes them, then calls mark_file_deleted)
create view jobs.files_to_delete as
  select 'asset'::text as source, id, path from jobs.job_assets where deleted_at is null and expires_at is not null and expires_at <= now()
  union all
  select 'input', id, path from jobs.job_inputs where deleted_at is null and expires_at <= now();
create function jobs.mark_file_deleted(p_source text, p_id uuid) returns void language plpgsql as $$
begin
  if p_source = 'asset' then update jobs.job_assets set deleted_at = now() where id = p_id and deleted_at is null;
  elsif p_source = 'input' then update jobs.job_inputs set deleted_at = now() where id = p_id and deleted_at is null;
  else raise exception 'unknown source %', p_source; end if;
end $$;

-- ===== bot =====
-- 20. support
create table bot.support_tickets (
  id          bigserial primary key,
  user_id     bigint not null,
  topic       text not null check (topic in ('payment','report','question','other')),
  status      text not null default 'open' check (status in ('open','answered','closed')),
  charge_id   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index support_tickets_user_idx on bot.support_tickets(user_id, id desc);
create index support_tickets_open_idx on bot.support_tickets(id) where status <> 'closed';
create table bot.support_messages (
  id         bigserial primary key,
  ticket_id  bigint not null references bot.support_tickets(id) on delete cascade,
  author     text not null check (author in ('user','staff')),
  body       text not null check (char_length(body) between 1 and 2000),
  at         timestamptz not null default now()
);
create index support_messages_ticket_idx on bot.support_messages(ticket_id, id);

-- 38. broadcasts (approval required before anything runs)
create table bot.broadcasts (
  id            bigserial primary key,
  title         text not null check (char_length(title) between 1 and 100),
  texts         jsonb not null check (jsonb_typeof(texts) = 'object'),
  segment       jsonb not null default '{}',
  status        text not null default 'draft' check (status in ('draft','approved','running','done','cancelled')),
  scheduled_at  timestamptz,
  approved_by   bigint,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  check ((status in ('approved','running','done')) = (approved_by is not null))
);
create table bot.broadcast_deliveries (
  broadcast_id  bigint not null references bot.broadcasts(id) on delete cascade,
  user_id       bigint not null,
  status        text not null default 'pending' check (status in ('pending','sent','blocked','failed')),
  sent_at       timestamptz,
  error         text,
  primary key (broadcast_id, user_id)
);
create index broadcast_deliveries_pending_idx on bot.broadcast_deliveries(broadcast_id) where status = 'pending';

-- 39. bot state and persistent rate limits
create table bot.user_state (
  user_id     bigint primary key,
  lang        text check (lang ~ '^[a-z]{2,3}$'),
  step        text check (char_length(step) <= 64),
  data        jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);
create table bot.rate_limit_counters (
  key           text not null check (char_length(key) between 1 and 120),
  window_start  timestamptz not null,
  count         integer not null default 0 check (count >= 0),
  primary key (key, window_start)
);
-- atomic: returns true when the call is allowed (count within max for the current window)
create function bot.hit_rate_limit(p_key text, p_window_seconds integer, p_max integer) returns boolean language plpgsql as $$
declare w timestamptz; c integer;
begin
  w := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into bot.rate_limit_counters(key, window_start, count) values (p_key, w, 1)
    on conflict (key, window_start) do update set count = bot.rate_limit_counters.count + 1
    returning count into c;
  return c <= p_max;
end $$;

-- ===== analytics (new schema, role archajon_analytics) =====
create schema analytics;
create table analytics.events (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  user_hash  text not null check (char_length(user_hash) = 64),
  name       text not null check (name ~ '^[a-z0-9_.]{1,64}$'),
  props      jsonb not null default '{}' check (pg_column_size(props) < 4096)
);
create index analytics_events_at_brin on analytics.events using brin(at);
create index analytics_events_name_idx on analytics.events(name, at);
create table analytics.daily_aggregates (
  day     date not null,
  metric  text not null,
  dim     text not null default '',
  value   bigint not null,
  primary key (day, metric, dim)
);
create function analytics.rollup_day(p_day date) returns integer language plpgsql as $$
declare n integer;
begin
  delete from analytics.daily_aggregates where day = p_day;
  insert into analytics.daily_aggregates(day, metric, dim, value)
    select p_day, 'dau', '', count(distinct user_hash) from analytics.events
     where at >= p_day::timestamptz and at < (p_day + 1)::timestamptz having count(*) > 0
    union all
    select p_day, 'events', name, count(*) from analytics.events
     where at >= p_day::timestamptz and at < (p_day + 1)::timestamptz group by name;
  get diagnostics n = row_count;
  return n;
end $$;

-- ===== 40. outbox consumption through a narrow function interface (consumers never read producer tables) =====
create table core.outbox_deliveries (
  outbox_id     bigint not null references core.outbox(id) on delete cascade,
  consumer      text not null,
  processed_at  timestamptz not null default now(),
  primary key (outbox_id, consumer)
);
create table core.outbox_dead_letters (
  id         bigserial primary key,
  outbox_id  bigint not null references core.outbox(id) on delete cascade,
  consumer   text not null,
  error      text,
  attempts   integer not null default 1,
  failed_at  timestamptz not null default now(),
  unique (outbox_id, consumer)
);
create table ledger.outbox_deliveries (
  outbox_id     bigint not null references ledger.outbox(id) on delete cascade,
  consumer      text not null,
  processed_at  timestamptz not null default now(),
  primary key (outbox_id, consumer)
);
create table ledger.outbox_dead_letters (
  id         bigserial primary key,
  outbox_id  bigint not null references ledger.outbox(id) on delete cascade,
  consumer   text not null,
  error      text,
  attempts   integer not null default 1,
  failed_at  timestamptz not null default now(),
  unique (outbox_id, consumer)
);
create table jobs.outbox_deliveries (
  outbox_id     bigint not null references jobs.outbox(id) on delete cascade,
  consumer      text not null,
  processed_at  timestamptz not null default now(),
  primary key (outbox_id, consumer)
);
create table jobs.outbox_dead_letters (
  id         bigserial primary key,
  outbox_id  bigint not null references jobs.outbox(id) on delete cascade,
  consumer   text not null,
  error      text,
  attempts   integer not null default 1,
  failed_at  timestamptz not null default now(),
  unique (outbox_id, consumer)
);

-- Usage by a consumer, inside ONE transaction: select * from X.outbox_claim('bot', 50); ...handle...; select X.outbox_ack('bot', ids);
-- claim locks rows with SKIP LOCKED so two instances of the same consumer never take the same event.
create function core.outbox_claim(p_consumer text, p_n integer) returns setof core.outbox
language sql security definer set search_path = pg_catalog, core as $$
  select o.* from core.outbox o
   where not exists (select 1 from core.outbox_deliveries d where d.outbox_id = o.id and d.consumer = p_consumer)
     and not exists (select 1 from core.outbox_dead_letters l where l.outbox_id = o.id and l.consumer = p_consumer and l.attempts >= 5)
   order by o.id limit p_n for update of o skip locked;
$$;
create function core.outbox_ack(p_consumer text, p_ids bigint[]) returns integer
language sql security definer set search_path = pg_catalog, core as $$
  with ins as (insert into core.outbox_deliveries(outbox_id, consumer) select unnest(p_ids), p_consumer on conflict do nothing returning 1)
  select count(*)::int from ins;
$$;
create function core.outbox_fail(p_consumer text, p_id bigint, p_error text) returns integer
language sql security definer set search_path = pg_catalog, core as $$
  insert into core.outbox_dead_letters(outbox_id, consumer, error) values (p_id, p_consumer, left(p_error, 500))
  on conflict (outbox_id, consumer) do update set attempts = core.outbox_dead_letters.attempts + 1, error = excluded.error, failed_at = now()
  returning attempts;
$$;
create function ledger.outbox_claim(p_consumer text, p_n integer) returns setof ledger.outbox
language sql security definer set search_path = pg_catalog, ledger as $$
  select o.* from ledger.outbox o
   where not exists (select 1 from ledger.outbox_deliveries d where d.outbox_id = o.id and d.consumer = p_consumer)
     and not exists (select 1 from ledger.outbox_dead_letters l where l.outbox_id = o.id and l.consumer = p_consumer and l.attempts >= 5)
   order by o.id limit p_n for update of o skip locked;
$$;
create function ledger.outbox_ack(p_consumer text, p_ids bigint[]) returns integer
language sql security definer set search_path = pg_catalog, ledger as $$
  with ins as (insert into ledger.outbox_deliveries(outbox_id, consumer) select unnest(p_ids), p_consumer on conflict do nothing returning 1)
  select count(*)::int from ins;
$$;
create function ledger.outbox_fail(p_consumer text, p_id bigint, p_error text) returns integer
language sql security definer set search_path = pg_catalog, ledger as $$
  insert into ledger.outbox_dead_letters(outbox_id, consumer, error) values (p_id, p_consumer, left(p_error, 500))
  on conflict (outbox_id, consumer) do update set attempts = ledger.outbox_dead_letters.attempts + 1, error = excluded.error, failed_at = now()
  returning attempts;
$$;
create function jobs.outbox_claim(p_consumer text, p_n integer) returns setof jobs.outbox
language sql security definer set search_path = pg_catalog, jobs as $$
  select o.* from jobs.outbox o
   where not exists (select 1 from jobs.outbox_deliveries d where d.outbox_id = o.id and d.consumer = p_consumer)
     and not exists (select 1 from jobs.outbox_dead_letters l where l.outbox_id = o.id and l.consumer = p_consumer and l.attempts >= 5)
   order by o.id limit p_n for update of o skip locked;
$$;
create function jobs.outbox_ack(p_consumer text, p_ids bigint[]) returns integer
language sql security definer set search_path = pg_catalog, jobs as $$
  with ins as (insert into jobs.outbox_deliveries(outbox_id, consumer) select unnest(p_ids), p_consumer on conflict do nothing returning 1)
  select count(*)::int from ins;
$$;
create function jobs.outbox_fail(p_consumer text, p_id bigint, p_error text) returns integer
language sql security definer set search_path = pg_catalog, jobs as $$
  insert into jobs.outbox_dead_letters(outbox_id, consumer, error) values (p_id, p_consumer, left(p_error, 500))
  on conflict (outbox_id, consumer) do update set attempts = jobs.outbox_dead_letters.attempts + 1, error = excluded.error, failed_at = now()
  returning attempts;
$$;

-- ===== 34. retention =====
create function core.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  delete from core.idempotency_keys where expires_at < now(); get diagnostics n = row_count; item := 'idempotency_keys'; deleted := n; return next;
  delete from core.user_sessions where expires_at < now() - interval '1 day'; get diagnostics n = row_count; item := 'user_sessions'; deleted := n; return next;
  delete from core.notifications where status in ('sent','cancelled','blocked') and created_at < now() - interval '30 days'; get diagnostics n = row_count; item := 'notifications'; deleted := n; return next;
  delete from core.tree_events where created_at < now() - interval '180 days'; get diagnostics n = row_count; item := 'tree_events'; deleted := n; return next;
  delete from core.outbox o where o.processed_at is not null and o.created_at < now() - interval '30 days'; get diagnostics n = row_count; item := 'outbox'; deleted := n; return next;
end $$;
create function ledger.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  -- raw webhook bodies may contain personal data: blank them after 180 days, keep the row for idempotency
  update ledger.payment_events set raw = null where raw is not null and received_at < now() - interval '180 days'; get diagnostics n = row_count; item := 'payment_events_raw'; deleted := n; return next;
  update ledger.invoices set status = 'expired' where status = 'created' and expires_at is not null and expires_at < now(); get diagnostics n = row_count; item := 'invoices_expired'; deleted := n; return next;
  -- entries, stars_payments, subscription_events and audit_log are NEVER purged
end $$;
create function jobs.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  delete from jobs.job_events where at < now() - interval '90 days'; get diagnostics n = row_count; item := 'job_events'; deleted := n; return next;
  delete from jobs.jobs where state in ('done','failed') and finished_at < now() - interval '180 days'
    and not exists (select 1 from jobs.job_assets a where a.job_id = jobs.jobs.id and a.deleted_at is null);
  get diagnostics n = row_count; item := 'jobs'; deleted := n; return next;
end $$;
create function bot.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  delete from bot.processed_updates where received_at < now() - interval '7 days'; get diagnostics n = row_count; item := 'processed_updates'; deleted := n; return next;
  delete from bot.rate_limit_counters where window_start < now() - interval '1 day'; get diagnostics n = row_count; item := 'rate_limit_counters'; deleted := n; return next;
end $$;
create function analytics.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  delete from analytics.events where at < now() - interval '90 days'; get diagnostics n = row_count; item := 'events'; deleted := n; return next;
end $$;

-- ===== 57. migration journal =====
create table if not exists public.schema_migrations (
  version     text primary key,
  checksum    text not null,
  applied_at  timestamptz not null default now()
);
