-- One login role per service, access ONLY to its own schema. Passwords are set by scripts/set-role-passwords.sh
-- from files in ~/apps/archajon/.secrets (never from this repo).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'archajon_core')   then create role archajon_core   login; end if;
  if not exists (select 1 from pg_roles where rolname = 'archajon_ledger') then create role archajon_ledger login; end if;
  if not exists (select 1 from pg_roles where rolname = 'archajon_jobs')   then create role archajon_jobs   login; end if;
  if not exists (select 1 from pg_roles where rolname = 'archajon_bot')    then create role archajon_bot    login; end if;
end $$;

revoke all on schema public from public;

grant usage on schema core   to archajon_core;
grant select, insert, update, delete on all tables in schema core to archajon_core;
grant usage, select on all sequences in schema core to archajon_core;

grant usage on schema ledger to archajon_ledger;
grant select, insert, update, delete on all tables in schema ledger to archajon_ledger;
grant usage, select on all sequences in schema ledger to archajon_ledger;
grant execute on all functions in schema ledger to archajon_ledger;

grant usage on schema jobs   to archajon_jobs;
grant select, insert, update, delete on all tables in schema jobs to archajon_jobs;
grant usage, select on all sequences in schema jobs to archajon_jobs;
grant execute on all functions in schema jobs to archajon_jobs;

grant usage on schema bot    to archajon_bot;
grant select, insert, update, delete on all tables in schema bot to archajon_bot;

-- Entries are append-only for the ledger service itself: no direct update/delete of history.
revoke update, delete on ledger.entries from archajon_ledger;
revoke update, delete on ledger.stars_payments from archajon_ledger;
grant update (status, refunded_at) on ledger.stars_payments to archajon_ledger;
