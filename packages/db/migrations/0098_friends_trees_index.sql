-- Idea 37 "Do'stlarim archalari": the trees a person answered (guesses by guesser). Without this index the list scanned all of core.guesses.
create index if not exists guesses_guesser_created_idx on core.guesses (guesser_id, created_at) where deleted_at is null;
