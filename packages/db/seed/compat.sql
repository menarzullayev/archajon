-- Moslik testi seed (B2): synthetic people only (Telegram ids >= 9e12, see packages/shared/src/load-test.ts). Idempotent.
-- Covers every state of core.compat_tests (invited, answering, done, expired), every answer value 0..3 and both an open and a finished sheet.
begin;

insert into core.users (id, first_name, language_code, is_premium) values
  (9000000000001001, 'Seed Moslik 1', 'uz', false),
  (9000000000001002, 'Seed Moslik 2', 'ru', false),
  (9000000000001003, 'Seed Moslik 3', 'en', false),
  (9000000000001004, 'Seed Moslik 4', 'tr', false)
on conflict (id) do nothing;

insert into core.compat_tests (id, user_a, user_b, state, score, created_at, finished_at) values
  ('a0b00000-0000-4000-8000-000000000001', 9000000000001001, null,             'invited',   null, now(),                 null),
  ('a0b00000-0000-4000-8000-000000000002', 9000000000001002, null,             'expired',   null, now() - interval '10 days', null),
  ('a0b00000-0000-4000-8000-000000000003', 9000000000001001, 9000000000001002, 'answering', null, now(),                 null),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 9000000000001004, 'done',        53, now(),                 now())
on conflict (id) do nothing;

-- the open test: the first person has answered three questions, the partner one
insert into core.compat_answers (test_id, user_id, position, answer) values
  ('a0b00000-0000-4000-8000-000000000003', 9000000000001001, 1, 0),
  ('a0b00000-0000-4000-8000-000000000003', 9000000000001001, 2, 1),
  ('a0b00000-0000-4000-8000-000000000003', 9000000000001001, 3, 2),
  ('a0b00000-0000-4000-8000-000000000003', 9000000000001002, 1, 3)
on conflict do nothing;

-- the finished test: two full sheets that use all four answer values; score 53 is what compatScore gives for them
insert into core.compat_answers (test_id, user_id, position, answer) values
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 1, 0), ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 2, 1),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 3, 2), ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 4, 3),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 5, 0), ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 6, 1),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 7, 2), ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 8, 3),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 9, 0), ('a0b00000-0000-4000-8000-000000000004', 9000000000001003, 10, 1),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 1, 3), ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 2, 1),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 3, 0), ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 4, 2),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 5, 1), ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 6, 1),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 7, 2), ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 8, 0),
  ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 9, 3), ('a0b00000-0000-4000-8000-000000000004', 9000000000001004, 10, 0)
on conflict do nothing;

commit;
