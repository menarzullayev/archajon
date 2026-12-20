-- B3 (2026-12-21): explicit friend requests. Accepting one writes core.friendships (befriend); a block removes both.
-- Additive only. Old rows never change.

create table core.friend_requests (
  from_user    bigint not null references core.users(id) on delete cascade,
  to_user      bigint not null references core.users(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  primary key (from_user, to_user),
  check (from_user <> to_user),
  check ((status = 'pending') = (responded_at is null))
);
create index friend_requests_to_pending_idx on core.friend_requests(to_user) where status = 'pending';
