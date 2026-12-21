-- 0075 broadcast engine (B4 item 6). One entry point: extras.broadcast (owner, two confirmations, 1 a day) calls
-- core.broadcast_create_approved, which writes the history row (core.admin_broadcasts) and an approved bot.broadcasts row.
-- core.broadcast_tick() (every minute, worker) delivers approved broadcasts in batches through core.enqueue_notification,
-- so quiet hours, the 3-a-day rule, /stop and notify_all apply. The batch, its deliveries and the cursor commit in one
-- transaction, and the dedupe key 'bc:<id>' per person makes a second send impossible even after a crash or restart.
-- The old one-statement fan-out, core.admin_run_broadcast (0026), is no longer called; it is kept, not dropped.

-- the broadcast row: link to the history row, who created it, the batch cursor, how many people were planned, cancel/finish times
alter table bot.broadcasts
  add column admin_broadcast_id bigint unique references core.admin_broadcasts(id),
  add column created_by         bigint,
  add column cursor_user_id     bigint not null default 0 check (cursor_user_id >= 0),
  add column planned            integer not null default 0 check (planned >= 0),
  add column cancelled_at       timestamptz,
  add column finished_at        timestamptz;
-- 0009 allowed a cancelled broadcast only without an approver; a cancelled run keeps the approver it had
alter table bot.broadcasts drop constraint if exists broadcasts_check;
alter table bot.broadcasts add constraint broadcasts_approval_check check (
  (status = 'draft' and approved_by is null)
  or status = 'cancelled'
  or (status in ('approved', 'running', 'done') and approved_by is not null));

-- a delivery knows its notification; the state moves pending -> sent / blocked / failed when the notifier has finished it
alter table bot.broadcast_deliveries add column notification_id bigint;
create index broadcast_deliveries_notification_idx on bot.broadcast_deliveries(notification_id) where notification_id is not null;

-- ===== create: draft, then approved in the same call; p_owner is the owner who confirmed the second time =====
create function core.broadcast_create_approved(p_owner bigint, p_text text, p_lang text default null)
returns table(broadcast_id bigint, admin_broadcast_id bigint)
language plpgsql security definer set search_path = pg_catalog, core, bot as $$
declare v_admin bigint; v_bc bigint;
begin
  if p_text is null or char_length(p_text) not between 1 and 1000 then raise exception 'AJ_BAD_BROADCAST_TEXT' using errcode = 'AJ022'; end if;
  if p_lang is not null and p_lang !~ '^[a-z]{2,3}$' then raise exception 'AJ_BAD_BROADCAST_TEXT' using errcode = 'AJ022'; end if;
  insert into core.admin_broadcasts(created_by, text, lang) values (p_owner, p_text, p_lang) returning id into v_admin;
  insert into bot.broadcasts(title, texts, segment, created_by, admin_broadcast_id)
    values (left(p_text, 100), jsonb_build_object(coalesce(p_lang, 'any'), p_text),
            case when p_lang is null then '{}'::jsonb else jsonb_build_object('lang', p_lang) end, p_owner, v_admin)
    returning id into v_bc;
  update bot.broadcasts set status = 'approved', approved_by = p_owner, approved_at = now(), scheduled_at = now() where id = v_bc;
  return query select v_bc, v_admin;
end $$;

