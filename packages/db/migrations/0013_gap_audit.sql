-- 0013 ARCHA.20: gaps found by auditing the schema against the 147-item backend checklist.
-- Soft delete, upload safety, moderation + appeals, field-encryption columns, month partitions + config-driven
-- retention, DB-backed schedules, trace ids. RLS is intentionally NOT used (decision 2): isolation is by schema + role.
-- Error codes: AJ014 soft-delete/restore, AJ015 moderation/appeal, AJ016 schedules, AJ017 scan status.

-- ===== month partition helper (generic; service roles only reach it through the definer wrappers below) =====
create function public.ensure_month_partitions(p_parent regclass, p_from date, p_to date) returns integer
language plpgsql as $$
declare
  sch text; rel text; def text; m date; made integer := 0; lo timestamptz; hi timestamptz; part text; parked boolean;
begin
  select n.nspname, c.relname into sch, rel from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = p_parent;
  def := rel || '_default';
  if to_regclass(format('%I.%I', sch, def)) is null then
    execute format('create table %I.%I partition of %s default', sch, def, p_parent);
  end if;
  m := date_trunc('month', p_from)::date;
  while m <= date_trunc('month', p_to)::date loop
    part := rel || '_' || to_char(m, 'YYYY_MM');
    if to_regclass(format('%I.%I', sch, part)) is null then
      lo := (to_char(m, 'YYYY-MM-DD') || ' 00:00:00+00')::timestamptz;
      hi := (to_char((m + interval '1 month')::date, 'YYYY-MM-DD') || ' 00:00:00+00')::timestamptz;
      -- rows parked in the default partition for this month must move first, or creating the partition would fail
      execute format('select exists (select 1 from %I.%I where at >= %L and at < %L)', sch, def, lo, hi) into parked;
      if parked then
        execute format('alter table %s detach partition %I.%I', p_parent, sch, def);
        execute format('create table %I.%I partition of %s for values from (%L) to (%L)', sch, part, p_parent, lo, hi);
        execute format('insert into %s select * from %I.%I where at >= %L and at < %L', p_parent, sch, def, lo, hi);
        execute format('delete from %I.%I where at >= %L and at < %L', sch, def, lo, hi);
        execute format('alter table %s attach partition %I.%I default', p_parent, sch, def);
      else
        execute format('create table %I.%I partition of %s for values from (%L) to (%L)', sch, part, p_parent, lo, hi);
      end if;
      made := made + 1;
    end if;
    m := (m + interval '1 month')::date;
  end loop;
  return made;
end $$;
revoke all on function public.ensure_month_partitions(regclass, date, date) from public;

-- ===== 3/11. core.audit_log: monthly partitions + trace_id (rows are never deleted; old months can be detached) =====
alter table core.audit_log rename to audit_log_old;
alter index core.audit_log_pkey rename to audit_log_old_pkey;
create table core.audit_log (
  id           bigint not null default nextval('core.audit_log_id_seq'),
  at           timestamptz not null default now(),
  actor_id     bigint,
  action       text not null check (char_length(action) between 2 and 64),
  target_kind  text,
  target_id    text,
  details      jsonb not null default '{}',
  trace_id     text check (trace_id is null or char_length(trace_id) between 8 and 64),
  primary key (id, at)
) partition by range (at);
alter sequence core.audit_log_id_seq owned by core.audit_log.id;
-- partitions are tables of their own: the append-only rule must be applied to each one, not just the parent
create function core.ensure_audit_partitions(p_back integer default 1, p_ahead integer default 3) returns integer
language plpgsql security definer set search_path = pg_catalog, core, public as $$
declare n integer; r record;
begin
  n := public.ensure_month_partitions('core.audit_log', (current_date - make_interval(months => p_back))::date, (current_date + make_interval(months => p_ahead))::date);
  for r in select i.inhrelid::regclass as part from pg_inherits i where i.inhparent = 'core.audit_log'::regclass loop
    execute format('revoke update, delete on %s from archajon_core', r.part);
  end loop;
  return n;
