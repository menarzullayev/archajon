-- 0016 ARCHA.21: user-facing events (notification queue), deletion sweeper, retention for every schema, more partitions,
-- virtual gifts, AI video price, currency rates, backup journal.
-- Error codes: AJ019 notifications.

-- ===== partition helper: any timestamp column (the 0013 version assumed a column called "at") =====
drop function public.ensure_month_partitions(regclass, date, date);
create function public.ensure_month_partitions(p_parent regclass, p_from date, p_to date, p_col text default 'at') returns integer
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
      execute format('select exists (select 1 from %I.%I where %I >= %L and %I < %L)', sch, def, p_col, lo, p_col, hi) into parked;
      if parked then
        execute format('alter table %s detach partition %I.%I', p_parent, sch, def);
        execute format('create table %I.%I partition of %s for values from (%L) to (%L)', sch, part, p_parent, lo, hi);
        execute format('insert into %s select * from %I.%I where %I >= %L and %I < %L', p_parent, sch, def, p_col, lo, p_col, hi);
        execute format('delete from %I.%I where %I >= %L and %I < %L', sch, def, p_col, lo, p_col, hi);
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
revoke all on function public.ensure_month_partitions(regclass, date, date, text) from public;

-- drops whole monthly partitions that ended more than p_keep_days ago, and the rows of the default partition older than that;
-- returns the number of rows that went away. Callers are the per-schema definer wrappers below.
create function public.drop_old_month_partitions(p_parent regclass, p_col text, p_keep_days integer) returns bigint
language plpgsql as $$
declare sch text; rel text; r record; n bigint := 0; k bigint; cutoff timestamptz;
begin
  if p_keep_days < 1 then raise exception 'AJ_BAD_RETENTION' using errcode = 'AJ016'; end if;
  cutoff := now() - make_interval(days => p_keep_days);
  select ns.nspname, c.relname into sch, rel from pg_class c join pg_namespace ns on ns.oid = c.relnamespace where c.oid = p_parent;
  for r in select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid where i.inhparent = p_parent and c.relname ~ ('^' || rel || '_[0-9]{4}_[0-9]{2}$') loop
    if (to_date(substr(r.relname, length(rel) + 2), 'YYYY_MM') + interval '1 month') < cutoff then
      execute format('select count(*) from %I.%I', sch, r.relname) into k;
      execute format('drop table %I.%I', sch, r.relname);
      n := n + k;
    end if;
  end loop;
  execute format('delete from %I.%I where %I < %L', sch, rel || '_default', p_col, cutoff);
  get diagnostics k = row_count;
  return n + k;
end $$;
revoke all on function public.drop_old_month_partitions(regclass, text, integer) from public;

-- ===== core.tree_events: monthly partitions =====
alter table core.tree_events rename to tree_events_old;
alter index core.tree_events_pkey rename to tree_events_old_pkey;
alter index core.tree_events_tree_idx rename to tree_events_old_tree_idx;
create table core.tree_events (
  id          bigint not null default nextval('core.tree_events_id_seq'),
  tree_id     uuid not null references core.trees(id) on delete cascade,
  kind        text not null check (kind in ('guess','level_up','letter','joined','ornament')),
  actor_id    bigint references core.users(id),
  payload     jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  primary key (id, created_at)
) partition by range (created_at);
alter sequence core.tree_events_id_seq owned by core.tree_events.id;
select public.ensure_month_partitions('core.tree_events',
  greatest(coalesce((select min(created_at)::date from core.tree_events_old), current_date), (current_date - interval '24 months')::date),
  (current_date + interval '3 months')::date, 'created_at');
insert into core.tree_events(id, tree_id, kind, actor_id, payload, created_at) select id, tree_id, kind, actor_id, payload, created_at from core.tree_events_old;
drop table core.tree_events_old;
create index tree_events_tree_idx on core.tree_events(tree_id, id desc);

create function core.drop_old_tree_event_partitions(p_keep_days integer default 180) returns bigint
language sql security definer set search_path = pg_catalog, core, public as $$
  select public.drop_old_month_partitions('core.tree_events', 'created_at', p_keep_days);
