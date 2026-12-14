-- Hardening requested by the api/ledger reviews: indexes for hot queries and an immutable referrer.

-- leaderboard / friends / region queries (core)
create index if not exists guesses_created_idx on core.guesses(created_at);
create index if not exists guesses_guesser_idx on core.guesses(guesser_id);
create index if not exists users_region_idx on core.users(region) where region is not null;

-- referral rules look entries up by referrer+day and by the new user inside `ref` ("ref:<referrer>:<newUser>")
create index if not exists ledger_referral_daily_idx on ledger.entries(user_id, created_at) where reason = 'referral';
create index if not exists ledger_referral_newuser_idx on ledger.entries((split_part(ref, ':', 3))) where reason = 'referral';

-- A user's referrer can be set once and never changed or removed (anti-fraud; the API also enforces this).
create or replace function core.forbid_referrer_change() returns trigger language plpgsql as $$
begin
  if old.referrer_id is not null and new.referrer_id is distinct from old.referrer_id then
    raise exception 'AJ_REFERRER_IMMUTABLE' using errcode = 'AJ003';
  end if;
  return new;
end $$;

drop trigger if exists users_referrer_immutable on core.users;
create trigger users_referrer_immutable before update of referrer_id on core.users
  for each row execute function core.forbid_referrer_change();