end $$;
select public.ensure_month_partitions('core.audit_log', greatest(coalesce((select min(at)::date from core.audit_log_old), current_date), (current_date - interval '24 months')::date), (current_date + interval '3 months')::date);
insert into core.audit_log(id, at, actor_id, action, target_kind, target_id, details) select id, at, actor_id, action, target_kind, target_id, details from core.audit_log_old;
drop table core.audit_log_old;
create index core_audit_target_idx on core.audit_log(target_kind, target_id, id desc);
revoke update, delete on core.audit_log from archajon_core;
select core.ensure_audit_partitions(0, 0);

-- ===== 3. analytics.events: monthly partitions; whole old months are dropped, not row-deleted =====
alter table analytics.events rename to events_old;
alter index analytics.events_pkey rename to events_old_pkey;
create table analytics.events (
  id         bigint not null default nextval('analytics.events_id_seq'),
  at         timestamptz not null default now(),
  user_hash  text not null check (char_length(user_hash) = 64),
  name       text not null check (name ~ '^[a-z0-9_.]{1,64}$'),
  props      jsonb not null default '{}' check (pg_column_size(props) < 4096),
  primary key (id, at)
) partition by range (at);
alter sequence analytics.events_id_seq owned by analytics.events.id;
select public.ensure_month_partitions('analytics.events', greatest(coalesce((select min(at)::date from analytics.events_old), current_date), (current_date - interval '24 months')::date), (current_date + interval '3 months')::date);
insert into analytics.events(id, at, user_hash, name, props) select id, at, user_hash, name, props from analytics.events_old;
drop table analytics.events_old;
create index analytics_events_at_brin on analytics.events using brin(at);
create index analytics_events_name_idx on analytics.events(name, at);

create function analytics.ensure_event_partitions(p_back integer default 1, p_ahead integer default 3) returns integer
language sql security definer set search_path = pg_catalog, analytics, public as $$
  select public.ensure_month_partitions('analytics.events', (current_date - make_interval(months => p_back))::date, (current_date + make_interval(months => p_ahead))::date);
$$;
-- drops monthly partitions that ended more than p_keep_days ago (a whole month goes in one cheap DDL)
create function analytics.drop_old_event_partitions(p_keep_days integer default 90) returns integer
language plpgsql security definer set search_path = pg_catalog, analytics as $$
declare r record; n integer := 0; month_start date;
begin
  if p_keep_days < 1 then raise exception 'AJ_BAD_RETENTION' using errcode = 'AJ016'; end if;
  for r in select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid join pg_class p on p.oid = i.inhparent
            where p.oid = 'analytics.events'::regclass and c.relname ~ '^events_[0-9]{4}_[0-9]{2}$' loop
    month_start := to_date(substr(r.relname, 8), 'YYYY_MM');
    if (month_start + interval '1 month') < (now() - make_interval(days => p_keep_days)) then
      execute format('drop table analytics.%I', r.relname);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function analytics.ensure_event_partitions(integer, integer), analytics.drop_old_event_partitions(integer),
  core.ensure_audit_partitions(integer, integer) from public;
grant execute on function analytics.ensure_event_partitions(integer, integer), analytics.drop_old_event_partitions(integer) to archajon_analytics;
grant execute on function core.ensure_audit_partitions(integer, integer) to archajon_core;

-- ===== 11. trace ids for correlating a request across services =====
alter table ledger.audit_log add column trace_id text check (trace_id is null or char_length(trace_id) between 8 and 64);
alter table jobs.jobs add column trace_id text check (trace_id is null or char_length(trace_id) between 8 and 64);

-- ===== settings that were hard-coded (decisions 3, 4, 5, 6): all editable without a deploy =====
insert into core.app_config(key, value) values
 ('retention.notifications_days', '30'),
 ('retention.tree_events_days', '180'),
 ('retention.outbox_days', '30'),
 ('retention.sessions_grace_days', '1'),
 ('soft_delete.restore_days', '30'),
 ('soft_delete.moderation_days', '90'),
 ('moderation.appeal_days', '30'),
 ('files.max_upload_bytes', '20000000'),
 ('files.allowed_mime', '["audio/ogg","audio/mpeg","audio/mp4","video/mp4","video/webm","image/jpeg","image/png","image/webp"]');
