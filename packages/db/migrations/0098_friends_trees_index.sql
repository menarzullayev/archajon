-- migrate: no-transaction
-- Idea 37 "Do'stlarim archalari": the trees a person answered (guesses by guesser). CONCURRENTLY: no write lock on core.guesses
-- (friends' answers keep coming in). A failed build leaves an INVALID index, so the file drops it first and builds again.
-- Recovery by hand, if ever needed: drop index concurrently if exists core.guesses_guesser_created_idx, then re-run the migrator.
drop index concurrently if exists core.guesses_guesser_created_idx;
create index concurrently if not exists guesses_guesser_created_idx on core.guesses (guesser_id, created_at) where deleted_at is null;
