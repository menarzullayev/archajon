-- ARCHA.30 admin tools (A1 API, A2 bot): the `finance` role, two-step confirmations, the immutable view log, session revocation,
-- broadcasts, and read-only windows onto the schemas the API role may not touch (jobs, analytics).

-- ===== roles: finance joins owner, moderator, support, viewer =====
alter table core.admin_users drop constraint admin_users_role_check;
alter table core.admin_users add constraint admin_users_role_check check (role in ('owner','moderator','support','viewer','finance'));

-- ===== "revoke sessions": a token issued at or before this moment is refused (the API checks it on every request) =====
alter table core.users add column sessions_revoked_at timestamptz;

-- ===== view log: who looked at private data, when, why. Append-only by privileges, kept 2 years, read by the owner only (the API enforces that) =====
create table core.admin_view_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  actor_id    bigint not null,
  role        text not null check (role in ('owner','moderator','support','viewer','finance')),
  kind        text not null check (kind in ('user_card','support_ticket','closed_letter','letter_media')),
  target_kind text not null,
  target_id   text not null,
  reason      text not null check (char_length(reason) between 3 and 300),
  trace_id    text check (trace_id is null or char_length(trace_id) between 8 and 64)
);
create index admin_view_log_actor_idx on core.admin_view_log(actor_id, id desc);
create index admin_view_log_at_idx on core.admin_view_log(at);
revoke update, delete on core.admin_view_log from archajon_core;
-- the only way a row ever leaves: after two full years (the worker calls this on a schedule: docs/admin/STATUS.md, open item)
create function core.purge_admin_view_log(p_keep_days integer default 730) returns bigint
language plpgsql security definer set search_path = pg_catalog, core as $$
declare n bigint;
begin
  if p_keep_days < 730 then raise exception 'AJ_RETENTION_TOO_SHORT' using errcode = 'AJ019'; end if;   -- the 2-year rule cannot be shortened by a caller
  delete from core.admin_view_log where at < now() - make_interval(days => p_keep_days);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function core.purge_admin_view_log(integer) from public;
grant execute on function core.purge_admin_view_log(integer) to archajon_core;

-- ===== two-step confirmation: prepared by one person, released once, within 5 minutes =====
create table core.admin_pending (
  token         uuid primary key default gen_random_uuid(),
  actor_id      bigint not null references core.users(id),
  action        text not null check (char_length(action) between 3 and 64),
  params        jsonb not null,
  reason        text check (reason is null or char_length(reason) between 3 and 300),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '5 minutes',
  used_at       timestamptz,
  cancelled_at  timestamptz,
  check (expires_at > created_at)
);
create index admin_pending_expires_idx on core.admin_pending(expires_at);
-- ONE atomic statement decides: right person, not used, not cancelled, not expired. A second call, another person or a late call gets no row.
create function core.admin_consume_pending(p_token uuid, p_actor bigint) returns table(action text, params jsonb, reason text) language sql as $$
  update core.admin_pending p set used_at = now()
   where p.token = p_token and p.actor_id = p_actor and p.used_at is null and p.cancelled_at is null and p.expires_at > now()
  returning p.action, p.params, p.reason;
$$;

-- ===== broadcasts: one row per message, delivered through the ordinary notification queue (quiet hours, 3 a day, /stop all apply) =====
create table core.admin_broadcasts (
  id          bigserial primary key,
  created_by  bigint not null references core.users(id),
  text        text not null check (char_length(text) between 1 and 1000),
  lang        text check (lang is null or lang ~ '^[a-z]{2,3}$'),
  audience    integer not null default 0 check (audience >= 0),
  created_at  timestamptz not null default now()
);
revoke delete on core.admin_broadcasts from archajon_core;
create function core.admin_run_broadcast(p_id bigint) returns integer language plpgsql as $$
declare b core.admin_broadcasts; n integer;
begin
  select * into b from core.admin_broadcasts where id = p_id;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ013'; end if;
  select count(core.enqueue_notification(u.id, 'broadcast', jsonb_build_object('text', b.text, 'broadcastId', b.id), 'bc:' || b.id::text))::int into n
    from core.users u where u.deleted_at is null and u.banned_at is null and (b.lang is null or u.language_code = b.lang);
  update core.admin_broadcasts set audience = n where id = p_id;
  return n;
end $$;
alter function core.admin_run_broadcast(bigint) set statement_timeout = '300s';

-- ===== read-only windows onto jobs and analytics (the API role has no access to those schemas; these definer functions return only what the tools show) =====
create function core.admin_schedules() returns table(name text, cron text, enabled boolean, next_run_at timestamptz, last_run_at timestamptz, last_status text, last_error text, run_count bigint, fail_count bigint)
language sql stable security definer set search_path = pg_catalog, jobs as $$
  select s.name, s.cron, s.enabled, s.next_run_at, s.last_run_at, s.last_status, s.last_error, s.run_count, s.fail_count from jobs.schedules s order by s.name;
$$;
create function core.admin_backup_status() returns table(kind text, last_ok_at timestamptz, last_run_at timestamptz, failures_7d integer)
language sql stable security definer set search_path = pg_catalog, jobs as $$
  select b.kind, b.last_ok_at, b.last_run_at, b.failures_7d from jobs.v_backup_status b order by b.kind;
$$;
create function core.admin_stats(p_from date, p_to date) returns table(day date, metric text, dim text, value bigint)
language sql stable security definer set search_path = pg_catalog, analytics as $$
  select a.day, a.metric, a.dim, a.value from analytics.daily_aggregates a where a.day between p_from and p_to order by a.day, a.metric, a.dim;
$$;
create function core.admin_funnel(p_from timestamptz, p_to timestamptz) returns table(name text, events bigint, people bigint)
language sql stable security definer set search_path = pg_catalog, analytics as $$
  select e.name, count(*), count(distinct e.user_hash) from analytics.events e where e.at >= p_from and e.at < p_to and e.name ~ '\.v[0-9]+$' group by e.name order by e.name;
$$;
revoke all on function core.admin_schedules(), core.admin_backup_status(), core.admin_stats(date, date), core.admin_funnel(timestamptz, timestamptz) from public;
grant execute on function core.admin_schedules(), core.admin_backup_status(), core.admin_stats(date, date), core.admin_funnel(timestamptz, timestamptz) to archajon_core;
