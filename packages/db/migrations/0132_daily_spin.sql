-- Idea 19 (daily spin). Every spin is a row: a free spin is one per day (Asia/Tashkent, enforced by the partial unique index);
-- a bonus spin is earned by each invited friend who really played (the same rule as idea 34). A repeated request with the same
-- idempotency key returns the same spin and never a second one. The pity counter (spins since the last rare-or-better prize)
-- lives on the person. Additive; grants come from the default privileges (0010).

create table if not exists core.spin_results (
  id          bigserial primary key,
  user_id     bigint not null references core.users(id),
  day         date not null,
  kind        text not null check (kind in ('free', 'bonus')),
  idem_key    uuid not null,
  prize       text not null,
  rarity      text not null check (rarity in ('common', 'rare', 'epic', 'legendary')),
  created_at  timestamptz not null default now(),
  unique (user_id, idem_key)
);
create unique index if not exists spin_free_once_per_day on core.spin_results (user_id, day) where kind = 'free';
create index if not exists spin_results_user_idx on core.spin_results (user_id, created_at);

create table if not exists core.spin_pity (
  user_id     bigint primary key references core.users(id),
  since_rare  integer not null default 0 check (since_rare >= 0)
);
