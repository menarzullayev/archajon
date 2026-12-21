-- daily retention of ops.incidents (see 0080); the worker's handler loops in batches
insert into jobs.schedules(name, cron, next_run_at) values ('ops.incident_purge', '40 3 * * *', now()) on conflict (name) do nothing;
