-- Retention of operational incident rows (owner decision, PR #245): resolved incidents older than 30 days and error digests
-- (info incidents with a digest fingerprint) older than 14 days are deleted, at most p_batch per call, the worker loops.
-- Only ops.* rows; no user data is touched. incident_events go with their incident (on delete cascade).
create or replace function ops.incident_purge(p_batch integer default 1000)
returns integer language plpgsql security definer set search_path = pg_catalog, ops as $$
declare n integer;
begin
  with doomed as (
    select i.id from ops.incidents i
     where (i.state = 'resolved' and i.resolved_at < now() - interval '30 days' and not i.send_pending and not i.recovery_pending)
        or (i.fingerprint like 'digest:%' and i.last_seen_at < now() - interval '14 days' and not i.send_pending)
     order by i.id
     limit greatest(p_batch, 1)
     for update skip locked
  )
  delete from ops.incidents x using doomed d where x.id = d.id;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function ops.incident_purge(integer) from public;
grant execute on function ops.incident_purge(integer) to archajon_jobs;
-- the monitor's direct send (when the bot is down) marks its own message as sent
grant execute on function ops.incident_sent(bigint, text, bigint) to archajon_jobs;