$$;
create or replace function core.ensure_audit_partitions(p_back integer default 1, p_ahead integer default 3) returns integer
language plpgsql security definer set search_path = pg_catalog, core, public as $$
declare n integer; r record; a date := (current_date - make_interval(months => p_back))::date; b date := (current_date + make_interval(months => p_ahead))::date;
begin
  n := public.ensure_month_partitions('core.audit_log', a, b) + public.ensure_month_partitions('core.tree_events', a, b, 'created_at');
  for r in select i.inhrelid::regclass as part from pg_inherits i where i.inhparent = 'core.audit_log'::regclass loop
    execute format('revoke update, delete on %s from archajon_core', r.part);
  end loop;
  return n;
end $$;

-- ===== jobs.job_events: monthly partitions. The jobs role may not delete history, so old months go through a definer wrapper =====
alter table jobs.job_events rename to job_events_old;
alter index jobs.job_events_pkey rename to job_events_old_pkey;
alter index jobs.job_events_job_idx rename to job_events_old_job_idx;
create table jobs.job_events (
  id      bigint not null default nextval('jobs.job_events_id_seq'),
  job_id  uuid not null references jobs.jobs(id) on delete cascade,
  kind    text not null check (kind in ('queued','claimed','retry','done','failed','cancelled')),
  attempt integer not null default 0,
  detail  jsonb not null default '{}',
  at      timestamptz not null default now(),
  primary key (id, at)
) partition by range (at);
alter sequence jobs.job_events_id_seq owned by jobs.job_events.id;
select public.ensure_month_partitions('jobs.job_events',
  greatest(coalesce((select min(at)::date from jobs.job_events_old), current_date), (current_date - interval '24 months')::date), (current_date + interval '3 months')::date);
insert into jobs.job_events(id, job_id, kind, attempt, detail, at) select id, job_id, kind, attempt, detail, at from jobs.job_events_old;
drop table jobs.job_events_old;
create index job_events_job_idx on jobs.job_events(job_id, id);
revoke update, delete on jobs.job_events from archajon_jobs;

create function jobs.ensure_job_event_partitions(p_back integer default 1, p_ahead integer default 3) returns integer
language plpgsql security definer set search_path = pg_catalog, jobs, public as $$
declare n integer; r record;
begin
  n := public.ensure_month_partitions('jobs.job_events', (current_date - make_interval(months => p_back))::date, (current_date + make_interval(months => p_ahead))::date);
  for r in select i.inhrelid::regclass as part from pg_inherits i where i.inhparent = 'jobs.job_events'::regclass loop
    execute format('revoke update, delete on %s from archajon_jobs', r.part);
  end loop;
  return n;
end $$;
create function jobs.drop_old_job_event_partitions(p_keep_days integer default 90) returns bigint
language sql security definer set search_path = pg_catalog, jobs, public as $$
  select public.drop_old_month_partitions('jobs.job_events', 'at', p_keep_days);
$$;
select jobs.ensure_job_event_partitions(0, 0);
revoke all on function jobs.ensure_job_event_partitions(integer, integer), jobs.drop_old_job_event_partitions(integer),
  core.drop_old_tree_event_partitions(integer) from public;
grant execute on function jobs.ensure_job_event_partitions(integer, integer), jobs.drop_old_job_event_partitions(integer) to archajon_jobs;
grant execute on function core.drop_old_tree_event_partitions(integer) to archajon_core;

-- ===== retention settings for every schema live in core.app_config; the worker reads them and passes them in =====
insert into core.app_config(key, value) values
 ('retention.jobs_days', '180'), ('retention.job_events_days', '90'), ('retention.bot_updates_days', '7'), ('retention.bot_rate_days', '1'),
 ('retention.ledger_raw_days', '180'), ('retention.analytics_events_days', '90'),
 ('stars.usd_per_star', '0.013'), ('rates.refresh_enabled', 'true');

drop function jobs.purge_expired();
create function jobs.purge_expired(p_events_days integer default 90, p_jobs_days integer default 180) returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  if p_events_days < 1 or p_jobs_days < 1 then raise exception 'AJ_BAD_RETENTION' using errcode = 'AJ016'; end if;
  n := jobs.drop_old_job_event_partitions(p_events_days); item := 'job_events'; deleted := n; return next;
  delete from jobs.jobs where state in ('done','failed') and finished_at < now() - p_jobs_days * interval '1 day'
    and not exists (select 1 from jobs.job_assets a where a.job_id = jobs.jobs.id and a.deleted_at is null);
  get diagnostics n = row_count; item := 'jobs'; deleted := n; return next;