-- ===== tick: one pass over the approved and running broadcasts that are due =====
-- 1. deliveries whose notification has finished take the notifier's result
-- 2. the next p_batch real, active, not banned people after the cursor get a notification and a delivery
-- 3. nobody left and nothing pending: the broadcast is done and the history row gets the audience
-- Pacing: the notifications of one batch leave 20 a second (send_after), well under Telegram's limit.
create function core.broadcast_tick(p_batch integer default 500) returns integer
language plpgsql security definer set search_path = pg_catalog, core, bot as $$
declare b bot.broadcasts; r record; v_text text; v_new bigint; v_notif bigint; v_last bigint; cnt integer; k integer; total integer := 0;
begin
  for b in select * from bot.broadcasts where status in ('approved', 'running') and scheduled_at <= now() order by id for update skip locked loop
    if b.status = 'approved' then update bot.broadcasts set status = 'running' where id = b.id; end if;
    update bot.broadcast_deliveries d set status = case when n.status = 'sent' then 'sent' when n.status = 'blocked' then 'blocked' else 'failed' end,
           sent_at = n.sent_at, error = coalesce(n.error, case when n.status = 'cancelled' then 'cancelled' end)
      from core.notifications n
     where d.broadcast_id = b.id and d.status = 'pending' and d.notification_id = n.id and n.status in ('sent', 'blocked', 'failed', 'cancelled');

    cnt := 0; k := 0; v_last := b.cursor_user_id;
    for r in
      select u.id, coalesce(us.language, u.language_code, 'uz') as lang, coalesce(us.notify_all, true) as notify
        from core.users u left join core.user_settings us on us.user_id = u.id
       where u.id > b.cursor_user_id and u.id < 9000000000000 and u.deleted_at is null and u.banned_at is null
         and (b.segment ->> 'lang' is null or coalesce(us.language, u.language_code, 'uz') = b.segment ->> 'lang')
       order by u.id limit p_batch
    loop
      cnt := cnt + 1; v_last := r.id;
      v_text := coalesce(b.texts ->> r.lang, b.texts ->> 'any');
      v_new := core.enqueue_notification(r.id, 'broadcast', jsonb_build_object('text', v_text, 'broadcastId', b.id), 'bc:' || b.id::text);
      select id into v_notif from core.notifications where user_id = r.id and dedupe_key = 'bc:' || b.id::text;
      insert into bot.broadcast_deliveries(broadcast_id, user_id, status, notification_id, error)
        values (b.id, r.id, case when v_notif is null then 'blocked' else 'pending' end, v_notif,
                case when v_notif is null then 'notifications off' end)
        on conflict (broadcast_id, user_id) do nothing;
      if v_new is not null then
        k := k + 1;
        update core.notifications set send_after = now() + make_interval(secs => (k / 20.0)::double precision) where id = v_new;
      end if;
    end loop;

    if cnt > 0 then
      update bot.broadcasts set cursor_user_id = v_last, planned = planned + cnt where id = b.id;
      total := total + cnt;
    elsif not exists (select 1 from bot.broadcast_deliveries where broadcast_id = b.id and status = 'pending') then
      update bot.broadcasts set status = 'done', finished_at = now() where id = b.id;
      update core.admin_broadcasts set audience = (select planned from bot.broadcasts where id = b.id) where id = b.admin_broadcast_id;
    end if;
  end loop;
  return total;
end $$;

-- ===== cancel: the people who have not got it yet get no message; the ones already sent keep theirs =====
create function core.broadcast_cancel(p_id bigint, p_owner bigint) returns integer
language plpgsql security definer set search_path = pg_catalog, core, bot as $$
declare b bot.broadcasts; n integer;
begin
  select * into b from bot.broadcasts where id = p_id for update;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ013'; end if;
  if b.status not in ('draft', 'approved', 'running') then raise exception 'AJ_BAD_BROADCAST_STATE' using errcode = 'AJ023'; end if;
  update core.notifications set status = 'cancelled'
   where status = 'pending' and id in (select notification_id from bot.broadcast_deliveries where broadcast_id = p_id and status = 'pending' and notification_id is not null);
  get diagnostics n = row_count;
  update bot.broadcast_deliveries set status = 'failed', error = 'cancelled' where broadcast_id = p_id and status = 'pending';
  update bot.broadcasts set status = 'cancelled', cancelled_at = now() where id = p_id;
  return n;
end $$;

revoke all on function core.broadcast_create_approved(bigint, text, text), core.broadcast_tick(integer), core.broadcast_cancel(bigint, bigint) from public;
grant execute on function core.broadcast_create_approved(bigint, text, text), core.broadcast_tick(integer), core.broadcast_cancel(bigint, bigint) to archajon_core;
