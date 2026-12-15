-- 0035 ARCHA.47 (W4): the owner's daily report. One read-only aggregate over core: no person is named, no text, no id (only counts and source codes).
-- Test accounts are NOT excluded (ARCHA.46). "Active" = did at least one thing: created a tree, guessed, or wrote a wish; "active 2+ days" =
-- did something on at least two different Tashkent days (Go/No-Go criterion 4). Sources: users without a source code are grouped as '-'.
create function core.daily_report() returns jsonb language sql stable as $$
  with
  act as (
    select owner_id as uid, created_at as at from core.trees where kind = 'personal' and deleted_at is null
    union all select guesser_id, created_at from core.guesses where deleted_at is null
    union all select author_id, created_at from core.letters
  ),
  per_user as (select uid, count(distinct (at at time zone 'Asia/Tashkent')::date) as days, bool_or(at > now() - interval '24 hours') as h24 from act group by uid),
  su as (select u.id as uid, u.created_at, coalesce(us.source, '-') as source from core.users u left join core.user_sources us on us.user_id = u.id),
  by_src as (
    select su.source,
      count(*)::int as users, (count(*) filter (where su.created_at > now() - interval '24 hours'))::int as users24,
      (select count(*)::int from core.trees t join su s2 on s2.uid = t.owner_id where s2.source = su.source and t.kind = 'personal' and t.deleted_at is null) as trees,
      (select count(*)::int from core.guesses g join su s2 on s2.uid = g.guesser_id where s2.source = su.source and g.deleted_at is null) as guesses,
      (select count(*)::int from core.source_purchases sp join su s2 on s2.uid = sp.user_id where s2.source = su.source and sp.refunded_at is null) as purchases
    from su group by su.source
  )
  select jsonb_build_object(
    'users', jsonb_build_object('total', (select count(*) from core.users), 'h24', (select count(*) from core.users where created_at > now() - interval '24 hours')),
    'trees', jsonb_build_object('total', (select count(*) from core.trees where kind = 'personal' and deleted_at is null), 'h24', (select count(*) from core.trees where kind = 'personal' and deleted_at is null and created_at > now() - interval '24 hours')),
    'guesses', jsonb_build_object('total', (select count(*) from core.guesses where deleted_at is null), 'h24', (select count(*) from core.guesses where deleted_at is null and created_at > now() - interval '24 hours')),
    'active', jsonb_build_object('total', (select count(*) from per_user), 'h24', (select count(*) from per_user where h24), 'twoDays', (select count(*) from per_user where days >= 2)),
    'wishes', jsonb_build_object(
      'written', (select count(*) from core.letters), 'written24', (select count(*) from core.letters where created_at > now() - interval '24 hours'),
      'pending', (select count(*) from core.letters where opens_at > now()), 'opened', (select count(*) from core.letters where opens_at <= now()),
      'pushSent', (select count(*) from core.notifications where kind = 'letters_opened' and status = 'sent'),
      'pushWaiting', (select count(*) from core.notifications where kind = 'letters_opened' and status in ('pending','sending')),
      'pushFailed', (select count(*) from core.notifications where kind = 'letters_opened' and status in ('failed','blocked'))),
    'errors', jsonb_build_object(
      'failedSchedules', (select count(*) from core.admin_schedules() where last_status = 'failed'),
      'notificationsFailed24h', (select count(*) from core.notifications where status = 'failed' and created_at > now() - interval '24 hours')),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', source, 'users', users, 'users24', users24, 'trees', trees, 'guesses', guesses, 'purchases', purchases)
                          order by (source like 'beta\_%') desc, users desc, source) from (select * from by_src order by (source like 'beta\_%') desc, users desc, source limit 25) x), '[]'::jsonb)
  );
$$;