end $$;
drop function bot.purge_expired();
create function bot.purge_expired(p_updates_days integer default 7, p_rate_days integer default 1) returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  if p_updates_days < 1 or p_rate_days < 1 then raise exception 'AJ_BAD_RETENTION' using errcode = 'AJ016'; end if;
  delete from bot.processed_updates where received_at < now() - p_updates_days * interval '1 day'; get diagnostics n = row_count; item := 'processed_updates'; deleted := n; return next;
  delete from bot.rate_limit_counters where window_start < now() - p_rate_days * interval '1 day'; get diagnostics n = row_count; item := 'rate_limit_counters'; deleted := n; return next;
end $$;
drop function ledger.purge_expired();
create function ledger.purge_expired(p_raw_days integer default 180) returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  if p_raw_days < 1 then raise exception 'AJ_BAD_RETENTION' using errcode = 'AJ016'; end if;
  -- raw webhook bodies may contain personal data: blank them, keep the row for idempotency
  update ledger.payment_events set raw = null where raw is not null and received_at < now() - p_raw_days * interval '1 day'; get diagnostics n = row_count; item := 'payment_events_raw'; deleted := n; return next;
  update ledger.invoices set status = 'expired' where status = 'created' and expires_at is not null and expires_at < now(); get diagnostics n = row_count; item := 'invoices_expired'; deleted := n; return next;
  -- entries, stars_payments, subscription_events and audit_log are NEVER purged
end $$;
drop function analytics.purge_expired();
create function analytics.purge_expired(p_events_days integer default 90) returns table(item text, deleted bigint) language plpgsql as $$
declare n bigint;
begin
  if p_events_days < 1 then raise exception 'AJ_BAD_RETENTION' using errcode = 'AJ016'; end if;
  delete from analytics.events where at < now() - p_events_days * interval '1 day'; get diagnostics n = row_count; item := 'events'; deleted := n; return next;
end $$;

-- core.purge_expired: tree_events now also drops whole old months
create or replace function core.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare
  n bigint;
  d_sessions integer := core.retention_days('retention.sessions_grace_days', 1);
  d_notifications integer := core.retention_days('retention.notifications_days', 30);
  d_tree_events integer := core.retention_days('retention.tree_events_days', 180);
  d_outbox integer := core.retention_days('retention.outbox_days', 30);
begin
  delete from core.idempotency_keys where expires_at < now(); get diagnostics n = row_count; item := 'idempotency_keys'; deleted := n; return next;
  delete from core.user_sessions where expires_at < now() - d_sessions * interval '1 day'; get diagnostics n = row_count; item := 'user_sessions'; deleted := n; return next;
  delete from core.notifications where status in ('sent','cancelled','blocked') and created_at < now() - d_notifications * interval '1 day'; get diagnostics n = row_count; item := 'notifications'; deleted := n; return next;
  n := core.drop_old_tree_event_partitions(d_tree_events); item := 'tree_events'; deleted := n; return next;
  delete from core.outbox o where o.processed_at is not null and o.created_at < now() - d_outbox * interval '1 day'; get diagnostics n = row_count; item := 'outbox'; deleted := n; return next;
  delete from core.rate_limit_counters where window_start < now() - interval '1 day'; get diagnostics n = row_count; item := 'rate_limit_counters'; deleted := n; return next;
  delete from core.group_members m where m.verified_at < now() - interval '90 days' or m.user_id in (select u.id from core.users u where u.deleted_at is not null and u.id = m.user_id); get diagnostics n = row_count; item := 'group_members'; deleted := n; return next;
end $$;

