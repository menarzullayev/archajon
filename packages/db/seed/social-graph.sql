-- B3 social graph seed (2026-12-21). Migrations 0066 and 0067. Synthetic people only: ids 9000000000001..9000000000010 (>= 9e12, never a Telegram user).
-- Fills core.users (for these rows), core.trees (team), core.team_members (every role), core.team_invites (active, expired, used up),
-- core.friend_requests (every status), core.friendships, core.user_blocks, core.invite_links (every source), core.guesses on the team tree.
-- Idempotent: safe to run twice. Removing these rows is a separate, owner-approved step.

insert into core.users (id, first_name, language_code, region, created_at) values
  (9000000000001, 'Sintetik Ali', 'uz', 'toshkent_sh', now()),
  (9000000000002, 'Sintetik Bobur', 'uz', 'toshkent_sh', now()),
  (9000000000003, 'Sintetik Cho''lpon', 'ru', 'samarqand', now()),
  (9000000000004, 'Sintetik Dilnoza', 'uz', 'andijon', now()),
  (9000000000005, 'Sintetik Eldor', 'en', 'toshkent_sh', now()),
  (9000000000006, 'Sintetik Feruza', 'uz', 'buxoro', now()),
  (9000000000007, 'Sintetik Gulnora', 'tg', 'namangan', now()),
  (9000000000008, 'Sintetik Hasan', 'kk', 'fargona', now()),
  (9000000000009, 'Sintetik Iroda', 'uz', 'toshkent_sh', now()),
  (9000000000010, 'Sintetik Jasur', 'ru', 'qashqadaryo', now())
on conflict do nothing;

-- team tree: owner = Ali. The uuid is fixed so the seed is repeatable.
insert into core.trees (id, owner_id, kind, title, topic, level, design_id, created_at) values
  ('00000000-0000-4000-8000-00000009e100', 9000000000001, 'team', 'Sintetik sinf archasi', 'team', 'plain', 'classic', now())
on conflict do nothing;

insert into core.team_members (tree_id, user_id, role, joined_at) values
  ('00000000-0000-4000-8000-00000009e100', 9000000000001, 'owner', now() - interval '30 days'),
  ('00000000-0000-4000-8000-00000009e100', 9000000000002, 'admin', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000009e100', 9000000000003, 'member', now() - interval '10 days'),
  ('00000000-0000-4000-8000-00000009e100', 9000000000004, 'member', now() - interval '5 days')
on conflict do nothing;

-- invites: one active, one expired, one used up
insert into core.team_invites (code, tree_id, created_by, expires_at, max_uses, used) values
  ('SINTETIK1', '00000000-0000-4000-8000-00000009e100', 9000000000001, now() + interval '7 days', 50, 3),
  ('SINTETIK2', '00000000-0000-4000-8000-00000009e100', 9000000000002, now() - interval '2 days', 10, 0),
  ('SINTETIK3', '00000000-0000-4000-8000-00000009e100', 9000000000001, now() + interval '1 day', 2, 2)
on conflict do nothing;

-- friend requests: every status (pending has no answer time, the others have one)
insert into core.friend_requests (from_user, to_user, status, created_at, responded_at) values
  (9000000000005, 9000000000006, 'pending', now() - interval '1 day', null),
  (9000000000006, 9000000000007, 'accepted', now() - interval '4 days', now() - interval '3 days'),
  (9000000000008, 9000000000009, 'declined', now() - interval '9 days', now() - interval '8 days')
on conflict do nothing;

-- friendships: a < b
insert into core.friendships (a, b, since) values
  (9000000000001, 9000000000005, now() - interval '12 days'),
  (9000000000006, 9000000000007, now() - interval '3 days'),
  (9000000000002, 9000000000010, now() - interval '2 days')
on conflict do nothing;

insert into core.user_blocks (blocker, blocked, at) values
  (9000000000009, 9000000000010, now() - interval '1 day')
on conflict do nothing;

-- invite links: every source value, with and without expiry, with some stats
insert into core.invite_links (code, owner_id, source, tree_id, clicks, joins, created_at, expires_at) values
  ('SINTLINK01', 9000000000001, 'story', null, 12, 3, now() - interval '5 days', now() + interval '25 days'),
  ('SINTLINK02', 9000000000001, 'link', null, 4, 1, now() - interval '4 days', null),
  ('SINTLINK03', 9000000000002, 'qr', null, 9, 2, now() - interval '3 days', now() + interval '1 day'),
  ('SINTLINK04', 9000000000003, 'channel', null, 30, 7, now() - interval '2 days', null),
  ('SINTLINK05', 9000000000004, 'group', null, 0, 0, now() - interval '1 day', now() - interval '1 day'),
  ('SINTLINK06', 9000000000005, 'other', null, 1, 0, now(), now() + interval '30 days')
on conflict do nothing;

-- answers on the team tree, so the team leaderboard has numbers
insert into core.guesses (tree_id, guesser_id, display_name, score, answers) values
  ('00000000-0000-4000-8000-00000009e100', 9000000000002, 'Sintetik Bobur', 7, '[0,1,2,3,0,1,2,3,0,1]'),
  ('00000000-0000-4000-8000-00000009e100', 9000000000003, 'Sintetik Cho''lpon', 4, '[1,1,2,3,0,1,2,3,0,1]')
on conflict do nothing;
