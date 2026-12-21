-- Idea 31 (play in the browser, then connect Telegram). A guest's token is issued with NOTHING stored; the claim, made by a
-- connected person in the same transaction that saves their answer, records only the SHA-256 of the token here. No user id,
-- no tree id, no score: the row proves "this token was used" and nothing else. Rows are removed at claim time once expired
-- (the table stays small: only claimed tokens, one day each). Grants come from the default privileges (0010).

create table if not exists core.guest_tokens_used (
  token_hash bytea primary key,
  expires_at timestamptz not null
);
create index if not exists guest_tokens_used_expiry_idx on core.guest_tokens_used (expires_at);
