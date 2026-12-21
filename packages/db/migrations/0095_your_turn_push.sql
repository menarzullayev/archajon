-- ARCHA.28 "your turn": the push to the owner of the first tree a friend answered (named) is a friend-answer push.
-- The same switch (core.user_settings.notify_guess) mutes it, also when the claim takes it to send (as guess_received).
-- Additive: only the kind list of core.push_muted grows. Copied from 0060 (the latest definition), plus the 'your_turn' kind.

create or replace function core.push_muted(p_user bigint, p_kind text, p_transactional boolean) returns boolean
language sql stable security definer set search_path = pg_catalog, core as $$
  select not p_transactional and case
    when p_kind in ('guess_received', 'gift_received', 'your_turn') then not coalesce((select us.notify_guess from core.user_settings us where us.user_id = p_user), true)
    when p_kind = 'letter_received' then not coalesce((select us.notify_letters from core.user_settings us where us.user_id = p_user), true)
    when p_kind = 'archa_reminder' then not coalesce((select us.notify_reminders from core.user_settings us where us.user_id = p_user), true)
    else false
  end
$$;