-- a bad value must never wipe data: anything below 1 day or not a number falls back to the default
create function core.retention_days(p_key text, p_default integer) returns integer language sql stable as $$
  select coalesce((select greatest(1, round((v #>> '{}')::numeric)::int) from (select core.get_config(p_key) as v) s
                    where jsonb_typeof(v) = 'number'), p_default);
$$;

-- ===== 3. retention now reads app_config for the core tables =====
create or replace function core.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  delete from core.idempotency_keys where expires_at < now(); get diagnostics n = row_count; item := 'idempotency_keys'; deleted := n; return next;
  delete from core.user_sessions where expires_at < now() - make_interval(days => core.retention_days('retention.sessions_grace_days', 1)); get diagnostics n = row_count; item := 'user_sessions'; deleted := n; return next;
  delete from core.notifications where status in ('sent','cancelled','blocked') and created_at < now() - make_interval(days => core.retention_days('retention.notifications_days', 30)); get diagnostics n = row_count; item := 'notifications'; deleted := n; return next;
  delete from core.tree_events where created_at < now() - make_interval(days => core.retention_days('retention.tree_events_days', 180)); get diagnostics n = row_count; item := 'tree_events'; deleted := n; return next;
  delete from core.outbox o where o.processed_at is not null and o.created_at < now() - make_interval(days => core.retention_days('retention.outbox_days', 30)); get diagnostics n = row_count; item := 'outbox'; deleted := n; return next;
end $$;

-- ===== 4. soft delete: trees, letters, guesses, letter_media =====
alter table core.trees        add column deleted_at timestamptz, add column removed_by_moderation boolean not null default false;
alter table core.letters      add column deleted_at timestamptz, add column removed_by_moderation boolean not null default false;
alter table core.guesses      add column deleted_at timestamptz, add column removed_by_moderation boolean not null default false;
alter table core.letter_media add column deleted_at timestamptz, add column removed_by_moderation boolean not null default false;
-- a deleted personal tree must not block the user's next one; a deleted guess must not block a new guess
drop index core.trees_one_personal_per_user;
create unique index trees_one_personal_per_user on core.trees(owner_id) where kind = 'personal' and deleted_at is null;
alter table core.guesses drop constraint guesses_tree_id_guesser_id_key;
create unique index guesses_one_per_user on core.guesses(tree_id, guesser_id) where deleted_at is null;
create index trees_deleted_idx on core.trees(deleted_at) where deleted_at is not null;
create index letters_deleted_idx on core.letters(deleted_at) where deleted_at is not null;
create index guesses_deleted_idx on core.guesses(deleted_at) where deleted_at is not null;
create index letter_media_deleted_idx on core.letter_media(deleted_at) where deleted_at is not null;

-- the one place that decides whether a letter can be read: not deleted, tree not deleted, date passed or paid
create or replace function core.letter_is_open(p_letter bigint) returns boolean language sql stable as $$
  select exists (select 1 from core.letters l join core.trees t on t.id = l.tree_id
                  where l.id = p_letter and l.deleted_at is null and t.deleted_at is null
                    and (l.opens_at <= now() or exists (select 1 from core.letter_unlocks u where u.letter_id = l.id)));
$$;

-- who may delete/restore: the owner of the row, or the tree owner for content on their tree; staff via moderation
create function core.soft_delete_scope(p_kind text) returns table(tbl text, id_type text, auth text) language sql immutable as $$
  select v.tbl, v.id_type, v.auth from (values
    ('tree',   'core.trees',        'uuid',   'x.owner_id = $2'),
    ('letter', 'core.letters',      'bigint', 'x.author_id = $2 or exists (select 1 from core.trees t where t.id = x.tree_id and t.owner_id = $2)'),
    ('guess',  'core.guesses',      'bigint', 'x.guesser_id = $2 or exists (select 1 from core.trees t where t.id = x.tree_id and t.owner_id = $2)'),
    ('media',  'core.letter_media', 'bigint', 'exists (select 1 from core.letters l join core.trees t on t.id = l.tree_id where l.id = x.letter_id and (l.author_id = $2 or t.owner_id = $2))')
  ) v(kind, tbl, id_type, auth) where v.kind = p_kind;
$$;
create function core.soft_delete(p_kind text, p_id text, p_actor bigint, p_moderation boolean default false) returns boolean
language plpgsql as $$
declare s record; allowed boolean; n integer;
begin
  select * into s from core.soft_delete_scope(p_kind);
  if not found then raise exception 'AJ_BAD_KIND: %', p_kind using errcode = 'AJ014'; end if;
  execute format('select (%s) from %s x where x.id = $1::%s', s.auth, s.tbl, s.id_type) into allowed using p_id, p_actor;
  if allowed is null then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ014'; end if;   -- EXECUTE does not set FOUND
  if not (allowed or p_moderation) then raise exception 'AJ_FORBIDDEN' using errcode = 'AJ014'; end if;
  execute format('update %s x set deleted_at = now(), removed_by_moderation = %L where x.id = $1::%s and x.deleted_at is null', s.tbl, p_moderation, s.id_type) using p_id;
  get diagnostics n = row_count;
  if n = 1 then
    insert into core.audit_log(actor_id, action, target_kind, target_id) values (p_actor, 'soft_delete', p_kind, p_id);
  end if;
  return n = 1;   -- false = it was already deleted (idempotent)
end $$;
create function core.restore_deleted(p_kind text, p_id text, p_actor bigint, p_staff boolean default false) returns boolean
language plpgsql as $$
declare s record; allowed boolean; del_at timestamptz; by_mod boolean; n integer;
begin
  select * into s from core.soft_delete_scope(p_kind);
  if not found then raise exception 'AJ_BAD_KIND: %', p_kind using errcode = 'AJ014'; end if;
  execute format('select (%s), x.deleted_at, x.removed_by_moderation from %s x where x.id = $1::%s', s.auth, s.tbl, s.id_type) into allowed, del_at, by_mod using p_id, p_actor;
  if allowed is null then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ014'; end if;   -- EXECUTE does not set FOUND
  if del_at is null then return false; end if;
  if not p_staff then
    if not allowed then raise exception 'AJ_FORBIDDEN' using errcode = 'AJ014'; end if;
    if by_mod then raise exception 'AJ_REMOVED_BY_MODERATION' using errcode = 'AJ014'; end if;
    if del_at < now() - make_interval(days => core.retention_days('soft_delete.restore_days', 30)) then raise exception 'AJ_RESTORE_EXPIRED' using errcode = 'AJ014'; end if;
  end if;
  begin
    execute format('update %s x set deleted_at = null, removed_by_moderation = false where x.id = $1::%s and x.deleted_at is not null', s.tbl, s.id_type) using p_id;
    get diagnostics n = row_count;
  exception when unique_violation then
    raise exception 'AJ_RESTORE_CONFLICT' using errcode = 'AJ014';   -- e.g. the user already created a new personal tree
  end;
  if n = 1 then
    insert into core.audit_log(actor_id, action, target_kind, target_id) values (p_actor, 'restore', p_kind, p_id);
  end if;
  return n = 1;
end $$;
-- hard-deletes rows whose restore window is over; children of a tree go with it (FK cascade)
create function core.purge_soft_deleted() returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint; d_user integer := core.retention_days('soft_delete.restore_days', 30); d_mod integer := core.retention_days('soft_delete.moderation_days', 90);
begin
  delete from core.letter_media where deleted_at < now() - case when removed_by_moderation then d_mod else d_user end * interval '1 day'; get diagnostics n = row_count; item := 'letter_media'; deleted := n; return next;
  delete from core.letters where deleted_at < now() - case when removed_by_moderation then d_mod else d_user end * interval '1 day'; get diagnostics n = row_count; item := 'letters'; deleted := n; return next;
  delete from core.guesses where deleted_at < now() - case when removed_by_moderation then d_mod else d_user end * interval '1 day'; get diagnostics n = row_count; item := 'guesses'; deleted := n; return next;
  delete from core.trees where deleted_at < now() - case when removed_by_moderation then d_mod else d_user end * interval '1 day'; get diagnostics n = row_count; item := 'trees'; deleted := n; return next;
end $$;

-- ===== 5. uploads: size, type, hash and scan state =====
alter table core.letter_media
  add column mime text check (mime is null or mime ~ '^[a-z]+/[a-z0-9.+-]{1,60}$'),
  add column sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  add column scan_status text not null default 'pending' check (scan_status in ('pending','clean','blocked')),
  add column scanned_at timestamptz,
  add column scan_note text check (scan_note is null or char_length(scan_note) <= 200),
  add constraint letter_media_scan_time check ((scan_status = 'pending') = (scanned_at is null));
create index letter_media_sha_idx on core.letter_media(sha256) where sha256 is not null;
alter table jobs.job_inputs
  add column bytes bigint check (bytes is null or bytes between 1 and 100000000),
  add column mime text check (mime is null or mime ~ '^[a-z]+/[a-z0-9.+-]{1,60}$'),
  add column sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  add column scan_status text not null default 'pending' check (scan_status in ('pending','clean','blocked')),
  add column scanned_at timestamptz,
  add constraint job_inputs_scan_time check ((scan_status = 'pending') = (scanned_at is null));
-- scan states only move forward: pending -> clean | blocked, clean -> blocked; blocked is final
create function core.scan_status_guard() returns trigger language plpgsql as $$
begin
  if old.scan_status = new.scan_status then return new; end if;
  if old.scan_status = 'blocked' or new.scan_status = 'pending' then
    raise exception 'AJ_SCAN_REGRESSION: % -> %', old.scan_status, new.scan_status using errcode = 'AJ017';
  end if;
  return new;
end $$;
create trigger letter_media_scan_guard before update of scan_status on core.letter_media for each row execute function core.scan_status_guard();
create function jobs.scan_status_guard() returns trigger language plpgsql as $$
begin
  if old.scan_status = new.scan_status then return new; end if;
  if old.scan_status = 'blocked' or new.scan_status = 'pending' then
    raise exception 'AJ_SCAN_REGRESSION: % -> %', old.scan_status, new.scan_status using errcode = 'AJ017';
  end if;
  return new;
end $$;
create trigger job_inputs_scan_guard before update of scan_status on jobs.job_inputs for each row execute function jobs.scan_status_guard();
create function core.mark_media_scanned(p_media bigint, p_status text, p_note text default null) returns boolean language plpgsql as $$
begin
  if p_status not in ('clean','blocked') then raise exception 'AJ_BAD_SCAN_STATUS' using errcode = 'AJ017'; end if;
  update core.letter_media set scan_status = p_status, scanned_at = now(), scan_note = left(p_note, 200) where id = p_media and scan_status = 'pending';
  return found;
end $$;
-- upload pre-check: a file whose hash was already blocked is refused before it is stored
create function core.is_blocked_hash(p_sha256 text) returns boolean language sql stable as $$
  select exists (select 1 from core.letter_media where sha256 = p_sha256 and scan_status = 'blocked');
$$;
-- only readable media: clean, not deleted, letter and tree alive
create view core.letter_media_ready as
  select m.* from core.letter_media m join core.letters l on l.id = m.letter_id join core.trees t on t.id = l.tree_id
   where m.scan_status = 'clean' and m.deleted_at is null and l.deleted_at is null and t.deleted_at is null;

-- ===== 6. moderation: every decision is an immutable row; users can appeal =====
create table core.moderation_actions (
  id               bigserial primary key,
  kind             text not null check (kind in ('warn','hide','remove','restore','ban','unban','dismiss')),
  target_kind      text not null check (target_kind in ('user','letter','tree','secret')),
  target_id        text not null check (char_length(target_id) between 1 and 64),
  subject_user_id  bigint references core.users(id),
  actor_id         bigint not null references core.users(id),
  reason           text not null check (char_length(reason) between 3 and 300),
  report_id        bigint references core.user_reports(id),
  expires_at       timestamptz,
  trace_id         text check (trace_id is null or char_length(trace_id) between 8 and 64),
  created_at       timestamptz not null default now()
);
create index moderation_actions_subject_idx on core.moderation_actions(subject_user_id, id desc);
create index moderation_actions_target_idx on core.moderation_actions(target_kind, target_id, id desc);
create table core.moderation_appeals (
  id             bigserial primary key,
  action_id      bigint not null unique references core.moderation_actions(id),
  user_id        bigint not null references core.users(id),
  body           text not null check (char_length(body) between 10 and 1000),
  status         text not null default 'open' check (status in ('open','accepted','rejected')),
  decided_by     bigint references core.users(id),
  decided_at     timestamptz,
  decision_note  text check (decision_note is null or char_length(decision_note) <= 500),
  created_at     timestamptz not null default now(),
  check ((status = 'open') = (decided_at is null))
);
create index moderation_appeals_open_idx on core.moderation_appeals(created_at) where status = 'open';
alter table core.user_bans add column action_id bigint references core.moderation_actions(id);
revoke update, delete on core.moderation_actions from archajon_core;
revoke update on core.moderation_appeals from archajon_core;
grant update (status, decided_by, decided_at, decision_note) on core.moderation_appeals to archajon_core;

create function core.record_moderation(p_actor bigint, p_kind text, p_target_kind text, p_target_id text, p_reason text,
                                       p_report bigint default null, p_expires timestamptz default null, p_trace text default null)
returns bigint language plpgsql as $$
declare subj bigint; aid bigint;
begin
  if not exists (select 1 from core.admin_users where user_id = p_actor and role in ('owner','moderator')) then
    raise exception 'AJ_NOT_MODERATOR' using errcode = 'AJ015';
  end if;
  if (p_kind in ('warn','ban','unban') and p_target_kind <> 'user')
     or (p_kind in ('hide','remove','restore') and p_target_kind = 'user')
     or (p_kind = 'dismiss' and p_report is null) then
    raise exception 'AJ_BAD_MODERATION_TARGET' using errcode = 'AJ015';
  end if;
  subj := case p_target_kind
    when 'user'   then (select id from core.users where id = p_target_id::bigint)
    when 'letter' then (select author_id from core.letters where id = p_target_id::bigint)
    when 'tree'   then (select owner_id from core.trees where id = p_target_id::uuid)
    else null end;
  if p_target_kind in ('user','letter','tree') and subj is null then raise exception 'AJ_TARGET_NOT_FOUND' using errcode = 'AJ015'; end if;
  insert into core.moderation_actions(kind, target_kind, target_id, subject_user_id, actor_id, reason, report_id, expires_at, trace_id)
    values (p_kind, p_target_kind, p_target_id, subj, p_actor, p_reason, p_report, p_expires, p_trace) returning id into aid;
  if p_kind = 'ban' then
    insert into core.user_bans(user_id, reason, by_user_id, expires_at, action_id) values (subj, p_reason, p_actor, p_expires, aid);
  elsif p_kind = 'unban' then
    update core.user_bans set lifted_at = now() where user_id = subj and lifted_at is null;
  elsif p_kind in ('hide','remove') then
    if p_target_kind = 'secret' then
      update core.anon_secrets set state = case p_kind when 'hide' then 'hidden' else 'removed' end where id = p_target_id::uuid;
      if not found then raise exception 'AJ_TARGET_NOT_FOUND' using errcode = 'AJ015'; end if;
    else
      perform core.soft_delete(p_target_kind, p_target_id, p_actor, true);
    end if;
  elsif p_kind = 'restore' then
    if p_target_kind = 'secret' then
      update core.anon_secrets set state = 'open' where id = p_target_id::uuid;
      if not found then raise exception 'AJ_TARGET_NOT_FOUND' using errcode = 'AJ015'; end if;
    else
      perform core.restore_deleted(p_target_kind, p_target_id, p_actor, true);
    end if;
  end if;
  if p_report is not null then
    update core.user_reports set status = case when p_kind = 'dismiss' then 'dismissed' else 'resolved' end, resolved_by = p_actor, resolved_at = now()
     where id = p_report and status in ('open','reviewing');
    if not found then raise exception 'AJ_REPORT_NOT_OPEN' using errcode = 'AJ015'; end if;
  end if;
  insert into core.audit_log(actor_id, action, target_kind, target_id, details, trace_id)
    values (p_actor, 'moderation.' || p_kind, p_target_kind, p_target_id, jsonb_build_object('action_id', aid), p_trace);
  return aid;
end $$;

create function core.file_appeal(p_action bigint, p_user bigint, p_body text) returns bigint language plpgsql as $$
declare a core.moderation_actions; aid bigint;
begin
  select * into a from core.moderation_actions where id = p_action;
  if not found or a.subject_user_id is distinct from p_user then raise exception 'AJ_APPEAL_FORBIDDEN' using errcode = 'AJ015'; end if;
  if a.kind not in ('warn','hide','remove','ban') then raise exception 'AJ_APPEAL_NOT_APPEALABLE' using errcode = 'AJ015'; end if;
  if a.created_at < now() - make_interval(days => core.retention_days('moderation.appeal_days', 30)) then raise exception 'AJ_APPEAL_WINDOW_CLOSED' using errcode = 'AJ015'; end if;
  begin
    insert into core.moderation_appeals(action_id, user_id, body) values (p_action, p_user, p_body) returning id into aid;
  exception when unique_violation then raise exception 'AJ_APPEAL_EXISTS' using errcode = 'AJ015';
  end;
  return aid;
end $$;
create function core.decide_appeal(p_appeal bigint, p_admin bigint, p_accept boolean, p_note text default null) returns void language plpgsql as $$
declare ap core.moderation_appeals; a core.moderation_actions;
begin
  if not exists (select 1 from core.admin_users where user_id = p_admin and role in ('owner','moderator')) then
    raise exception 'AJ_NOT_MODERATOR' using errcode = 'AJ015';
  end if;
  select * into ap from core.moderation_appeals where id = p_appeal for update;   -- concurrent decisions queue here
  if not found then raise exception 'AJ_APPEAL_NOT_FOUND' using errcode = 'AJ015'; end if;
  if ap.status <> 'open' then raise exception 'AJ_APPEAL_ALREADY_DECIDED' using errcode = 'AJ015'; end if;
  update core.moderation_appeals set status = case when p_accept then 'accepted' else 'rejected' end, decided_by = p_admin, decided_at = now(), decision_note = p_note where id = p_appeal;
  if p_accept then
    select * into a from core.moderation_actions where id = ap.action_id;
    if a.kind = 'ban' then perform core.record_moderation(p_admin, 'unban', a.target_kind, a.target_id, 'appeal accepted');
    elsif a.kind in ('hide','remove') then perform core.record_moderation(p_admin, 'restore', a.target_kind, a.target_id, 'appeal accepted');
    end if;
  end if;
end $$;

-- ===== 7. field encryption: ciphertext columns (AES-256-GCM is done by the app, packages/shared crypto) =====
-- layout of body_enc: 12-byte nonce | ciphertext | 16-byte tag; key_id says which key of the key ring was used
alter table core.anon_secrets alter column body drop not null;
alter table core.anon_secrets
  add column body_enc bytea check (body_enc is null or octet_length(body_enc) between 29 and 1300),
  add column key_id smallint check (key_id is null or key_id > 0),
  add constraint anon_secrets_body_xor check ((body is not null) <> (body_enc is not null)),
  add constraint anon_secrets_key_present check ((body_enc is null) = (key_id is null));
alter table bot.support_messages alter column body drop not null;
alter table bot.support_messages
  add column body_enc bytea check (body_enc is null or octet_length(body_enc) between 29 and 8100),
  add column key_id smallint check (key_id is null or key_id > 0),
  add constraint support_messages_body_xor check ((body is not null) <> (body_enc is not null)),
  add constraint support_messages_key_present check ((body_enc is null) = (key_id is null));
create or replace function bot.anonymize_user(p_user bigint) returns void language plpgsql as $$
begin
  delete from bot.user_state where user_id = p_user;
  update bot.support_messages m set body = '[deleted]', body_enc = null, key_id = null from bot.support_tickets t where t.id = m.ticket_id and t.user_id = p_user;
  delete from bot.broadcast_deliveries where user_id = p_user and status = 'pending';
end $$;
-- the export carries the ciphertext (base64) and key id; the API decrypts it, the database never sees the key
create or replace function bot.export_user_data(p_user bigint) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'state', (select to_jsonb(s) from bot.user_state s where s.user_id = p_user),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'topic', t.topic, 'status', t.status, 'created_at', t.created_at,
                'messages', (select coalesce(jsonb_agg(jsonb_build_object('author', m.author, 'body', m.body, 'body_enc', encode(m.body_enc, 'base64'), 'key_id', m.key_id, 'at', m.at) order by m.id), '[]') from bot.support_messages m where m.ticket_id = t.id)))
              from bot.support_tickets t where t.user_id = p_user), '[]'));
