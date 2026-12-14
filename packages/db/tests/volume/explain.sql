-- Query-plan checks at volume. Each row: name, mode, SQL, max milliseconds, and whether a sequential scan of a big table is allowed.
-- Prints a report and FAILS (non-zero exit) if any query is slower than its limit or scans a big table it should reach by index.
\set ON_ERROR_STOP on
create or replace function public.vol_run(p_mode text, p_sql text, out ms numeric, out seq_tables text) language plpgsql as $$
declare plan jsonb; t0 timestamptz;
begin
  if p_mode = 'explain' then
    execute 'explain (analyze, verbose, format json) ' || p_sql into plan;
    ms := round((plan -> 0 ->> 'Execution Time')::numeric, 1);
    select string_agg(distinct x ->> 'Relation Name', ',') into seq_tables
      from jsonb_path_query(plan, '$.** ? (@."Node Type" == "Seq Scan")') x
      where (select reltuples from pg_class where oid = format('%I.%I', x ->> 'Schema', x ->> 'Relation Name')::regclass) > 50000;
  else
    t0 := clock_timestamp(); execute p_sql; ms := round(extract(epoch from clock_timestamp() - t0) * 1000, 1); seq_tables := null;
  end if;
end $$;

create temp table q(n serial, name text, mode text, sql text, max_ms numeric, seq_ok boolean default false);
insert into q(name, mode, sql, max_ms, seq_ok) values
 ('tree of the caller (/trees/me)', 'explain', $$select id from core.trees where owner_id = 424242 and kind = 'personal' and deleted_at is null$$, 20, false),
 ('ornaments, ordinary tree', 'explain', $$select display_name, score, created_at from core.guesses where tree_id = (select id from tid where owner = 777) and deleted_at is null order by score desc, created_at, id limit 50$$, 20, false),
 ('ornaments, hot tree (50k guesses)', 'explain', $$select display_name, score, created_at from core.guesses where tree_id = (select id from tid where owner = 1) and deleted_at is null order by score desc, created_at, id limit 50$$, 50, false),
 ('guess count, hot tree', 'explain', $$select count(*) from core.guesses where tree_id = (select id from tid where owner = 1) and deleted_at is null$$, 100, false),
 ('already guessed? (tree, guesser)', 'explain', $$select 1 from core.guesses where tree_id = (select id from tid where owner = 777) and guesser_id = 55 and deleted_at is null$$, 20, false),
 ('guesses made by me (friends scope)', 'explain', $$select m2.owner_id from core.guesses g2 join core.trees m2 on m2.id = g2.tree_id where g2.guesser_id = 424242 and g2.deleted_at is null and m2.deleted_at is null$$, 50, false),
 ('guesses on my tree (friends scope)', 'explain', $$select g1.guesser_id from core.guesses g1 join core.trees m on m.id = g1.tree_id where m.owner_id = 777 and g1.deleted_at is null and m.deleted_at is null$$, 50, false),
 ('leaderboard: friends board of a very active user (live)', 'explain', $$select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, count(g.id)::int as guess_count from core.trees t join core.users u on u.id = t.owner_id left join core.guesses g on g.tree_id = t.id and g.deleted_at is null where t.kind = 'personal' and t.deleted_at is null and t.owner_id in (select g1.guesser_id from core.guesses g1 join core.trees m on m.id = g1.tree_id where m.owner_id = 999999 and g1.deleted_at is null and m.deleted_at is null union select m2.owner_id from core.guesses g2 join core.trees m2 on m2.id = g2.tree_id where g2.guesser_id = 999999 and g2.deleted_at is null and m2.deleted_at is null union select referrer_id from core.users where id = 999999 and referrer_id is not null union select id from core.users where referrer_id = 999999 union select 999999::bigint) group by t.id, u.id order by guess_count desc, t.created_at, t.id limit 20$$, 3000, true),
 ('leaderboard: day', 'explain', $$select t.id, count(*)::int as guess_count from core.guesses g join core.trees t on t.id = g.tree_id join core.users u on u.id = t.owner_id where g.created_at >= now() - interval '1 day' and t.kind = 'personal' and g.deleted_at is null and t.deleted_at is null group by t.id, u.id order by guess_count desc, t.id limit 20$$, 1500, true),
 ('leaderboard: region', 'explain', $$select t.id, count(g.id)::int as guess_count from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null left join core.guesses g on g.tree_id = t.id and g.deleted_at is null where u.region = 'samarqand' group by t.id, u.id order by guess_count desc, t.id limit 20$$, 3000, true),
 ('letters of my tree', 'explain', $$select l.id from core.letters l left join core.guesses g on g.tree_id = l.tree_id and g.guesser_id = l.author_id and g.deleted_at is null join core.users u on u.id = l.author_id where l.tree_id = (select id from tid where owner = 777) and l.deleted_at is null order by l.created_at, l.id limit 500$$, 20, false),
 ('notifications due', 'explain', $$select id from core.notifications where status = 'pending' and send_after <= now() order by send_after limit 100 for update skip locked$$, 20, false),
 ('ledger history of one user', 'explain', $$select * from ledger.entries where user_id = 424242 order by id desc limit 50$$, 20, false),
 ('audit by target', 'explain', $$select * from core.audit_log where target_kind = 'user' and target_id = '5150' order by id desc limit 20$$, 50, false),
 ('analytics events by name and day', 'explain', $$select count(*) from analytics.events where name = 'app.open' and at >= now() - interval '1 day'$$, 500, true),
 ('outbox claim (100)', 'time', $$select count(*) from core.outbox_claim('bench', 100)$$, 100, false),
 ('job claim (5)', 'time', $$select count(*) from jobs.claim('bench', 5)$$, 100, false),
 ('apply_entry on an existing account', 'time', $$select * from ledger.apply_entry(777, 1, 'signup_bonus', null, 'vol-apply-1')$$, 50, false),
 ('is_banned', 'time', $$select core.is_banned(5000)$$, 20, false),
 ('analytics rollup of today', 'time', $$select analytics.rollup_day(current_date)$$, 5000, false),
 ('core.purge_expired(): nothing old yet', 'time', $$select * from core.purge_expired()$$, 2000, false),
 ('core.purge_expired(): a normal day', 'time', $$insert into core.notifications(user_id, kind, dedupe_key, status, created_at) select 1 + g, 'guess', 'day-' || g, 'sent', now() - interval '31 days' from generate_series(1, 20000) g; select * from core.purge_expired()$$, 2000, false),
 ('leaderboard cache: refresh of every board', 'time', $$select * from core.refresh_leaderboard()$$, 30000, false),
 ('leaderboard: day, from the cache', 'explain', $$select t.id, t.title, t.level, u.first_name, t.owner_id, lc.guess_count from core.leaderboard_cache lc join core.trees t on t.id = lc.tree_id and t.deleted_at is null join core.users u on u.id = t.owner_id where lc.scope = 'day' and lc.scope_value = '' and lc.computed_at > now() - interval '15 minutes' order by lc.rank limit 20$$, 20, false),
 ('leaderboard: region, from the cache', 'explain', $$select t.id, t.title, t.level, u.first_name, t.owner_id, lc.guess_count from core.leaderboard_cache lc join core.trees t on t.id = lc.tree_id and t.deleted_at is null join core.users u on u.id = t.owner_id where lc.scope = 'region' and lc.scope_value = 'samarqand' and lc.computed_at > now() - interval '15 minutes' order by lc.rank limit 20$$, 20, false),
 ('group membership check', 'time', $$select core.is_member(-1001, 777)$$, 20, false),
 ('core.purge_soft_deleted()', 'time', $$select * from core.purge_soft_deleted()$$, 5000, false),
 ('request deletion + process (a user with data)', 'time', $$select core.request_deletion(777); select core.process_deletion(777, true)$$, 1000, false);

