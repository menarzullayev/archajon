-- 0060 decision 100: bot reminders ("Eslatmalar"). A person whose archa is not finished gets at most ONE reminder per local day:
--   * an unfinished draft reported in the last 30 days (users.draft_answered 1..9), or
--   * a personal tree with fewer guessers than the top level needs (25, levels.diamond in api/domain.ts).
-- It stops after 3 unanswered reminders in a row. "Answered" = the person opened the Mini App after the last reminder
-- (users.last_seen_at > reminder_last_at); the streak then starts again from 0.
-- Skipped: deleted and banned accounts, anyone who muted the reminders or pressed /stop, anyone whose last push the bot could not deliver (blocked, 30 days).
-- Queued as an ordinary (non-transactional) notification: quiet hours (deferred, never dropped), the 3-a-day limit and /stop all apply.
-- Runs hourly from the jobs.schedules table; the worker only calls the function.

alter table core.user_settings
  add column notify_reminders boolean not null default true,
  add column reminder_streak  smallint not null default 0 check (reminder_streak >= 0),
  add column reminder_last_at timestamptz;

-- the same body as 0042 plus the reminders switch (checked when queued)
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
  if not p_transactional and p_kind = 'letter_received' then
    select coalesce((select us.notify_letters from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  if not p_transactional and p_kind = 'archa_reminder' then
    select coalesce((select us.notify_reminders from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  insert into core.notifications(user_id, kind, payload, dedupe_key, transactional)
    values (p_user, p_kind, coalesce(p_payload, '{}') || jsonb_build_object('lang', v_lang), coalesce(p_dedupe, p_kind || ':' || gen_random_uuid()::text), p_transactional)
    on conflict (user_id, dedupe_key) do nothing returning id into v_id;
  return v_id;
end $$;

-- the bot takes a due reminder that the person muted after it was queued: cancelled, never sent (same rule as 0059)
create or replace function core.push_muted(p_user bigint, p_kind text, p_transactional boolean) returns boolean
language sql stable security definer set search_path = pg_catalog, core as $$
  select not p_transactional and case
    when p_kind in ('guess_received', 'gift_received') then not coalesce((select us.notify_guess from core.user_settings us where us.user_id = p_user), true)
    when p_kind = 'letter_received' then not coalesce((select us.notify_letters from core.user_settings us where us.user_id = p_user), true)
    when p_kind = 'archa_reminder' then not coalesce((select us.notify_reminders from core.user_settings us where us.user_id = p_user), true)
    else false
  end
$$;

-- one run: queues the reminders that are due now and returns how many were queued (counts only, no ids are logged)
create function core.enqueue_archa_reminders(p_limit integer default 500) returns integer language plpgsql as $$
declare r record; v_id bigint; n integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 5000 then raise exception 'AJ_BAD_LIMIT' using errcode = 'AJ021'; end if;
  for r in
    select u.id as user_id, t.id as tree_id,
           coalesce(u.draft_answered between 1 and 9 and u.draft_answered_at > now() - interval '30 days', false) as draft,
           (now() at time zone coalesce(u.timezone, 'Asia/Tashkent'))::date as local_day,
           case when s.reminder_last_at is not null and u.last_seen_at > s.reminder_last_at then 0 else coalesce(s.reminder_streak, 0) end as streak
      from core.users u
      left join core.user_settings s on s.user_id = u.id
      left join core.trees t on t.owner_id = u.id and t.kind = 'personal'
     where u.deleted_at is null and u.banned_at is null
       and coalesce(s.notify_all, true) and coalesce(s.notify_reminders, true)
       and not exists (select 1 from core.notifications b where b.user_id = u.id and b.status = 'blocked' and b.created_at > now() - interval '30 days')
       and (s.reminder_last_at is null or (s.reminder_last_at at time zone coalesce(u.timezone, 'Asia/Tashkent'))::date < (now() at time zone coalesce(u.timezone, 'Asia/Tashkent'))::date)
       and ((u.draft_answered between 1 and 9 and u.draft_answered_at > now() - interval '30 days')
            or (t.id is not null and (select count(*) from core.tree_ornaments o where o.tree_id = t.id) < 25))
     order by u.id
     limit p_limit
  loop
    if r.streak >= 3 then continue; end if;   -- three unanswered reminders in a row: stop until the person opens the app
    v_id := core.enqueue_notification(r.user_id, 'archa_reminder',
              jsonb_build_object('draft', r.draft, 'treeId', r.tree_id), 'archa_reminder:' || r.local_day::text, false);
    if v_id is not null then
      insert into core.user_settings(user_id, reminder_streak, reminder_last_at) values (r.user_id, r.streak + 1, now())
        on conflict (user_id) do update set reminder_streak = excluded.reminder_streak, reminder_last_at = excluded.reminder_last_at;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

insert into jobs.schedules(name, cron, next_run_at) values ('core.enqueue_archa_reminders', '17 * * * *', now());
