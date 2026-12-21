-- Owner alert incident center (decisions 2/16, 5/16, 6/16, 7/16 of 2026-12-21).
-- One row per problem (fingerprint). Every owner alert in the system goes through ops.incident_report / ops.incident_resolve;
-- only the bot's dispatcher (ops.incident_due + ops.incident_sent) writes to Telegram. Owner actions go through ops.incident_ack.
-- Rules: critical/degraded = one message when it opens, a repeat at most once an hour while it stays open, "tuzaldi" on recovery;
-- info = one message per fingerprint per 6 hours, no repeats and no recovery.

create schema if not exists ops;

create table ops.incidents (
  id bigint generated always as identity primary key,
  fingerprint text not null unique check (length(fingerprint) between 1 and 200),
  severity text not null check (severity in ('critical', 'degraded', 'info')),
  service text not null check (length(service) between 1 and 40),
  title text not null check (length(title) between 1 and 300),
  detail text not null default '' check (length(detail) <= 1000),
  state text not null default 'open' check (state in ('open', 'acknowledged', 'muted', 'resolved')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  event_count integer not null default 1 check (event_count >= 1),
  last_sent_at timestamptz,
  telegram_message_id bigint,
  send_pending boolean not null default false,
  send_attempts integer not null default 0,
  recovery_pending boolean not null default false,
  muted_until timestamptz,
  acked_at timestamptz,
  acked_by bigint,
  updated_at timestamptz not null default now()
);
create index incidents_due_idx on ops.incidents(send_pending, recovery_pending) where send_pending or recovery_pending;
create index incidents_state_idx on ops.incidents(state, last_seen_at desc);

-- the last 20 reports of each incident: what the owner sees under "recent errors" (detail is short and already free of personal data)
create table ops.incident_events (
  id bigint generated always as identity primary key,
  incident_id bigint not null references ops.incidents(id) on delete cascade,
  at timestamptz not null default now(),
  detail text not null check (length(detail) <= 300)
);
create index incident_events_incident_idx on ops.incident_events(incident_id, id desc);

-- report: opens or updates the incident for p_fp; returns its id
create or replace function ops.incident_report(p_fp text, p_severity text, p_service text, p_title text, p_detail text)
returns bigint language plpgsql security definer set search_path = pg_catalog, ops as $$
declare
  r ops.incidents;
  d text := left(coalesce(p_detail, ''), 1000);
begin
  select * into r from ops.incidents where fingerprint = p_fp for update;
  if not found then
    insert into ops.incidents(fingerprint, severity, service, title, detail, state, send_pending, resolved_at)
      values (p_fp, p_severity, p_service, left(p_title, 300), d,
              case when p_severity = 'info' then 'resolved' else 'open' end, true,
              case when p_severity = 'info' then now() end)
      returning * into r;
  elsif p_severity = 'info' then
    -- info: at most one message per fingerprint every 6 hours
    update ops.incidents set severity = 'info', service = p_service, title = left(p_title, 300), detail = d, last_seen_at = now(),
           event_count = event_count + 1, state = 'resolved', resolved_at = coalesce(resolved_at, now()), updated_at = now(),
           send_pending = (last_sent_at is null or last_sent_at <= now() - interval '6 hours')
      where id = r.id returning * into r;
  elsif r.state = 'resolved' then
    -- the problem came back: a new incident, a new message
    update ops.incidents set severity = p_severity, service = p_service, title = left(p_title, 300), detail = d, state = 'open',
           first_seen_at = now(), last_seen_at = now(), resolved_at = null, event_count = 1, last_sent_at = null, send_pending = true,
           recovery_pending = false, muted_until = null, acked_at = null, acked_by = null, send_attempts = 0, updated_at = now()
      where id = r.id returning * into r;
  else
    update ops.incidents set severity = p_severity, service = p_service, title = left(p_title, 300), detail = d, last_seen_at = now(),
           event_count = event_count + 1, updated_at = now(),
           -- open: send only when the last message is older than an hour; muted: nothing until muted_until; acknowledged: quiet
           send_pending = case
             when r.state = 'open' and (r.last_sent_at is null or r.last_sent_at <= now() - interval '1 hour') then true
             when r.state = 'muted' and r.muted_until <= now() then true
             else r.send_pending end,
           state = case when r.state = 'muted' and r.muted_until <= now() then 'open' else r.state end,
           muted_until = case when r.state = 'muted' and r.muted_until <= now() then null else r.muted_until end
      where id = r.id returning * into r;
  end if;
  insert into ops.incident_events(incident_id, detail) values (r.id, left(coalesce(p_detail, ''), 300));
  delete from ops.incident_events where incident_id = r.id
    and id not in (select id from ops.incident_events where incident_id = r.id order by id desc limit 20);
  return r.id;
end $$;

-- resolve: the problem is gone. "tuzaldi" is sent only if the owner was told about it.
create or replace function ops.incident_resolve(p_fp text)
returns boolean language plpgsql security definer set search_path = pg_catalog, ops as $$
declare r ops.incidents;
begin
  select * into r from ops.incidents where fingerprint = p_fp for update;
  if not found or r.state = 'resolved' or r.severity = 'info' then return false; end if;
  update ops.incidents set state = 'resolved', resolved_at = now(), updated_at = now(),
         recovery_pending = r.last_sent_at is not null, send_pending = false, muted_until = null
    where id = r.id;
  return true;
end $$;

-- due: what the dispatcher must send now (opens, hourly repeats, recoveries). Expired mutes come back as open.
create or replace function ops.incident_due(p_limit integer default 20)
returns table(id bigint, kind text, severity text, service text, title text, detail text, event_count integer,
              first_seen_at timestamptz, resolved_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, ops as $$
begin
  update ops.incidents x set state = 'open', muted_until = null, send_pending = true, updated_at = now()
    where x.state = 'muted' and x.muted_until <= now();
  update ops.incidents x set send_pending = true, updated_at = now()
    where x.state = 'open' and x.severity in ('critical', 'degraded') and not x.send_pending
      and (x.last_sent_at is null or x.last_sent_at <= now() - interval '1 hour');
  return query
    select i.id, case when i.recovery_pending then 'recovered' else 'open' end, i.severity, i.service, i.title, i.detail,
           i.event_count, i.first_seen_at, i.resolved_at
      from ops.incidents i
     where (i.send_pending or i.recovery_pending) and i.send_attempts < 10
     order by (i.severity = 'critical') desc, i.id
     limit greatest(p_limit, 1);
end $$;

-- sent: the dispatcher's Telegram message went out
create or replace function ops.incident_sent(p_id bigint, p_kind text, p_message_id bigint)
returns void language plpgsql security definer set search_path = pg_catalog, ops as $$
begin
  if p_kind = 'recovered' then
    update ops.incidents set recovery_pending = false, send_attempts = 0, updated_at = now() where id = p_id;
  else
    update ops.incidents set send_pending = false, last_sent_at = now(), telegram_message_id = p_message_id, send_attempts = 0, updated_at = now()
      where id = p_id;
  end if;
end $$;

-- send failed: the row stays due; after 10 failures it stops (visible in the admin panel)
create or replace function ops.incident_send_failed(p_id bigint)
returns void language sql security definer set search_path = pg_catalog, ops as $$
  update ops.incidents set send_attempts = send_attempts + 1, updated_at = now() where id = p_id;
$$;

-- owner actions from the admin panel (server-authorised): seen, mute for N hours, resolve by hand
create or replace function ops.incident_ack(p_id bigint, p_action text, p_by bigint, p_hours integer default 1)
returns text language plpgsql security definer set search_path = pg_catalog, ops as $$
declare r ops.incidents;
begin
  select * into r from ops.incidents where id = p_id for update;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ025'; end if;
  if r.state = 'resolved' then raise exception 'AJ_BAD_INCIDENT_STATE' using errcode = 'AJ024'; end if;
  if p_action = 'seen' then
    update ops.incidents set state = 'acknowledged', acked_at = now(), acked_by = p_by, updated_at = now() where id = p_id;
    return 'acknowledged';
  elsif p_action = 'mute' then
    if p_hours < 1 or p_hours > 168 then raise exception 'AJ_BAD_INCIDENT_STATE' using errcode = 'AJ024'; end if;
    update ops.incidents set state = 'muted', muted_until = now() + make_interval(hours => p_hours), acked_at = now(), acked_by = p_by,
           send_pending = false, updated_at = now() where id = p_id;
    return 'muted';
  elsif p_action = 'resolve' then
    update ops.incidents set state = 'resolved', resolved_at = now(), recovery_pending = false, send_pending = false, updated_at = now()
      where id = p_id;
    return 'resolved';
  end if;
  raise exception 'AJ_BAD_INCIDENT_STATE' using errcode = 'AJ024';
end $$;

-- read side for the admin panel
create or replace function ops.incident_list(p_state text default null, p_limit integer default 50)
returns table(id bigint, fingerprint text, severity text, service text, title text, state text, event_count integer,
              first_seen_at timestamptz, last_seen_at timestamptz, resolved_at timestamptz, muted_until timestamptz, acked_at timestamptz)
language sql stable security definer set search_path = pg_catalog, ops as $$
  select i.id, i.fingerprint, i.severity, i.service, i.title, i.state, i.event_count, i.first_seen_at, i.last_seen_at,
         i.resolved_at, i.muted_until, i.acked_at
    from ops.incidents i
   where p_state is null or i.state = p_state
   order by (i.state in ('open', 'muted')) desc, i.last_seen_at desc
   limit least(greatest(p_limit, 1), 200);
$$;

create or replace function ops.incident_get(p_id bigint)
returns table(id bigint, fingerprint text, severity text, service text, title text, detail text, state text, event_count integer,
              first_seen_at timestamptz, last_seen_at timestamptz, resolved_at timestamptz, muted_until timestamptz, acked_at timestamptz,
              last_sent_at timestamptz, recent jsonb)
language sql stable security definer set search_path = pg_catalog, ops as $$
  select i.id, i.fingerprint, i.severity, i.service, i.title, i.detail, i.state, i.event_count, i.first_seen_at, i.last_seen_at,
         i.resolved_at, i.muted_until, i.acked_at, i.last_sent_at,
         coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'detail', e.detail) order by e.id desc)
                     from (select * from ops.incident_events where incident_id = i.id order by id desc limit 20) e), '[]'::jsonb)
    from ops.incidents i where i.id = p_id;
$$;

revoke all on schema ops from public;
revoke all on all tables in schema ops from public;
revoke all on function ops.incident_report(text, text, text, text, text), ops.incident_resolve(text), ops.incident_due(integer),
  ops.incident_sent(bigint, text, bigint), ops.incident_send_failed(bigint), ops.incident_ack(bigint, text, bigint, integer),
  ops.incident_list(text, integer), ops.incident_get(bigint) from public;
-- every service that raises an owner alert may report and resolve; only the bot dispatches; only core (admin API) reads and acts
grant usage on schema ops to archajon_core, archajon_bot, archajon_jobs, archajon_ledger;
grant execute on function ops.incident_report(text, text, text, text, text), ops.incident_resolve(text)
  to archajon_core, archajon_bot, archajon_jobs, archajon_ledger;
grant execute on function ops.incident_due(integer), ops.incident_sent(bigint, text, bigint), ops.incident_send_failed(bigint) to archajon_bot;
grant execute on function ops.incident_ack(bigint, text, bigint, integer), ops.incident_list(text, integer), ops.incident_get(bigint) to archajon_core;