create temp table res as select q.*, null::numeric as ms, null::text as seq_tables from q limit 0;
do $$
declare r record; o record; bad int := 0;
begin
  for r in select * from q order by n loop
    -- run twice: the first run warms the cache, the second is what a steady-state request sees
    if r.mode = 'explain' then perform * from public.vol_run(r.mode, r.sql); end if;
    select * into o from public.vol_run(r.mode, r.sql);
    insert into res(n, name, mode, sql, max_ms, seq_ok, ms, seq_tables) values (r.n, r.name, r.mode, r.sql, r.max_ms, r.seq_ok, o.ms, o.seq_tables);
    if o.ms > r.max_ms or (o.seq_tables is not null and not r.seq_ok) then bad := bad + 1; end if;
  end loop;
  raise notice 'slow-or-seqscan queries: %', bad;
end $$;
select rpad(name, 48) as query, lpad(ms::text, 9) as ms, lpad(max_ms::text, 7) as limit_ms, coalesce(seq_tables, '') as seq_scan_on_big_table,
       case when ms > max_ms then 'SLOW' when seq_tables is not null and not seq_ok then 'SEQSCAN' else 'ok' end as verdict from res order by n;
do $$ begin
  if exists (select 1 from res where ms > max_ms or (seq_tables is not null and not seq_ok)) then raise exception 'VOLUME CHECK FAILED'; end if;
  raise notice 'VOLUME CHECK PASS';
end $$;
