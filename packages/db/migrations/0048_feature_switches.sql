-- 0048: kill switches for the paid / costly groups. All on; an admin turns one off with system.flag_set (only `enabled` is read by the API).
-- ai_jobs: every AI job (picture, video, poem, greeting video, chat card pictures and portrait). link_letters: writing and taking a letter by link.
-- send_points: points to a friend. card_chat: the chat card (creating, opening designs).
insert into core.feature_flags(key, enabled, rollout_percent) values
  ('ai_jobs', true, 100), ('link_letters', true, 100), ('send_points', true, 100), ('card_chat', true, 100)
on conflict (key) do nothing;
