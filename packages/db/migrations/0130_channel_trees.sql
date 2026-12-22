-- Idea 44 (a channel's tree). The bot verifies that a person is an admin of a channel and that the bot can post there; the
-- person then names their own tree for the channel. The channel post links to that tree, so subscribers play it from the post
-- and their answers hang on the channel's tree like any other. One row per channel: the first verified admin keeps it.
-- Additive. Grants come from the default privileges (0010).

create table if not exists core.channel_trees (
  channel_id bigint primary key,                                   -- Telegram chat id of the channel (-100...)
  owner_id   bigint not null references core.users(id),
  tree_id    uuid not null references core.trees(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists channel_trees_owner_idx on core.channel_trees (owner_id);