-- ===== notifications: one queue, filled by database triggers (events born in SQL) and by consumers (events born in services) =====
create function core.enqueue_notification(p_user bigint, p_kind text, p_payload jsonb default '{}', p_dedupe text default null, p_transactional boolean default false) returns bigint
language plpgsql as $$
declare v_lang text; v_ok boolean := true; v_id bigint;
begin
  select coalesce(us.language, u.language_code, 'uz') into v_lang from core.users u left join core.user_settings us on us.user_id = u.id where u.id = p_user and u.deleted_at is null;
  if not found then return null; end if;
  if not p_transactional and p_kind in ('guess_received', 'gift_received') then
    select coalesce((select us.notify_guess from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  insert into core.notifications(user_id, kind, payload, dedupe_key, transactional)
    values (p_user, p_kind, coalesce(p_payload, '{}') || jsonb_build_object('lang', v_lang), coalesce(p_dedupe, p_kind || ':' || gen_random_uuid()::text), p_transactional)
    on conflict (user_id, dedupe_key) do nothing returning id into v_id;
  return v_id;
end $$;

-- the bot sends; it reaches the queue only through these two functions (it has no table access to core)
create function core.notification_claim(p_n integer default 20) returns table(id bigint, user_id bigint, kind text, payload jsonb)
language sql security definer set search_path = pg_catalog, core as $$
  update core.notifications n set status = 'sending', attempts = n.attempts + 1, send_after = now()
   where n.id in (select x.id from core.notifications x
                   where (x.status = 'pending' and x.send_after <= now()) or (x.status = 'sending' and x.send_after < now() - interval '10 minutes')
                   order by x.send_after, x.id limit p_n for update skip locked)
  returning n.id, n.user_id, n.kind, n.payload;
$$;
create function core.notification_finish(p_id bigint, p_status text, p_error text default null) returns void
language plpgsql security definer set search_path = pg_catalog, core as $$
begin
  if p_status not in ('sent','blocked','failed') then raise exception 'AJ_BAD_NOTIFICATION_STATUS' using errcode = 'AJ019'; end if;
  if p_status = 'sent' then
    update core.notifications set status = 'sent', sent_at = now(), error = null where id = p_id and status = 'sending';
  elsif p_status = 'blocked' then
    update core.notifications set status = 'blocked', error = left(p_error, 300) where id = p_id and status = 'sending';
  else   -- failed: try again later (2, 4, 6 ... minutes), give up after 5 attempts
    update core.notifications set status = case when attempts >= 5 then 'failed' else 'pending' end, error = left(p_error, 300),
           send_after = now() + attempts * interval '2 minutes' where id = p_id and status = 'sending';
  end if;
end $$;
revoke all on function core.notification_claim(integer), core.notification_finish(bigint, text, text) from public;
grant execute on function core.notification_claim(integer), core.notification_finish(bigint, text, text) to archajon_bot;

-- moderation decisions, appeal results and export state reach the person without any service having to remember
create function core.notify_moderation_action() returns trigger language plpgsql as $$
begin
  if new.subject_user_id is not null and new.kind in ('warn','hide','remove','ban','unban','restore') then
    perform core.enqueue_notification(new.subject_user_id, 'moderation_action',
      jsonb_build_object('actionId', new.id, 'kind', new.kind, 'targetKind', new.target_kind, 'appealable', new.kind in ('warn','hide','remove','ban')), 'mod:' || new.id, true);
  end if;
  return new;
end $$;
create trigger moderation_actions_notify after insert on core.moderation_actions for each row execute function core.notify_moderation_action();
create function core.notify_appeal_decided() returns trigger language plpgsql as $$
begin
  if old.status = 'open' and new.status <> 'open' then
    perform core.enqueue_notification(new.user_id, 'moderation_appeal', jsonb_build_object('appealId', new.id, 'actionId', new.action_id, 'accepted', new.status = 'accepted'), 'appeal:' || new.id, true);
  end if;
  return new;
end $$;
create trigger moderation_appeals_notify after update of status on core.moderation_appeals for each row execute function core.notify_appeal_decided();
create function core.notify_export_state() returns trigger language plpgsql as $$
begin
  if new.status = 'ready' and old.status is distinct from 'ready' then
    perform core.enqueue_notification(new.user_id, 'export_ready', jsonb_build_object('exportId', new.id, 'expiresAt', new.expires_at), 'export:' || new.id, true);
  elsif new.status = 'failed' and old.status is distinct from 'failed' then
    perform core.enqueue_notification(new.user_id, 'export_failed', jsonb_build_object('exportId', new.id), 'export-failed:' || new.id, true);
  end if;
  return new;
end $$;
create trigger data_exports_notify after update of status on core.data_exports for each row execute function core.notify_export_state();

-- ===== deletions: the sweeper that actually runs them when the 14 days are over =====
create function core.process_due_deletions(p_limit integer default 20) returns integer language plpgsql as $$
declare r record; n integer := 0;
begin
  for r in select user_id from core.deletion_requests where status = 'grace' and grace_until <= now() order by grace_until limit p_limit for update skip locked loop
    if core.process_deletion(r.user_id) then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ===== X13 virtual gifts: a decoration on the tree, paid in Stars, no payout to anyone (ARCHA.21) =====
insert into ledger.gift_catalog(id, name_uz, name_ru, name_en, stars, sort) values
  ('candy',       'Konfet',        'Конфета',       'Candy',        15, 10),
  ('bell',        'Qo''ng''iroq',  'Колокольчик',   'Bell',         25, 20),
  ('star',        'Yulduz',        'Звезда',        'Star',         50, 30),
  ('snowman',     'Qorbobo',       'Снеговик',      'Snowman',      75, 40),
  ('golden_ball', 'Oltin shar',    'Золотой шар',   'Golden ball', 100, 50),
  ('big_box',     'Katta sovg''a', 'Большой подарок','Big gift',   250, 60);
create table core.tree_gifts (
  id                    uuid primary key,                                  -- = ledger.gift_orders.id
  tree_id               uuid not null references core.trees(id) on delete cascade,
  sender_id             bigint not null,
  gift_id               text not null check (gift_id ~ '^[a-z0-9_]{2,40}$'),
  stars                 integer not null check (stars > 0),
  created_at            timestamptz not null default now(),
  deleted_at            timestamptz,
  removed_by_moderation boolean not null default false
);
create index tree_gifts_tree_idx on core.tree_gifts(tree_id, created_at) where deleted_at is null;
-- idempotent on the ledger order id; returns false when the order was already shown or the tree is gone
create function core.record_gift(p_order uuid, p_tree uuid, p_sender bigint, p_gift text, p_stars integer) returns boolean language plpgsql as $$
declare v_owner bigint;
begin
  select owner_id into v_owner from core.trees where id = p_tree and deleted_at is null;
  if not found then return false; end if;
  if v_owner = p_sender then raise exception 'AJ_GIFT_TO_SELF' using errcode = 'AJ019'; end if;
  insert into core.tree_gifts(id, tree_id, sender_id, gift_id, stars) values (p_order, p_tree, p_sender, p_gift, p_stars) on conflict (id) do nothing;
  if not found then return false; end if;
  insert into core.tree_events(tree_id, kind, actor_id, payload) values (p_tree, 'ornament', null, jsonb_build_object('gift', p_gift));
  perform core.enqueue_notification(v_owner, 'gift_received', jsonb_build_object('treeId', p_tree, 'giftId', p_gift), 'gift:' || p_order::text);
  return true;
end $$;
-- a refunded gift leaves the tree
create function core.remove_gift(p_order uuid) returns boolean language plpgsql as $$
begin
  update core.tree_gifts set deleted_at = now() where id = p_order and deleted_at is null;
  return found;
end $$;
-- ledger side: records the order only when a real, unrefunded Stars payment of the right amount stands behind it (idempotent per charge)
create function ledger.record_gift_order(p_tree uuid, p_sender bigint, p_owner bigint, p_gift text, p_charge text) returns uuid language plpgsql as $$
declare v_pay ledger.stars_payments; v_price integer; v_id uuid;
begin
  select * into v_pay from ledger.stars_payments where telegram_charge_id = p_charge and user_id = p_sender and kind = 'item';
  if not found or v_pay.status <> 'paid' then raise exception 'AJ_GIFT_NO_PAYMENT' using errcode = 'AJ019'; end if;
  select stars into v_price from ledger.gift_catalog where id = p_gift and active;
  if v_price is null or v_price <> v_pay.stars then raise exception 'AJ_GIFT_BAD_PRICE' using errcode = 'AJ019'; end if;
  select id into v_id from ledger.gift_orders where telegram_charge_id = p_charge;
  if found then return v_id; end if;
  insert into ledger.gift_orders(tree_id, sender_id, owner_id, gift_id, stars, telegram_charge_id) values (p_tree, p_sender, p_owner, p_gift, v_pay.stars, p_charge) returning id into v_id;
  insert into ledger.outbox(topic, payload) values ('gift.paid.v1', jsonb_build_object('orderId', v_id, 'treeId', p_tree, 'senderId', p_sender, 'ownerId', p_owner, 'giftId', p_gift, 'stars', v_pay.stars));
  return v_id;
end $$;

-- ===== AI video: priced at 35 points (ARCHA.21): Veo costs about $0.60-0.80 per clip =====
alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image','spend_ai_video',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement','spend_letter_unlock'));
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('ai_video','point_cost',35,null,'2026-12-15+05');

