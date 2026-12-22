-- migrate: no-transaction
-- The friends-trees index (0098) built without a write lock, for a database where 0098 created it plainly or it did not exist.
-- Where the index already exists (prod) this is a no-op. It never drops: a failed build leaves an INVALID index, which must be
-- dropped by hand (drop index concurrently core.guesses_guesser_created_idx) before this file is run again.
create index concurrently if not exists guesses_guesser_created_idx on core.guesses (guesser_id, created_at) where deleted_at is null;
