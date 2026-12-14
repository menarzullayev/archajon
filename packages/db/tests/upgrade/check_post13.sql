do $$
declare e record; mid_audit text; mid_ev text; nid bigint;
begin
  select * into e from public.upgrade_expect;
  assert (select count(*) from core.audit_log) = e.audit_n and (select sum(id) from core.audit_log) = e.audit_sum, 'audit rows and ids survived';
  assert (select count(*) from analytics.events) = e.ev_n and (select sum(id) from analytics.events) = e.ev_sum, 'event rows and ids survived';
  mid_audit := 'core.audit_log_' || to_char((now() - interval '5 months') at time zone 'UTC', 'YYYY_MM');
  mid_ev := 'analytics.events_' || to_char((now() - interval '5 months') at time zone 'UTC', 'YYYY_MM');
  assert (select tableoid::regclass::text from core.audit_log where action = 'up.mid') = mid_audit, 'old audit row is in its month partition';
  assert (select tableoid::regclass::text from analytics.events where name = 'up.mid') = mid_ev, 'old event is in its month partition';
  assert (select tableoid::regclass::text from core.audit_log where action = 'up.old') = 'core.audit_log_default', 'a row older than 24 months sits in default';
  insert into core.audit_log(action) values ('up.next') returning id into nid;
  assert nid > e.audit_max, 'audit id sequence continues after the old table';
  insert into analytics.events(user_hash, name) values (repeat('2', 64), 'up.next') returning id into nid;
  assert nid > e.ev_max, 'event id sequence continues after the old table';
  assert to_regclass('core.audit_log_old') is null and to_regclass('analytics.events_old') is null, 'old tables are gone';
  assert not has_table_privilege('archajon_core', 'core.audit_log_default', 'DELETE'), 'append-only applies to partitions made by the upgrade';
  assert (select count(*) from jobs.schedules) = 10, 'schedules seeded';
  raise notice 'UPGRADE 0012 -> 0013 PASS';
end $$;
