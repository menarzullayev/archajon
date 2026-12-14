-- ARCHA.18: privileges for everything added in 0006-0009. Same model as 0004: one role per schema, append-only history.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'archajon_analytics') then create role archajon_analytics login; end if;
end $$;

-- future tables created by the migration owner are granted automatically to the owning service role
alter default privileges in schema core   grant select, insert, update, delete on tables to archajon_core;
alter default privileges in schema ledger grant select, insert, update, delete on tables to archajon_ledger;
alter default privileges in schema jobs   grant select, insert, update, delete on tables to archajon_jobs;
alter default privileges in schema bot    grant select, insert, update, delete on tables to archajon_bot;

grant usage on schema analytics to archajon_analytics;
grant select, insert, update, delete on all tables in schema analytics to archajon_analytics;
grant usage, select on all sequences in schema analytics to archajon_analytics;
grant execute on all functions in schema analytics to archajon_analytics;
alter default privileges in schema analytics grant select, insert, update, delete on tables to archajon_analytics;
alter default privileges in schema analytics grant usage, select on sequences to archajon_analytics;

-- existing tables of 0006-0009
grant select, insert, update, delete on all tables in schema core   to archajon_core;
grant select, insert, update, delete on all tables in schema ledger to archajon_ledger;
grant select, insert, update, delete on all tables in schema jobs   to archajon_jobs;
grant select, insert, update, delete on all tables in schema bot    to archajon_bot;
grant usage, select on all sequences in schema core   to archajon_core;
grant usage, select on all sequences in schema ledger to archajon_ledger;
grant usage, select on all sequences in schema jobs   to archajon_jobs;
grant usage, select on all sequences in schema bot    to archajon_bot;
grant execute on all functions in schema core   to archajon_core;
grant execute on all functions in schema ledger to archajon_ledger;
grant execute on all functions in schema jobs   to archajon_jobs;
grant execute on all functions in schema bot    to archajon_bot;

-- the blanket grants above must not undo 0004: money history stays append-only
revoke update, delete on ledger.entries, ledger.stars_payments from archajon_ledger;
grant update (status, refunded_at) on ledger.stars_payments to archajon_ledger;

-- append-only history: services may insert, never rewrite or delete
revoke update, delete on core.user_consents, core.audit_log, core.user_bans from archajon_core;
grant update (lifted_at, expires_at) on core.user_bans to archajon_core;
revoke update, delete on ledger.audit_log, ledger.subscription_events, ledger.points_transfers, ledger.promo_redemptions,
  ledger.referral_claims, ledger.reconciliation_runs from archajon_ledger;
revoke update, delete on jobs.job_events from archajon_jobs;
-- the ledger may only flip refund/gift status and processing fields, never money columns
revoke update on ledger.gift_orders, ledger.refund_requests, ledger.payment_events, ledger.invoices, ledger.fraud_flags from archajon_ledger;
grant update (status) on ledger.gift_orders to archajon_ledger;
grant update (status, decided_by, decided_at, updated_at) on ledger.refund_requests to archajon_ledger;
grant update (processed_at, error, raw) on ledger.payment_events to archajon_ledger;
grant update (status, link, paid_at) on ledger.invoices to archajon_ledger;
grant update (status, reviewed_by, reviewed_at) on ledger.fraud_flags to archajon_ledger;
revoke update (balance) on ledger.accounts from archajon_ledger;
grant update (balance, updated_at) on ledger.accounts to archajon_ledger;  -- apply_entry only; entries stay append-only

-- consumers (bot) reach producer outboxes ONLY through the security-definer functions
grant usage on schema core, ledger, jobs to archajon_bot;
grant execute on function core.outbox_claim(text, integer), core.outbox_ack(text, bigint[]), core.outbox_fail(text, bigint, text) to archajon_bot;
grant execute on function ledger.outbox_claim(text, integer), ledger.outbox_ack(text, bigint[]), ledger.outbox_fail(text, bigint, text) to archajon_bot;
grant execute on function jobs.outbox_claim(text, integer), jobs.outbox_ack(text, bigint[]), jobs.outbox_fail(text, bigint, text) to archajon_bot;
revoke execute on function core.outbox_claim(text, integer), core.outbox_ack(text, bigint[]), core.outbox_fail(text, bigint, text) from public;
revoke execute on function ledger.outbox_claim(text, integer), ledger.outbox_ack(text, bigint[]), ledger.outbox_fail(text, bigint, text) from public;
revoke execute on function jobs.outbox_claim(text, integer), jobs.outbox_ack(text, bigint[]), jobs.outbox_fail(text, bigint, text) from public;
