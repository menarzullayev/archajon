-- ARCHA.64 look picture on the New Year push: the recipient's "link_letter_opened" push of a greeting carries the greeting's look,
-- so the bot can send the picture first. Only the payload changes; the rules of 0091 (who is pushed, when) stay the same.
create or replace function core.notify_opened_link_letters(p_grace interval default interval '48 hours', p_limit integer default 1000)
returns table(o_letter_id bigint, o_queued integer) language plpgsql as $$
declare r record; n integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 10000 then raise exception 'AJ_BAD_LIMIT' using errcode = 'AJ021'; end if;
  for r in
    select l.id, l.author_id, l.recipient_id, l.anonymous, l.opens_at, l.unlocked_at, l.greeting_kind, l.reminder_requested, l.greeting_look
      from core.link_letters l
     where l.open_notified_at is null and l.opens_at is not null and l.opens_at <= now() and l.deleted_at is null
     order by l.id limit p_limit for update skip locked
  loop
    n := 0;
    if r.opens_at > now() - p_grace then
      if r.unlocked_at is null and (r.greeting_kind is null or r.reminder_requested)
         and core.enqueue_notification(r.recipient_id, 'link_letter_opened', jsonb_build_object('role', 'recipient', 'id', r.id, 'look', r.greeting_look), 'lkopen:' || r.id || ':r', true) is not null then n := n + 1; end if;
      if r.greeting_kind is null
         and core.enqueue_notification(r.author_id, 'link_letter_opened', jsonb_build_object('role', 'author', 'id', r.id), 'lkopen:' || r.id || ':a', true) is not null then n := n + 1; end if;
    end if;
    update core.link_letters set open_notified_at = now() where id = r.id;
    o_letter_id := r.id; o_queued := n;
    return next;
  end loop;
end $$;
