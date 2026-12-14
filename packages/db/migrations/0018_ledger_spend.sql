-- 0018 ARCHA.22 (ledger F2): every point spend leaves one row keyed by the caller's idempotency key.
-- The row is what makes a spend replayable, what a compensating refund looks up, and how a free first greeting is remembered.
create table ledger.spend_log (
  key          text primary key check (char_length(key) between 8 and 100),
  user_id      bigint not null,
  item_id      text not null check (item_id ~ '^[a-z0-9_]{2,40}$'),
  ref          text check (ref is null or char_length(ref) <= 64),
  points       integer not null check (points >= 0),
  entry_id     bigint references ledger.entries(id),
  created_at   timestamptz not null default now(),
  refunded_at  timestamptz,
  check ((points = 0) = (entry_id is null))
);
create index spend_log_user_idx on ledger.spend_log(user_id, created_at desc);
-- history: the service may add rows and mark a refund, never rewrite or delete
revoke update, delete on ledger.spend_log from archajon_ledger;
grant update (refunded_at) on ledger.spend_log to archajon_ledger;
