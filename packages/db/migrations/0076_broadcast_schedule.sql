-- 0076 broadcast tick schedule (B4 item 6): runs core.broadcast_tick every minute; the worker maps the name to the statement
insert into jobs.schedules(name, cron, next_run_at) values ('core.broadcast_tick', '* * * * *', now()) on conflict (name) do nothing;
