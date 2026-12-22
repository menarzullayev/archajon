-- Idea 49 (a second round). A round is a tree of its own: the same title, topic and visibility, its own questions, its own guesses.
-- So one guess per person per tree still holds (a person answers each round once), and each round has its own score and ranking.
-- The first tree of a series is the origin (series_id null); later rounds point at it. tree_series keeps which round is current:
-- the links to the origin answer the current round. Owners can switch back to an older round. Additive.

alter table core.trees add column if not exists round smallint not null default 1 check (round >= 1);
alter table core.trees add column if not exists series_id uuid references core.trees(id);
create index if not exists trees_series_idx on core.trees (series_id) where series_id is not null;

create table if not exists core.tree_series (
  origin_id   uuid primary key references core.trees(id) on delete cascade,
  owner_id    bigint not null references core.users(id),
  current_id  uuid not null references core.trees(id) on delete cascade,
  updated_at  timestamptz not null default now()
);

-- A round is one more tree of the same owner and topic: the one-tree-per-topic rule (idea 43) applies to the series' first tree only.
drop index if exists core.trees_one_per_topic;
create unique index trees_one_per_topic on core.trees(owner_id, topic) where kind = 'personal' and deleted_at is null and series_id is null;
