do $$
declare e record; nid bigint; mid_te text; mid_je text;
begin
  select * into e from public.upgrade16_expect;
  assert (select count(*) from core.tree_events) = e.te_n and (select sum(id) from core.tree_events) = e.te_sum, 'tree events and ids survived';
  assert (select count(*) from jobs.job_events) = e.je_n and (select sum(id) from jobs.job_events) = e.je_sum, 'job events and ids survived';
  mid_te := 'core.tree_events_' || to_char((now() - interval '5 months') at time zone 'UTC', 'YYYY_MM');
  mid_je := 'jobs.job_events_' || to_char((now() - interval '5 months') at time zone 'UTC', 'YYYY_MM');
  assert exists (select 1 from core.tree_events where tableoid::regclass::text = mid_te), 'old tree event is in its month';
  assert exists (select 1 from jobs.job_events where tableoid::regclass::text = mid_je), 'old job event is in its month';
  assert (select count(*) from core.tree_events where tableoid::regclass::text = 'core.tree_events_default') = 1, 'a 10-year-old event sits in default';
  insert into core.tree_events(tree_id, kind) values ('00000000-0000-0000-0000-0000000097a1', 'guess') returning id into nid;
  assert nid > e.te_max, 'tree event ids continue';
  insert into jobs.job_events(job_id, kind) select id, 'done' from jobs.jobs where idempotency_key = 'up16' returning id into nid;
  assert nid > e.je_max, 'job event ids continue';
  assert to_regclass('core.tree_events_old') is null and to_regclass('jobs.job_events_old') is null, 'old tables are gone';
  assert not has_table_privilege('archajon_jobs', 'jobs.job_events_default', 'DELETE'), 'append-only applies to the new job-event partitions';
  assert (select count(*) from jobs.schedules) = 19, 'four more schedules';
  raise notice 'UPGRADE 0015 -> 0016 PASS';
end $$;
