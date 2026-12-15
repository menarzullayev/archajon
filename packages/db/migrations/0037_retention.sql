-- 0037 ARCHA.51c (W7): retention economy. Design: docs/ledger/RETENTION-DESIGN.md.
--   daily gift + streak, 3 daily tasks (progress computed from real events), tree-open counter for referral numbers.
-- Points are never written here: core remembers WHAT is owed (core.daily_claims, paid_at null) and the ledger books it under the key below;
-- the API pays at once, the worker's ledger.pay_rewards heals a claim whose payment failed (same path as achievements, 0021).

-- ===== ledger: two new credit reasons and their backstop limits (the real once-a-day rule lives in core). The UTC day can hold two local days, hence
-- room for two claims; the admin whitelist (system.ts) keeps every configured amount inside these limits: gift <= 5 + 7 per claim, task <= 2 per claim. =====
alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image','spend_ai_video',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement','spend_letter_unlock',
   'daily_gift','daily_task'));
insert into ledger.earn_limits(reason, per_user_per_day, max_per_event) values ('daily_gift', 30, 12), ('daily_task', 12, 2);

-- ===== config: amounts live here, never in code. Merged key by key over the defaults in core.retention_cfg() =====
insert into core.app_config(key, value) values
 ('retention.daily', '{"enabled":true,"gift":{"points":1,"milestones":{"3":1,"7":2,"14":3,"30":5},"cycle_days":30,"require_tree":true},"tasks":{"points":1,"targets":{"guess_1":1,"guess_3":3,"friend_guessed":1,"friends_guessed_3":3,"wish_1":1,"high_score":1}}}');

create function core.retention_cfg() returns jsonb language sql stable as $$
  select coalesce(core.get_config('retention.daily'), '{"enabled":true,"gift":{"points":1,"milestones":{"3":1,"7":2,"14":3,"30":5},"cycle_days":30,"require_tree":true},"tasks":{"points":1,"targets":{"guess_1":1,"guess_3":3,"friend_guessed":1,"friends_guessed_3":3,"wish_1":1,"high_score":1}}}'::jsonb)
$$;

-- ===== state =====
-- One row per person: the streak. last_day is the user's LOCAL date of the last gift; last_at the real moment (zone-change guard).
create table core.daily_streaks (
  user_id  bigint primary key references core.users(id) on delete cascade,
  streak   integer not null check (streak >= 1),
  best     integer not null check (best >= streak),
  last_day date not null,
  last_at  timestamptz not null default now()
);
-- Everything ever granted. unique(user, kind, day, code): a day can be claimed once, whatever the clock or the zone does afterwards.
create table core.daily_claims (
  id         bigserial primary key,
  user_id    bigint not null references core.users(id) on delete cascade,
  kind       text not null check (kind in ('gift','task')),
  day        date not null,
  code       text not null default '' check ((kind = 'gift') = (code = '')),
  points     integer not null check (points between 1 and 100),
  streak     integer check (streak is null or streak >= 1),
  created_at timestamptz not null default now(),
  paid_at    timestamptz,
  unique (user_id, kind, day, code)
);
create index daily_claims_unpaid_idx on core.daily_claims(id) where paid_at is null;
create index daily_claims_user_idx on core.daily_claims(user_id, created_at desc);
-- who opened whose tree (one row per pair, first time only). Only counts leave the database.
create table core.tree_opens (
  tree_id    uuid not null references core.trees(id) on delete cascade,
  viewer_id  bigint not null references core.users(id) on delete cascade,
  opened_at  timestamptz not null default now(),
  primary key (tree_id, viewer_id)
);
create index tree_opens_viewer_idx on core.tree_opens(viewer_id);

-- ===== the daily tasks =====
-- Six tasks, three a day: day number mod 6 picks the start, then steps 0, 1 and 3 (always a mix of solo and social tasks, never a repeat).
create function core.daily_task_codes(p_day date) returns text[] language sql immutable as $$
  select array[p[1 + o], p[1 + (o + 1) % 6], p[1 + (o + 3) % 6]]
    from (select array['guess_1','friend_guessed','guess_3','wish_1','friends_guessed_3','high_score'] as p, ((p_day - date '2026-01-01') % 6 + 6) % 6 as o) s
$$;