-- ===== currency rates (informational): the worker refreshes them daily from the ECB feed and passes them in =====
create function ledger.set_rates(p_rates jsonb, p_source text) returns integer language plpgsql as $$
declare k text; v numeric; n integer := 0;
begin
  if jsonb_typeof(p_rates) <> 'object' then raise exception 'AJ_BAD_RATES' using errcode = 'AJ019'; end if;
  for k, v in select key, value::numeric from jsonb_each_text(p_rates) loop
    insert into ledger.currency_rates(currency, per_star, source, approximate) values (upper(k), v, left(p_source, 60), true)
      on conflict (currency) do update set per_star = excluded.per_star, source = excluded.source, approximate = true, updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- ===== backup journal: dumps and restore checks write one row each (scripts on the host) =====
create table jobs.backup_runs (
  id       bigserial primary key,
  kind     text not null check (kind in ('dump','verify')),
  ok       boolean not null,
  bytes    bigint check (bytes is null or bytes >= 0),
  seconds  integer check (seconds is null or seconds >= 0),
  detail   text check (detail is null or char_length(detail) <= 500),
  at       timestamptz not null default now()
);
create index backup_runs_at_idx on jobs.backup_runs(kind, at desc);
revoke update, delete on jobs.backup_runs from archajon_jobs;
-- one row per kind: when it last worked, when it last ran, how many failures this week. A monitor reads this (stale or failing = alert).
create view jobs.v_backup_status as
  select kind, max(at) filter (where ok) as last_ok_at, max(at) as last_run_at,
         count(*) filter (where not ok and at > now() - interval '7 days')::int as failures_7d
    from jobs.backup_runs group by kind;

