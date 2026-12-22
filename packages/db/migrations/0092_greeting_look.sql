-- ARCHA.64 look step (PR 1 of 2): the picture a greeting opens with. Old greetings and every letter get 'night' (the default look).
-- The step is behind the `greeting_look` switch, which is OFF until PR 2 turns it on; the bot shows no look step while it is off.
alter table core.link_letters
  add column greeting_look text not null default 'night' check (greeting_look in ('night', 'real', 'aurora'));

insert into core.feature_flags(key, enabled, rollout_percent) values ('greeting_look', false, 100)
on conflict (key) do nothing;
