-- Greetings (owner decision 2026-12-21, ideas 16-18): a link letter can be a greeting for a recipient type (mother, father,
-- sweetheart, friend, teacher, other). The greeting is still a link letter (0046): the recipient opens the link, the envelope
-- opens on 31 Dec 00:00 in the recipient's own time zone, or at once when the sender chose "now" (opens_now).
-- The sender gets no reminder. The recipient may ask for one ("Eslatib qo'yish"); only then is a push sent when it opens.
-- A named greeting shows the sender's name (greetings are never anonymous).

alter table core.link_letters
  add column greeting_kind text check (greeting_kind in ('mother', 'father', 'sweetheart', 'friend', 'teacher', 'other')),
  add column greeting_name text check (char_length(greeting_name) between 1 and 24),
  add column opens_now boolean not null default false,
  add column reminder_requested boolean not null default false,
  add constraint link_letters_greeting_check check (
    (greeting_kind is null) = (greeting_name is null)
    and (greeting_kind is null or anonymous = false)
    and (greeting_kind is not null or (opens_now = false and reminder_requested = false))
  );

-- the recipient's own tap on "Eslatib qo'yish": only a greeting that has not opened yet, only its recipient
create or replace function core.greeting_request_reminder(p_letter bigint, p_user bigint)
returns boolean language plpgsql as $$
declare ok boolean;
begin
  update core.link_letters set reminder_requested = true
   where id = p_letter and recipient_id = p_user and greeting_kind is not null and deleted_at is null
     and reminder_requested = false and opens_at is not null and opens_at > now();
  ok := found;
  return ok;
end $$;
revoke all on function core.greeting_request_reminder(bigint, bigint) from public;
grant execute on function core.greeting_request_reminder(bigint, bigint) to archajon_core;

-- New Year morning (0046 definition + greetings): a greeting reminds its recipient only when they asked, and never its sender
create or replace function core.notify_opened_link_letters(p_grace interval default interval '48 hours', p_limit integer default 1000)
returns table(o_letter_id bigint, o_queued integer) language plpgsql as $$
declare r record; n integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 10000 then raise exception 'AJ_BAD_LIMIT' using errcode = 'AJ021'; end if;
  for r in
    select l.id, l.author_id, l.recipient_id, l.anonymous, l.opens_at, l.unlocked_at, l.greeting_kind, l.reminder_requested
      from core.link_letters l
     where l.open_notified_at is null and l.opens_at is not null and l.opens_at <= now() and l.deleted_at is null
     order by l.id limit p_limit for update skip locked
  loop
    n := 0;
    if r.opens_at > now() - p_grace then
      if r.unlocked_at is null and (r.greeting_kind is null or r.reminder_requested)
         and core.enqueue_notification(r.recipient_id, 'link_letter_opened', jsonb_build_object('role', 'recipient', 'id', r.id), 'lkopen:' || r.id || ':r', true) is not null then n := n + 1; end if;
      if r.greeting_kind is null
         and core.enqueue_notification(r.author_id, 'link_letter_opened', jsonb_build_object('role', 'author', 'id', r.id), 'lkopen:' || r.id || ':a', true) is not null then n := n + 1; end if;
    end if;
    update core.link_letters set open_notified_at = now() where id = r.id;
    o_letter_id := r.id; o_queued := n;
    return next;
  end loop;
end $$;
