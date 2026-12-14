insert into core.users(id, first_name) values (9701, 'U');
insert into core.trees(id, owner_id, title, topic) values ('00000000-0000-0000-0000-0000000097a1', 9701, 'T', 'friends');
insert into core.tree_events(tree_id, kind, created_at) values
  ('00000000-0000-0000-0000-0000000097a1', 'guess', now() - interval '10 years'), ('00000000-0000-0000-0000-0000000097a1', 'guess', now() - interval '5 months'), ('00000000-0000-0000-0000-0000000097a1', 'guess', now());
insert into jobs.jobs(user_id, kind, params, idempotency_key) values (9701, 'poem', '{}', 'up16');
insert into jobs.job_events(job_id, kind, at) select id, 'queued', t from jobs.jobs, (values (now() - interval '10 years'), (now() - interval '5 months'), (now())) v(t) where idempotency_key = 'up16';
create table public.upgrade16_expect as select
  (select count(*) from core.tree_events) as te_n, (select sum(id) from core.tree_events) as te_sum, (select max(id) from core.tree_events) as te_max,
  (select count(*) from jobs.job_events) as je_n, (select sum(id) from jobs.job_events) as je_sum, (select max(id) from jobs.job_events) as je_max;
