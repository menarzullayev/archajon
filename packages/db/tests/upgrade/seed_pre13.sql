-- rows written under schema 0012 (before partitioning), to prove 0013 keeps them
insert into core.audit_log(at, action, target_id) values
  (now() - interval '10 years', 'up.old', 'u1'), (now() - interval '5 months', 'up.mid', 'u2'), (now(), 'up.now', 'u3');
insert into analytics.events(at, user_hash, name) values
  (now() - interval '10 years', repeat('1', 64), 'up.old'), (now() - interval '5 months', repeat('1', 64), 'up.mid'), (now(), repeat('1', 64), 'up.now');
create table public.upgrade_expect as select
  (select count(*) from core.audit_log) as audit_n, (select max(id) from core.audit_log) as audit_max,
  (select count(*) from analytics.events) as ev_n, (select max(id) from analytics.events) as ev_max,
  (select sum(id) from core.audit_log) as audit_sum, (select sum(id) from analytics.events) as ev_sum;
