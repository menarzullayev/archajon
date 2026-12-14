-- Synthetic volume for the query-plan checks: 1M users and personal trees, 3M guesses (+1 hot tree with ~50k), 500k letters,
-- 500k notifications, 300k outbox rows, 1M ledger accounts, 1.5M entries, 200k jobs, 500k audit rows, 1M analytics events.
-- Triggers and FK checks are off while loading (set-based speed); the data itself respects every CHECK and unique index.
\set ON_ERROR_STOP on
\timing off
set session_replication_role = replica;
set synchronous_commit = off;
set maintenance_work_mem = '1GB';

\echo STAGE users
insert into core.users(id, first_name, region, language_code, created_at, referrer_id, last_seen_at)
select g, 'User ' || g,
       (array['toshkent','samarqand','buxoro','fargona','andijon','namangan','xorazm','qashqadaryo','surxondaryo','navoiy','jizzax','sirdaryo','qoraqalpogiston','toshkent_v'])[1 + g % 14],
       (array['uz','ru','en'])[1 + g % 3], now() - (g % 30) * interval '1 day',
       case when g > 10 and g % 5 = 0 then g / 10 else null end, now() - (g % 7) * interval '1 hour'
from generate_series(1, 1000000) g;

\echo STAGE trees
insert into core.trees(id, owner_id, title, topic, created_at)
select gen_random_uuid(), g, 'Tree ' || g, 'friends', now() - (g % 30) * interval '1 day' from generate_series(1, 1000000) g;
create unlogged table tid as select owner_id as owner, id from core.trees;
alter table tid add primary key (owner);

\echo STAGE guesses
insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
select t.id, 1 + ((i % 1000000)::bigint * 104729 + (i / 1000000) * 7777) % 1000000, 'Guest ' || i, (i % 11)::smallint, '[]',
       now() - random() * interval '30 days'
from generate_series(0, 2999999) i join tid t on t.owner = 1 + (i % 1000000);
insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
select (select id from tid where owner = 1), g, 'Fan ' || g, (g % 11)::smallint, '[]', now() - random() * interval '30 days'
from generate_series(2, 50001) g on conflict do nothing;

-- one very active guesser: 20k guesses on 20k different trees (the "friends" leaderboard of this user is the heaviest live query)
insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
select t.id, 999999, 'Heavy', 5, '[]', now() - random() * interval '30 days' from tid t where t.owner between 2 and 20001 on conflict do nothing;

\echo STAGE letters
insert into core.letters(tree_id, author_id, body, hint_letter, created_at)
select t.id, 1 + (i::bigint * 31) % 1000000, 'Happy new year!', 'A', now() - random() * interval '30 days'
from generate_series(1, 500000) i join tid t on t.owner = i;

\echo STAGE notifications_outbox
insert into core.notifications(user_id, kind, dedupe_key, status, send_after, created_at)
select 1 + g % 1000000, 'guess', 'dk-' || g, case when g % 50 = 0 then 'pending' else 'sent' end,
       now() - random() * interval '60 minutes', now() - random() * interval '30 days'
from generate_series(1, 500000) g;
insert into core.outbox(topic, payload, created_at, processed_at)
select 'guess.submitted.v1', '{}', now() - random() * interval '30 days', case when g <= 299000 then now() else null end from generate_series(1, 300000) g;

\echo STAGE ledger
insert into ledger.accounts(user_id, balance) select g, 5 from generate_series(1, 1000000) g;
insert into ledger.entries(user_id, delta, balance_after, reason, idempotency_key, created_at)
select 1 + i % 1000000, 5, 5, 'signup_bonus', 'seed' || i, now() - random() * interval '30 days' from generate_series(1, 1500000) i;

\echo STAGE jobs_audit_events
insert into jobs.jobs(user_id, kind, params, state, idempotency_key, finished_at, created_at)
select 1 + g % 1000000, 'poem', '{}', 'done', 'vj' || g, now() - random() * interval '30 days', now() - random() * interval '30 days' from generate_series(1, 200000) g;
insert into jobs.jobs(user_id, kind, params, idempotency_key) select 1 + g, 'poem', '{}', 'vq' || g from generate_series(1, 100) g;
select core.ensure_audit_partitions(3, 0), analytics.ensure_event_partitions(3, 0);
insert into core.audit_log(at, actor_id, action, target_kind, target_id)
select now() - random() * interval '90 days', 1 + g % 1000, 'seed.event', 'user', (1 + g % 1000000)::text from generate_series(1, 500000) g;
insert into analytics.events(at, user_hash, name)
select now() - random() * interval '90 days', md5(g::text) || md5((g + 1)::text), (array['app.open','tree.create','guess.submit','share.tap'])[1 + g % 4] from generate_series(1, 1000000) g;
insert into core.user_bans(user_id, reason) select g * 200, 'seed ban' from generate_series(1, 5000) g;

reset session_replication_role;
\echo STAGE analyze
analyze;
select 'users' t, count(*) from core.users union all select 'guesses', count(*) from core.guesses union all select 'letters', count(*) from core.letters
 union all select 'entries', count(*) from ledger.entries union all select 'events', count(*) from analytics.events;
