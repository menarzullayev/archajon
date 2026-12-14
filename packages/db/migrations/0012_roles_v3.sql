-- ARCHA.19: privileges for 0011. Default privileges from 0010 already grant DML on new tables/views to the owning service role.

-- history/immutable tables: insert only
revoke update, delete on core.app_config_history, core.letter_unlocks from archajon_core;
-- deletion state moves only forward through the functions; the service may update status/timestamps but never delete requests
revoke delete on core.deletion_requests from archajon_core;
revoke delete on core.data_exports from archajon_core;
-- the ledger role may read the catalogue and rates but the money tables keep their column-level update rules (0010)
revoke update on ledger.currency_rates from archajon_ledger;
grant update (per_star, source, approximate, updated_at) on ledger.currency_rates to archajon_ledger;

-- sequences of tables created from now on must be usable by the owning service role too (0010 covered only tables)
alter default privileges in schema core   grant usage, select on sequences to archajon_core;
alter default privileges in schema ledger grant usage, select on sequences to archajon_ledger;
alter default privileges in schema jobs   grant usage, select on sequences to archajon_jobs;
alter default privileges in schema bot    grant usage, select on sequences to archajon_bot;
-- and the ones created by 0011
grant usage, select on all sequences in schema core   to archajon_core;
grant usage, select on all sequences in schema ledger to archajon_ledger;
grant usage, select on all sequences in schema jobs   to archajon_jobs;
grant usage, select on all sequences in schema bot    to archajon_bot;
