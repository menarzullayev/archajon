-- 0120: idea 47 (owner-approved, 2026-12-22): how friend answers reach the person: "Har safar" (each, the default) / "Jamlab" (digest) / "O'chiq" (off).
-- Digest: the answers of a period become ONE push ("guess_digest": "5 friends answered your tree"), at most one every 3 hours, gathered for
-- 10 minutes first, so a burst of answers is one message. Quiet hours apply as to every push (core.notifications_quiet).
-- guess_mode is the one setting; notify_guess (read by core.push_muted and older code) follows it: off <-> false.

alter table core.user_settings add column guess_mode text not null default 'each' check (guess_mode in ('each', 'digest', 'off'));
update core.user_settings set guess_mode = 'off' where not notify_guess;

-- either column may be written (the old switch API writes notify_guess): the other follows
create or replace function core.user_settings_guess_mode() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if not new.notify_guess then new.guess_mode := 'off'; elsif new.guess_mode = 'off' then new.notify_guess := false; end if;
  elsif new.guess_mode is distinct from old.guess_mode then
    new.notify_guess := new.guess_mode <> 'off';
  elsif new.notify_guess is distinct from old.notify_guess then
    new.guess_mode := case when new.notify_guess then 'each' else 'off' end;
  end if;
  return new;
end $$;
create trigger user_settings_guess_mode before insert or update on core.user_settings for each row execute function core.user_settings_guess_mode();

-- same body as 0060 plus the digest: in "digest" mode a friend answer adds to the person's waiting digest instead of becoming its own push
create or replace function core.enqueue_notification(p_user bigint, p_kind text, p_payload jsonb default '{}', p_dedupe text default null, p_transactional boolean default false) returns bigint
language plpgsql as $$
declare v_lang text; v_ok boolean := true; v_id bigint; v_mode text; v_last timestamptz;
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
  if not p_transactional and p_kind = 'guess_received' then
    select coalesce((select us.guess_mode from core.user_settings us where us.user_id = p_user), 'each') into v_mode;
    if v_mode = 'digest' then
      perform pg_advisory_xact_lock(hashtextextended('guess-digest:' || p_user::text, 47));   -- two answers at once fold into one digest
      update core.notifications n set payload = n.payload || jsonb_build_object('count', coalesce((n.payload->>'count')::int, 0) + 1)
       where n.user_id = p_user and n.kind = 'guess_digest' and n.status = 'pending' returning n.id into v_id;
      if v_id is not null then return v_id; end if;
      select max(n.send_after) into v_last from core.notifications n where n.user_id = p_user and n.kind = 'guess_digest' and n.status in ('sending', 'sent');
      insert into core.notifications(user_id, kind, payload, dedupe_key, transactional, send_after)
        values (p_user, 'guess_digest', jsonb_build_object('count', 1, 'lang', v_lang), 'guess-digest:' || gen_random_uuid()::text, false,
                greatest(now() + interval '10 minutes', coalesce(v_last + interval '3 hours', now())))
        returning id into v_id;
      return v_id;
    end if;
  end if;
  insert into core.notifications(user_id, kind, payload, dedupe_key, transactional)
    values (p_user, p_kind, coalesce(p_payload, '{}') || jsonb_build_object('lang', v_lang), coalesce(p_dedupe, p_kind || ':' || gen_random_uuid()::text), p_transactional)
    on conflict (user_id, dedupe_key) do nothing returning id into v_id;
  return v_id;
end $$;

-- the digest is a friend-answer push: the same switch mutes it at the claim. Copied from 0097 (the latest definition) plus 'guess_digest'.
create or replace function core.push_muted(p_user bigint, p_kind text, p_transactional boolean) returns boolean
language sql stable security definer set search_path = pg_catalog, core as $$
  select not p_transactional and case
    when p_kind in ('guess_received', 'guess_digest', 'gift_received', 'your_turn', 'result_picture') then not coalesce((select us.notify_guess from core.user_settings us where us.user_id = p_user), true)
    when p_kind = 'letter_received' then not coalesce((select us.notify_letters from core.user_settings us where us.user_id = p_user), true)
    when p_kind = 'archa_reminder' then not coalesce((select us.notify_reminders from core.user_settings us where us.user_id = p_user), true)
    else false
  end
$$;