$$;

-- ===== 9. schedules: due work is claimed in the database, exactly one worker runs each tick =====
create table jobs.schedules (
  name         text primary key check (name ~ '^[a-z0-9_.]{3,80}$'),
  cron         text not null check (cron ~ '^[0-9*/,-]+( [0-9*/,-]+){4}$'),
  timezone     text not null default 'UTC' check (char_length(timezone) between 1 and 64),
  enabled      boolean not null default true,
  next_run_at  timestamptz not null,
  last_run_at  timestamptz,
  last_status  text check (last_status in ('ok','failed')),
  last_error   text check (last_error is null or char_length(last_error) <= 500),
  locked_by    text,
  locked_at    timestamptz,
  run_count    bigint not null default 0,
  fail_count   bigint not null default 0,
  created_at   timestamptz not null default now(),
  check ((locked_by is null) = (locked_at is null))
);
create index schedules_due_idx on jobs.schedules(next_run_at) where enabled;
-- takes one due schedule; a lease that was not renewed for p_lease_seconds is considered dead and can be taken over
create function jobs.claim_schedule(p_worker text, p_lease_seconds integer default 300)
returns table(name text, cron text, timezone text) language plpgsql as $$
declare s_name text;
begin
  select s.name into s_name from jobs.schedules s
   where s.enabled and s.next_run_at <= now() and (s.locked_at is null or s.locked_at < now() - make_interval(secs => p_lease_seconds))
   order by s.next_run_at for update skip locked limit 1;
  if s_name is null then return; end if;
  update jobs.schedules s set locked_by = p_worker, locked_at = now() where s.name = s_name;
  return query select s.name, s.cron, s.timezone from jobs.schedules s where s.name = s_name;
