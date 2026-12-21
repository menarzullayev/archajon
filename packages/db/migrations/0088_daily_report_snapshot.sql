-- The owner's daily summary read core.daily_report() live: a full scan of users, guesses, trees and letters, 2.5 minutes on prod
-- (1M synthetic users), so the bot's call timed out every minute (inbox.summary 500, 2026-12-21). The report is now computed once a day
-- by a worker job into a snapshot, and the admin read takes the latest snapshot (no scan on a request path).
create table core.daily_report_snapshots (
  day date primary key,
  report jsonb not null,
  computed_at timestamptz not null default now()
);

-- runs in the worker with its own statement timeout (set by the worker's transaction before this call)
create or replace function core.refresh_daily_report()
returns date language plpgsql security definer set search_path = pg_catalog, core as $$
declare d date := (now() at time zone 'Asia/Tashkent')::date;
begin
  insert into core.daily_report_snapshots(day, report) values (d, core.daily_report())
    on conflict (day) do update set report = excluded.report, computed_at = now();
  return d;
end $$;

-- the latest snapshot, or null before the first one has been computed
create or replace function core.daily_report_latest()
returns jsonb language sql stable security definer set search_path = pg_catalog, core as $$
  select report from core.daily_report_snapshots order by day desc limit 1;
$$;

revoke all on function core.refresh_daily_report(), core.daily_report_latest() from public;
grant execute on function core.refresh_daily_report() to archajon_core;   -- the worker runs it on the core schema port
grant execute on function core.daily_report_latest() to archajon_core;

-- once a day at 03:30 UTC, before the owner's summary at 04:00 UTC; next_run_at = now() computes the first snapshot at deploy
insert into jobs.schedules(name, cron, next_run_at) values ('core.refresh_daily_report', '30 3 * * *', now()) on conflict (name) do nothing;
