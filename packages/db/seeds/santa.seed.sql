-- Qorbobo (Secret Santa) seed. SYNTHETIC ONLY: people with Telegram ids >= 9 000 000 000 000, group chats <= -9 000 000 000 000.
-- Fills every santa table with every value of every state column: rooms open / drawn / closed (a drawn room whose reveal day has passed too),
-- members with and without a target, two draw rounds, a wish at the 300-character limit, an exclusion. Idempotent (re-run = no change).
-- The test services/api/test/santa-seed.test.ts runs this file and checks the coverage and the synthetic-id guard.

insert into core.users (id, first_name, language_code) values
  (9000000000001, 'Seed Ali',    'uz'),
  (9000000000002, 'Seed Vali',   'uz'),
  (9000000000003, 'Seed Gulnora','uz'),
  (9000000000004, 'Seed Ivan',   'ru'),
  (9000000000005, 'Seed Dilshod','uz'),
  (9000000000006, 'Seed Malika', 'uz'),
  (9000000000007, 'Seed Sardor', 'uz'),
  (9000000000008, 'Seed Nodira', 'uz'),
  (9000000000009, 'Seed Bobur',  'uz'),
  (9000000000010, 'Seed Aziza',  'en')
on conflict (id) do nothing;

insert into core.groups (chat_id, title) values
  (-9000000000001, 'Seed Qorbobo group A'),
  (-9000000000002, 'Seed Qorbobo group B')
on conflict (chat_id) do nothing;

-- rooms: open (in a group), drawn (by link, reveal day ahead), closed (revealed, in a group), drawn with the reveal day passed (the job closes it)
insert into core.santa_rooms (id, chat_id, organizer_id, budget_note, state, invite_code, title, reveal_at) values
  ('5a000000-0000-4000-8000-000000000001', -9000000000001, 9000000000001, '100 000 so''m', 'open',   'SEEDOPEN01', 'Seed open room',   '2099-01-01 00:00:00+05'),
  ('5a000000-0000-4000-8000-000000000002', null,          9000000000005, null,            'drawn',  'SEEDDRAWN1', 'Seed drawn room',  '2099-01-01 00:00:00+05'),
  ('5a000000-0000-4000-8000-000000000003', -9000000000002, 9000000000008, '50 000 so''m', 'closed', 'SEEDCLOSE1', 'Seed closed room', '2020-01-01 00:00:00+05'),
  ('5a000000-0000-4000-8000-000000000004', null,          9000000000001, null,            'drawn',  'SEEDDUE001', 'Seed due room',    '2020-01-01 00:00:00+05')
on conflict (id) do nothing;

-- members: target_id is null until a draw; draw_round says which round gave it
insert into core.santa_members (room_id, user_id, target_id, draw_round) values
  -- open room: nobody drawn yet
  ('5a000000-0000-4000-8000-000000000001', 9000000000001, null, null),
  ('5a000000-0000-4000-8000-000000000001', 9000000000002, null, null),
  ('5a000000-0000-4000-8000-000000000001', 9000000000003, null, null),
  -- drawn room: a cycle of four, round 1
  ('5a000000-0000-4000-8000-000000000002', 9000000000005, 9000000000006, 1),
  ('5a000000-0000-4000-8000-000000000002', 9000000000006, 9000000000007, 1),
  ('5a000000-0000-4000-8000-000000000002', 9000000000007, 9000000000008, 1),
  ('5a000000-0000-4000-8000-000000000002', 9000000000008, 9000000000005, 1),
  -- closed room: round 2 is the one that counts
  ('5a000000-0000-4000-8000-000000000003', 9000000000008, 9000000000009, 2),
  ('5a000000-0000-4000-8000-000000000003', 9000000000009, 9000000000010, 2),
  ('5a000000-0000-4000-8000-000000000003', 9000000000010, 9000000000008, 2),
  -- drawn room whose reveal day has passed
  ('5a000000-0000-4000-8000-000000000004', 9000000000001, 9000000000002, 1),
  ('5a000000-0000-4000-8000-000000000004', 9000000000002, 9000000000003, 1),
  ('5a000000-0000-4000-8000-000000000004', 9000000000003, 9000000000001, 1)
on conflict (room_id, user_id) do nothing;

insert into core.santa_wishes (room_id, user_id, wish) values
  ('5a000000-0000-4000-8000-000000000001', 9000000000001, 'Qizil sharf'),
  ('5a000000-0000-4000-8000-000000000001', 9000000000002, 'Kitoblar'),
  ('5a000000-0000-4000-8000-000000000002', 9000000000005, 'Choy idishi'),
  ('5a000000-0000-4000-8000-000000000002', 9000000000006, 'Sumka'),
  ('5a000000-0000-4000-8000-000000000002', 9000000000007, repeat('a', 300)),   -- the 300-character limit
  ('5a000000-0000-4000-8000-000000000002', 9000000000008, 'Shokolad'),
  ('5a000000-0000-4000-8000-000000000003', 9000000000008, 'Gul'),
  ('5a000000-0000-4000-8000-000000000003', 9000000000009, 'Qalam'),
  ('5a000000-0000-4000-8000-000000000003', 9000000000010, 'Quloqchin'),
  ('5a000000-0000-4000-8000-000000000004', 9000000000001, 'Futbol to''pi'),
  ('5a000000-0000-4000-8000-000000000004', 9000000000002, 'Stakan'),
  ('5a000000-0000-4000-8000-000000000004', 9000000000003, 'Sham')
on conflict (room_id, user_id) do nothing;

insert into core.santa_exclusions (room_id, a, b) values
  ('5a000000-0000-4000-8000-000000000001', 9000000000001, 9000000000002),
  ('5a000000-0000-4000-8000-000000000002', 9000000000005, 9000000000007)
on conflict (room_id, a, b) do nothing;

-- one fingerprint per draw round (a hash of the pairs, not the pairs)
insert into core.santa_draws (room_id, round, seed_hash) values
  ('5a000000-0000-4000-8000-000000000002', 1, encode(sha256('seed-drawn-1'::bytea), 'hex')),
  ('5a000000-0000-4000-8000-000000000003', 1, encode(sha256('seed-closed-1'::bytea), 'hex')),
  ('5a000000-0000-4000-8000-000000000003', 2, encode(sha256('seed-closed-2'::bytea), 'hex')),
  ('5a000000-0000-4000-8000-000000000004', 1, encode(sha256('seed-due-1'::bytea), 'hex'))
on conflict (room_id, round) do nothing;