end $$;
-- the worker computes the next tick (it owns the cron parser); the database only refuses nonsense
create function jobs.finish_schedule(p_name text, p_worker text, p_ok boolean, p_error text, p_next timestamptz) returns void language plpgsql as $$
begin
  if p_next <= now() then raise exception 'AJ_NEXT_IN_PAST' using errcode = 'AJ016'; end if;
  update jobs.schedules set locked_by = null, locked_at = null, last_run_at = now(), last_status = case when p_ok then 'ok' else 'failed' end,
         last_error = left(p_error, 500), next_run_at = p_next, run_count = run_count + 1, fail_count = fail_count + (not p_ok)::int
   where name = p_name and locked_by = p_worker;
  if not found then raise exception 'AJ_LEASE_LOST' using errcode = 'AJ016'; end if;
end $$;
insert into jobs.schedules(name, cron, next_run_at) values
  ('core.purge_expired',        '30 3 * * *', now()),
  ('core.purge_soft_deleted',   '45 3 * * *', now()),
  ('core.ensure_audit_partitions', '0 1 * * *', now()),
  ('analytics.ensure_event_partitions', '5 1 * * *', now()),
  ('analytics.drop_old_event_partitions', '15 1 * * *', now()),
  ('analytics.rollup_day',      '15 0 * * *', now()),
  ('analytics.purge_expired',   '30 1 * * *', now()),
  ('jobs.purge_expired',        '40 3 * * *', now()),
  ('bot.purge_expired',         '50 3 * * *', now()),
  ('ledger.purge_expired',      '55 3 * * *', now());