-- Progress from CONFIRMED events only, inside the user's local day [p_day, p_day + 1) in p_tz. Deleted guesses, deleted trees, blocked or
-- erased people and moderated wishes do not count; a wish counts once per tree.
create function core.daily_task_progress(p_user bigint, p_code text, p_day date, p_tz text) returns integer language plpgsql stable as $$
declare a timestamptz := p_day::timestamp at time zone p_tz; b timestamptz := (p_day + 1)::timestamp at time zone p_tz; n integer;
begin
  if p_code in ('guess_1', 'guess_3') then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id
     where g.guesser_id = p_user and g.deleted_at is null and t.deleted_at is null and t.owner_id <> p_user and g.created_at >= a and g.created_at < b;
  elsif p_code in ('friend_guessed', 'friends_guessed_3') then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id join core.users u on u.id = g.guesser_id
     where t.owner_id = p_user and t.deleted_at is null and g.guesser_id <> p_user and g.deleted_at is null
       and u.deleted_at is null and u.banned_at is null and g.created_at >= a and g.created_at < b;
  elsif p_code = 'wish_1' then
    select count(distinct l.tree_id) into n from core.letters l join core.trees t on t.id = l.tree_id
     where l.author_id = p_user and l.deleted_at is null and not l.removed_by_moderation and t.deleted_at is null and t.owner_id <> p_user and l.created_at >= a and l.created_at < b;
  elsif p_code = 'high_score' then
    select count(*) into n from core.guesses g join core.trees t on t.id = g.tree_id
     where g.guesser_id = p_user and g.deleted_at is null and t.deleted_at is null and t.owner_id <> p_user and g.score >= 7 and g.created_at >= a and g.created_at < b;
  else
    raise exception 'AJ_TASK_NOT_TODAY' using errcode = 'AJ011';
  end if;
  return n;
end $$;

-- ===== read: everything the Tasks screen and the result screen need, in one call =====
create function core.daily_state(p_user bigint) returns jsonb language plpgsql stable as $$
declare
  cfg jsonb := core.retention_cfg(); tz text; today date; st core.daily_streaks; v_has_tree boolean;
  eff integer := 0; nxt integer; cyc integer; bonus integer := 0; claimed boolean; codes text[]; c text; tasks jsonb := '[]'; pr integer; tg integer;
  cl boolean; ms jsonb;
