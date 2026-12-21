-- Qurilmalar seed (core.user_sessions, core.user_clients). SYNTHETIC ONLY: people with ids >= 9 000 000 000 000. Fills every platform value of both
-- tables, active and revoked sign-ins, and a client row per person. Idempotent.
insert into core.users (id, first_name, language_code) values
  (9000000000301, 'Seed Device ios', 'uz'),
  (9000000000302, 'Seed Device android', 'uz'),
  (9000000000303, 'Seed Device tdesktop', 'uz'),
  (9000000000304, 'Seed Device macos', 'uz'),
  (9000000000305, 'Seed Device web', 'uz'),
  (9000000000306, 'Seed Device other', 'uz')
on conflict (id) do nothing;

insert into core.user_sessions (jti, user_id, issued_at, expires_at, revoked_at, platform) values
  ('5e000000-0000-4000-8000-000000000301', 9000000000301, now() - interval '1 day', now() + interval '29 days', null, 'ios'),
  ('5e000000-0000-4000-8000-000000000302', 9000000000302, now() - interval '2 days', now() + interval '28 days', null, 'android'),
  ('5e000000-0000-4000-8000-000000000303', 9000000000303, now() - interval '3 days', now() + interval '27 days', null, 'tdesktop'),
  ('5e000000-0000-4000-8000-000000000304', 9000000000304, now() - interval '4 days', now() + interval '26 days', null, 'macos'),
  ('5e000000-0000-4000-8000-000000000305', 9000000000305, now() - interval '5 days', now() + interval '25 days', now() - interval '1 hour', 'web'),
  ('5e000000-0000-4000-8000-000000000306', 9000000000306, now() - interval '6 days', now() + interval '24 days', null, 'other')
on conflict (jti) do nothing;

insert into core.user_clients (user_id, platform, last_seen) values
  (9000000000301, 'ios', now()),
  (9000000000302, 'android', now()),
  (9000000000303, 'tdesktop', now()),
  (9000000000304, 'macos', now()),
  (9000000000305, 'web', now()),
  (9000000000306, 'other', now())
on conflict (user_id) do nothing;
