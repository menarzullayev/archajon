-- ARCHA.32: first /start experience. Notification master switch (/stop), quiet hours 22:00-08:00, at most 3 value notifications a day,
-- and one definer function through which the services write anonymous funnel events (the API role has no access to schema analytics).

-- ===== /stop: one switch for every non-transactional notification =====
alter table core.user_settings add column notify_all boolean not null default true;
-- ARCHA.32 fixes the quiet window at 22:00-08:00 local time (0011 used 23:00): only the DEFAULT changes, a stored choice stays
alter table core.user_settings alter column quiet_start set default '22:00';

create or replace function core.next_allowed_send(p_user bigint, p_at timestamptz) returns timestamptz language plpgsql stable as $$
declare tz text; qs time; qe time; en boolean; local_t time; local_ts timestamp;
begin
  select u.timezone, coalesce(s.quiet_start, '22:00'), coalesce(s.quiet_end, '08:00'), coalesce(s.quiet_enabled, true)
    into tz, qs, qe, en from core.users u left join core.user_settings s on s.user_id = u.id where u.id = p_user;
  if not found or not en then return p_at; end if;
  local_ts := p_at at time zone tz; local_t := local_ts::time;
  if qs > qe then  -- the window crosses midnight
    if local_t >= qs then return ((local_ts::date + 1) + qe) at time zone tz;
    elsif local_t < qe then return (local_ts::date + qe) at time zone tz; end if;
  else
    if local_t >= qs and local_t < qe then return (local_ts::date + qe) at time zone tz; end if;
  end if;
  return p_at;
end $$;

-- same body as 0016 plus the master switch; transactional kinds (moderation, export, refund ...) ignore it
create or replace function core.enqueue_notification(p_user bigint, p_kind text, p_payload jsonb default '{}', p_dedupe text default null, p_transactional boolean default false) returns bigint
language plpgsql as $$
declare v_lang text; v_ok boolean := true; v_id bigint;
begin
  select coalesce(us.language, u.language_code, 'uz') into v_lang from core.users u left join core.user_settings us on us.user_id = u.id where u.id = p_user and u.deleted_at is null;
  if not found then return null; end if;
  if not p_transactional then
    select coalesce((select us.notify_all from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  if not p_transactional and p_kind in ('guess_received', 'gift_received') then
    select coalesce((select us.notify_guess from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  insert into core.notifications(user_id, kind, payload, dedupe_key, transactional)
    values (p_user, p_kind, coalesce(p_payload, '{}') || jsonb_build_object('lang', v_lang), coalesce(p_dedupe, p_kind || ':' || gen_random_uuid()::text), p_transactional)
    on conflict (user_id, dedupe_key) do nothing returning id into v_id;
  return v_id;
end $$;

-- ===== at most 3 non-transactional notifications per local day: the 4th is moved to the next day (after quiet hours), never dropped =====
create index notifications_user_day_idx on core.notifications(user_id, send_after) where not transactional;
create or replace function core.notifications_quiet() returns trigger language plpgsql as $$
declare tz text; n integer; i integer := 0;
begin
  if new.transactional then return new; end if;
  select coalesce(u.timezone, 'Asia/Tashkent') into tz from core.users u where u.id = new.user_id;
  tz := coalesce(tz, 'Asia/Tashkent');
  new.send_after := core.next_allowed_send(new.user_id, new.send_after);
  perform pg_advisory_xact_lock(hashtextextended('notif-day:' || new.user_id::text, 3));   -- two concurrent inserts cannot both take the 3rd slot
  loop
    select count(*)::int into n from core.notifications x
     where x.user_id = new.user_id and not x.transactional and x.status in ('pending','sending','sent')
       and (x.send_after at time zone tz)::date = (new.send_after at time zone tz)::date;
    exit when n < 3 or i >= 30;
    new.send_after := core.next_allowed_send(new.user_id, ((new.send_after at time zone tz)::date + 1)::timestamp at time zone tz);
    i := i + 1;
  end loop;
  return new;
end $$;

-- the bot cancels (does not send) a queued non-transactional notification when its user pressed /stop after it was queued
create or replace function core.notification_finish(p_id bigint, p_status text, p_error text default null) returns void
language plpgsql security definer set search_path = pg_catalog, core as $$
begin
  if p_status not in ('sent','blocked','failed','cancelled') then raise exception 'AJ_BAD_NOTIFICATION_STATUS' using errcode = 'AJ019'; end if;
  if p_status = 'sent' then
    update core.notifications set status = 'sent', sent_at = now(), error = null where id = p_id and status = 'sending';
  elsif p_status = 'blocked' then
    update core.notifications set status = 'blocked', error = left(p_error, 300) where id = p_id and status = 'sending';
  elsif p_status = 'cancelled' then
    update core.notifications set status = 'cancelled', error = left(p_error, 300) where id = p_id and status = 'sending';
  else   -- failed: try again later (2, 4, 6 ... minutes), give up after 5 attempts
    update core.notifications set status = case when attempts >= 5 then 'failed' else 'pending' end, error = left(p_error, 300),
           send_after = now() + attempts * interval '2 minutes' where id = p_id and status = 'sending';
  end if;
end $$;

-- ===== funnel events: services call this with an already anonymised id (HMAC with ANON_PEPPER), never with a Telegram id =====
create function core.track_event(p_hash text, p_name text, p_props jsonb default '{}') returns void
language plpgsql security definer set search_path = pg_catalog, analytics as $$
begin
  if p_name !~ '^[a-z_]{3,40}\.v[0-9]{1,3}$' then raise exception 'AJ_BAD_EVENT' using errcode = 'AJ019'; end if;
  insert into analytics.events(user_hash, name, props) values (p_hash, p_name, coalesce(p_props, '{}'));
end $$;
revoke all on function core.track_event(text, text, jsonb) from public;
grant execute on function core.track_event(text, text, jsonb) to archajon_core;
