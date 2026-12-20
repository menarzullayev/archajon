-- Decision 98: the two push switches of the Mini App's "Bot xabarlari" section are the existing settings core.user_settings.notify_guess
-- (friend answers: guess_received, gift_received) and notify_letters (letter_received). They are checked when a push is queued (0042) and,
-- with this migration, again when the bot takes the push to send: a push muted since it was queued is cancelled, never sent.
-- Transactional pushes (payments, moderation, exports) are never muted. The in-app inbox reads core.inbox_feed, a different path, and keeps its items.

create or replace function core.push_muted(p_user bigint, p_kind text, p_transactional boolean) returns boolean
language sql stable security definer set search_path = pg_catalog, core as $$
  select not p_transactional and case
    when p_kind in ('guess_received', 'gift_received') then not coalesce((select us.notify_guess from core.user_settings us where us.user_id = p_user), true)
    when p_kind = 'letter_received' then not coalesce((select us.notify_letters from core.user_settings us where us.user_id = p_user), true)
    else false
  end
$$;

-- the claim cancels the due pushes the person has muted (they are never sent), then claims exactly as before
create or replace function core.notification_claim(p_n integer default 20) returns table(id bigint, user_id bigint, kind text, payload jsonb)
language plpgsql security definer set search_path = pg_catalog, core as $$
begin
  update core.notifications n set status = 'cancelled', error = 'muted by the person', send_after = now()
   where n.status = 'pending' and n.send_after <= now() and core.push_muted(n.user_id, n.kind, n.transactional);
  return query
    with c as (
      update core.notifications n set status = 'sending', attempts = n.attempts + 1, send_after = now()
       where n.id in (select x.id from core.notifications x
                       where (x.status = 'pending' and x.send_after <= now()) or (x.status = 'sending' and x.send_after < now() - interval '10 minutes')
                       order by x.send_after, x.id limit p_n for update skip locked)
      returning n.id, n.user_id, n.kind, n.payload)
    select c.id, c.user_id, c.kind, c.payload from c;
end $$;
