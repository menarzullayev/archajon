-- 0014 ARCHA.20 (decision 8): indexes found missing by the 1M-user query-plan check (tests/volume, scripts/run-volume-test.sh).
-- trees by owner: the only owner index was the partial unique one (personal, not deleted); "trees of this owner" without those
-- predicates scanned all 1M trees (friends scope, team trees).
create index trees_owner_idx on core.trees(owner_id);
-- guesses of the last day: index-only scan (tree_id is in the index), live rows only
create index guesses_day_idx on core.guesses(created_at) include (tree_id) where deleted_at is null;
-- jobs.claim also re-claims expired running jobs; without this the "running" half of its OR scanned every job
create index jobs_running_idx on jobs.jobs(locked_at) where state = 'running';

-- 0013's core.purge_expired() called core.retention_days() inside each DELETE: a STABLE function in a seq-scan filter is evaluated
-- for every row (each call reads app_config), 13 s on 500k notifications. The settings are read once, then used as plain values.
create or replace function core.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare
  n bigint;
  d_sessions integer := core.retention_days('retention.sessions_grace_days', 1);
  d_notifications integer := core.retention_days('retention.notifications_days', 30);
  d_tree_events integer := core.retention_days('retention.tree_events_days', 180);
  d_outbox integer := core.retention_days('retention.outbox_days', 30);
begin
  delete from core.idempotency_keys where expires_at < now(); get diagnostics n = row_count; item := 'idempotency_keys'; deleted := n; return next;
  delete from core.user_sessions where expires_at < now() - d_sessions * interval '1 day'; get diagnostics n = row_count; item := 'user_sessions'; deleted := n; return next;
  delete from core.notifications where status in ('sent','cancelled','blocked') and created_at < now() - d_notifications * interval '1 day'; get diagnostics n = row_count; item := 'notifications'; deleted := n; return next;
  delete from core.tree_events where created_at < now() - d_tree_events * interval '1 day'; get diagnostics n = row_count; item := 'tree_events'; deleted := n; return next;
  delete from core.outbox o where o.processed_at is not null and o.created_at < now() - d_outbox * interval '1 day'; get diagnostics n = row_count; item := 'outbox'; deleted := n; return next;
end $$;