-- ===== API rate limiting: persistent counters (the bot has its own in schema bot) =====
create table core.rate_limit_counters (
  key           text not null check (char_length(key) between 1 and 120),
  window_start  timestamptz not null,
  count         integer not null default 0 check (count >= 0),
  primary key (key, window_start)
);
-- atomic: true while the caller is inside the limit for the current fixed window
create function core.hit_rate_limit(p_key text, p_window_seconds integer, p_max integer) returns boolean language plpgsql as $$
declare w timestamptz; c integer;
begin
  w := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into core.rate_limit_counters(key, window_start, count) values (p_key, w, 1)
    on conflict (key, window_start) do update set count = core.rate_limit_counters.count + 1 returning count into c;
  return c <= p_max;
end $$;

-- ===== statement / lock / idle-in-transaction timeouts per service role (applied at login) =====
alter role archajon_core      set statement_timeout = '15s';
alter role archajon_ledger    set statement_timeout = '10s';
alter role archajon_bot       set statement_timeout = '10s';
alter role archajon_jobs      set statement_timeout = '60s';
alter role archajon_analytics set statement_timeout = '300s';
do $$
declare r text;
begin
  foreach r in array array['archajon_core','archajon_ledger','archajon_bot','archajon_jobs','archajon_analytics'] loop
    execute format('alter role %I set lock_timeout = %L', r, '5s');
    execute format('alter role %I set idle_in_transaction_session_timeout = %L', r, '30s');
  end loop;
end $$;
-- maintenance statements may legitimately run longer than a request
alter function core.refresh_leaderboard() set statement_timeout = '300s';
alter function core.purge_expired() set statement_timeout = '300s';
alter function core.purge_soft_deleted() set statement_timeout = '300s';
alter function core.process_due_deletions(integer) set statement_timeout = '300s';

-- ===== new maintenance schedules (every row has a worker handler) =====
insert into jobs.schedules(name, cron, next_run_at) values
  ('core.process_due_deletions',        '*/10 * * * *', now()),
  ('jobs.ensure_job_event_partitions',  '25 1 * * *',   now()),
  ('ledger.refresh_rates',              '15 6 * * *',   now()),
  ('jobs.sweep_expired_files',          '*/10 * * * *', now());