begin
  select timezone into tz from core.users where id = p_user and deleted_at is null;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ011'; end if;
  today := (now() at time zone tz)::date;
  select * into st from core.daily_streaks where user_id = p_user;
  if found and st.last_day >= today - 1 then eff := st.streak; end if;
  claimed := found and st.last_day >= today;
  nxt := case when claimed then eff else eff + 1 end;
  cyc := (cfg #>> '{gift,cycle_days}')::int;
  bonus := coalesce((cfg #>> array['gift', 'milestones', (((nxt - 1) % cyc) + 1)::text])::int, 0);
  select exists(select 1 from core.trees where owner_id = p_user and kind = 'personal' and deleted_at is null) into v_has_tree;
  codes := core.daily_task_codes(today);
  foreach c in array codes loop
    tg := (cfg #>> array['tasks', 'targets', c])::int;
    pr := least(tg, core.daily_task_progress(p_user, c, today, tz));
    cl := exists(select 1 from core.daily_claims where user_id = p_user and kind = 'task' and day = today and code = c);
    tasks := tasks || jsonb_build_object('code', c, 'target', tg, 'progress', pr, 'points', (cfg #>> '{tasks,points}')::int,
                                         'state', case when cl then 'claimed' when pr >= tg then 'claimable' else 'open' end);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('days', k::int, 'bonus', v::int) order by k::int), '[]') into ms from jsonb_each_text(cfg #> '{gift,milestones}') as m(k, v);
  return jsonb_build_object(
    'enabled', (cfg ->> 'enabled')::boolean, 'day', today, 'timezone', tz,
    'gift', jsonb_build_object('claimed', claimed, 'claimable', not claimed and ((cfg #>> '{gift,require_tree}')::boolean is not true or v_has_tree),
                               'needsTree', not v_has_tree and (cfg #>> '{gift,require_tree}')::boolean is true,
                               'streak', eff, 'best', coalesce(st.best, 0), 'points', (cfg #>> '{gift,points}')::int + bonus, 'bonus', bonus, 'milestones', ms),
    'tasks', tasks);
end $$;

-- ===== write: the daily gift =====
-- One transaction, the user row locked: two taps at once are served one after the other, the second finds the day taken.
create function core.claim_daily_gift(p_user bigint) returns jsonb language plpgsql as $$
declare
  cfg jsonb := core.retention_cfg(); tz text; tzat timestamptz; today date; st core.daily_streaks; v_found boolean; new_streak integer; bonus integer; pts integer;
begin
  select timezone, tz_changed_at into tz, tzat from core.users where id = p_user and deleted_at is null and banned_at is null for update;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ011'; end if;
  if (cfg ->> 'enabled')::boolean is not true then raise exception 'AJ_FEATURE_OFF' using errcode = 'AJ011'; end if;
  today := (now() at time zone tz)::date;
  select * into st from core.daily_streaks where user_id = p_user for update;
  v_found := found;
  if v_found and st.last_day >= today then raise exception 'AJ_ALREADY_CLAIMED' using errcode = 'AJ011'; end if;
  -- the zone changed after the last gift and 24 h have not passed: the "new day" may be only a different zone, so wait for the real day
  if v_found and tzat is not null and tzat > st.last_at and now() < st.last_at + interval '24 hours' then raise exception 'AJ_CLAIM_TOO_SOON' using errcode = 'AJ011'; end if;
  if (cfg #>> '{gift,require_tree}')::boolean is true and not exists(select 1 from core.trees where owner_id = p_user and kind = 'personal' and deleted_at is null) then
    raise exception 'AJ_TREE_REQUIRED' using errcode = 'AJ011';
  end if;
  new_streak := case when v_found and st.last_day = today - 1 then st.streak + 1 else 1 end;
  bonus := coalesce((cfg #>> array['gift', 'milestones', (((new_streak - 1) % (cfg #>> '{gift,cycle_days}')::int) + 1)::text])::int, 0);
  pts := (cfg #>> '{gift,points}')::int + bonus;
  insert into core.daily_streaks(user_id, streak, best, last_day, last_at) values (p_user, new_streak, new_streak, today, now())
    on conflict (user_id) do update set streak = excluded.streak, best = greatest(core.daily_streaks.best, excluded.streak), last_day = excluded.last_day, last_at = excluded.last_at;
  insert into core.daily_claims(user_id, kind, day, points, streak) values (p_user, 'gift', today, pts, new_streak);
  return jsonb_build_object('points', pts, 'bonus', bonus, 'streak', new_streak, 'day', today);
end $$;

-- ===== write: a daily task =====
create function core.claim_daily_task(p_user bigint, p_code text) returns jsonb language plpgsql as $$
declare cfg jsonb := core.retention_cfg(); tz text; tzat timestamptz; today date; tg integer; pts integer;
begin
  select timezone, tz_changed_at into tz, tzat from core.users where id = p_user and deleted_at is null and banned_at is null for update;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ011'; end if;
  if (cfg ->> 'enabled')::boolean is not true then raise exception 'AJ_FEATURE_OFF' using errcode = 'AJ011'; end if;
  today := (now() at time zone tz)::date;
  if not (p_code = any (core.daily_task_codes(today))) then raise exception 'AJ_TASK_NOT_TODAY' using errcode = 'AJ011'; end if;
  if exists(select 1 from core.daily_claims where user_id = p_user and kind = 'task' and day = today and code = p_code) then raise exception 'AJ_ALREADY_CLAIMED' using errcode = 'AJ011'; end if;
  -- a zone change in the last 24 h could open a second "today": then at most three task claims in any 24 hours
  if tzat is not null and tzat > now() - interval '24 hours'
     and (select count(*) from core.daily_claims where user_id = p_user and kind = 'task' and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'AJ_CLAIM_TOO_SOON' using errcode = 'AJ011';
  end if;
  tg := (cfg #>> array['tasks', 'targets', p_code])::int;
  if core.daily_task_progress(p_user, p_code, today, tz) < tg then raise exception 'AJ_TASK_INCOMPLETE' using errcode = 'AJ011'; end if;
  pts := (cfg #>> '{tasks,points}')::int;
  insert into core.daily_claims(user_id, kind, day, code, points) values (p_user, 'task', today, p_code, pts);
  return jsonb_build_object('points', pts, 'code', p_code, 'day', today);
end $$;

-- ===== pay path: the worker finds unpaid claims through the same two functions as achievements and marathons =====
create or replace function core.pending_rewards(p_limit integer default 200)
returns table(kind text, user_id bigint, ref text, points integer, key text) language sql stable as $$
  (select 'achievement'::text, ua.user_id, ua.code, a.reward_points, 'ach:' || ua.user_id || ':' || ua.code
     from core.user_achievements ua join core.achievements a on a.code = ua.code
    where ua.paid_at is null and a.reward_points > 0
    order by ua.earned_at limit p_limit)
  union all
  (select 'marathon'::text, r.user_id, r.marathon_id::text, r.reward_points, 'marathon:' || r.marathon_id || ':' || r.user_id
     from core.marathon_results r join core.marathons m on m.id = r.marathon_id
    where r.paid_at is null and r.reward_points > 0 and m.status in ('closed', 'paid')
    order by r.marathon_id, r.rank limit p_limit)
  union all
  (select case d.kind when 'gift' then 'daily_gift' else 'daily_task' end, d.user_id, d.day::text || case when d.code = '' then '' else ':' || d.code end, d.points,
          'daily:' || d.kind || ':' || d.user_id || ':' || d.day::text || case when d.code = '' then '' else ':' || d.code end
     from core.daily_claims d where d.paid_at is null order by d.id limit p_limit);
$$;

create or replace function core.mark_reward_paid(p_kind text, p_user bigint, p_ref text) returns boolean language plpgsql as $$
declare n integer;
begin
  if p_kind = 'achievement' then
    update core.user_achievements set paid_at = now() where user_id = p_user and code = p_ref and paid_at is null;
    get diagnostics n = row_count;
  elsif p_kind = 'marathon' then
    update core.marathon_results set paid_at = now() where user_id = p_user and marathon_id = p_ref::bigint and paid_at is null;
    get diagnostics n = row_count;
    update core.marathons m set status = 'paid'
     where m.id = p_ref::bigint and m.status = 'closed'
       and not exists (select 1 from core.marathon_results r where r.marathon_id = m.id and r.paid_at is null and r.reward_points > 0);
  elsif p_kind in ('daily_gift', 'daily_task') then
    -- ref = '<day>' for a gift, '<day>:<code>' for a task
    update core.daily_claims set paid_at = now()
     where user_id = p_user and paid_at is null and kind = case p_kind when 'daily_gift' then 'gift' else 'task' end
       and day = split_part(p_ref, ':', 1)::date and code = coalesce(nullif(split_part(p_ref, ':', 2), ''), '');
    get diagnostics n = row_count;
  else
    raise exception 'unknown reward kind %', p_kind;
  end if;
  return n > 0;
end $$;

-- ===== referral numbers (counts only) =====
-- opened: different people who opened my tree (counted from this migration on); joined: accounts created through my link (core.users.referrer_id,
-- the only per-person attribution: user_sources keeps just the code 'ref', never the id); guessed / treeLevels: what those people did.
create function core.referral_stats(p_user bigint) returns jsonb language sql stable as $$
  with j as (select id from core.users where referrer_id = p_user and deleted_at is null),
  lv as (select t.level, count(*)::int n from core.trees t join j on j.id = t.owner_id where t.kind = 'personal' and t.deleted_at is null group by t.level)
  select jsonb_build_object(
    'opened', (select count(distinct o.viewer_id) from core.tree_opens o join core.trees t on t.id = o.tree_id join core.users v on v.id = o.viewer_id where t.owner_id = p_user and v.deleted_at is null),
    'joined', (select count(*) from j),
    'guessed', (select count(*) from j where exists(select 1 from core.guesses g where g.guesser_id = j.id and g.deleted_at is null)),
    'treeLevels', jsonb_build_object('plain', coalesce((select n from lv where level = 'plain'), 0), 'silver', coalesce((select n from lv where level = 'silver'), 0),
                                     'gold', coalesce((select n from lv where level = 'gold'), 0), 'diamond', coalesce((select n from lv where level = 'diamond'), 0)));
$$;

-- first open only; the owner opening their own tree is not an open
create function core.record_tree_open(p_tree uuid, p_viewer bigint) returns boolean language plpgsql as $$
declare n integer;
begin
  insert into core.tree_opens(tree_id, viewer_id) select t.id, p_viewer from core.trees t where t.id = p_tree and t.owner_id <> p_viewer and t.deleted_at is null
    on conflict do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- account deletion removes the person's retention rows in the same transaction (the ledger entries stay: they are the financial record)
create function core.erase_user_retention() returns trigger language plpgsql as $$
begin
  delete from core.daily_claims where user_id = new.id;
  delete from core.daily_streaks where user_id = new.id;
  delete from core.tree_opens where viewer_id = new.id;
  return new;
end $$;
create trigger users_erase_retention after update of deleted_at on core.users
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function core.erase_user_retention();
