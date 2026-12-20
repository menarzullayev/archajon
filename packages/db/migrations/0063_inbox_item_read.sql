-- 0063: per-item read state and reward actions (owner decision 105, 2026-12-21).
-- Read state was one timestamp (inbox_state.read_upto): tapping one item could not clear only that item, and the daily gift
-- and finished tasks were synthesized unread until claimed, so the bell never cleared. Now every item has its own read row,
-- and a reward is a stored item with an action status (pending while claimable, completed once claimed, expired when the day passed).

-- 1) rewards become stored items: one per kind and day
alter table core.inbox_events
  add column reward_day date,
  add column action_status text not null default 'none' check (action_status in ('none', 'pending', 'completed', 'expired'));
alter table core.inbox_events drop constraint inbox_events_kind_check;
alter table core.inbox_events add constraint inbox_events_kind_check
  check (kind in ('friend_guessed', 'new_letter', 'tier_up', 'rank_up', 'gift_ready', 'task_ready'));
alter table core.inbox_events add constraint inbox_events_reward_day_check
  check ((kind in ('gift_ready', 'task_ready')) = (reward_day is not null));
create unique index inbox_events_reward_once on core.inbox_events(user_id, kind, reward_day) where reward_day is not null;

-- 2) per-item read state: item_key is 'e<id>' (a stored event) or 'n<id>' (app news)
create table core.inbox_reads (
  user_id     bigint not null references core.users(id) on delete cascade,
  item_key    text not null check (item_key ~ '^[en][0-9]{1,18}$'),
  read_at     timestamptz not null default now(),
  primary key (user_id, item_key)
);

-- keep what was read before: everything up to the old read_upto counts as read
insert into core.inbox_reads(user_id, item_key)
  select s.user_id, 'e' || e.id from core.inbox_state s join core.inbox_events e on e.user_id = s.user_id and e.created_at <= s.read_upto
  where s.read_upto > '-infinity'::timestamptz
  on conflict do nothing;
insert into core.inbox_reads(user_id, item_key)
  select s.user_id, 'n' || a.id from core.inbox_state s join core.app_news a on a.created_at <= s.read_upto and a.active
  where s.read_upto > '-infinity'::timestamptz
  on conflict do nothing;
alter table core.inbox_state drop column read_upto;

-- 3) the feed: `read` per item, `unread` counts every visible item without a read row (not only the page)
create or replace function core.inbox_feed(p_user bigint, p_limit integer default 50) returns jsonb language sql stable as $$
  with ev as (
    select 'e' || n.id as id, n.kind, n.created_at as at, n.value, n.action_status as status,
           g.display_name as name, g.name_hidden as hidden, g.score::int as score, coalesce(g.tree_id, l.tree_id) as tree_id
    from core.inbox_events n
    left join core.guesses g on g.id = n.guess_id
    left join core.letters l on l.id = n.letter_id
    where n.user_id = p_user
      and (n.guess_id is null or g.deleted_at is null)
    union all
    select 'n' || a.id, 'news', a.created_at, null, 'none', null, null, null, null
    from core.app_news a where a.active
  ),
  page as (
    select ev.*, exists (select 1 from core.inbox_reads r where r.user_id = p_user and r.item_key = ev.id) as is_read
    from ev order by at desc, id desc limit p_limit
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'at', p.at, 'value', p.value, 'name', p.name, 'hidden', p.hidden,
                         'score', p.score, 'treeId', p.tree_id, 'read', p.is_read, 'actionStatus', p.status) order by p.at desc, p.id desc) from page p), '[]'::jsonb),
    'unread', (select count(*) from ev where not exists (select 1 from core.inbox_reads r where r.user_id = p_user and r.item_key = ev.id))::int);
$$;

-- 4) read: one item (false when the item is not the caller's: another person's item cannot be marked), or everything
create or replace function core.inbox_mark_one(p_user bigint, p_key text) returns boolean language plpgsql as $$
declare ok boolean;
begin
  if substr(p_key, 1, 1) = 'e' then
    select exists (select 1 from core.inbox_events e left join core.guesses g on g.id = e.guess_id
                   where e.id = substr(p_key, 2)::bigint and e.user_id = p_user and (e.guess_id is null or g.deleted_at is null)) into ok;
  else
    select exists (select 1 from core.app_news a where a.id = substr(p_key, 2)::bigint and a.active) into ok;
  end if;
  if ok then insert into core.inbox_reads(user_id, item_key) values (p_user, p_key) on conflict do nothing; end if;
  return ok;
end $$;

create or replace function core.inbox_mark_all(p_user bigint) returns void language sql as $$
  insert into core.inbox_reads(user_id, item_key)
  select p_user, 'e' || n.id from core.inbox_events n left join core.guesses g on g.id = n.guess_id
  where n.user_id = p_user and (n.guess_id is null or g.deleted_at is null)
  union all
  select p_user, 'n' || a.id from core.app_news a where a.active
  on conflict do nothing;
$$;
drop function core.inbox_mark_read(bigint);

-- 5) rewards for today: pending while claimable, completed once not; an earlier day still pending has expired.
-- Called by the API on each feed read; writes only when the state changes.
create function core.inbox_sync_rewards(p_user bigint, p_day date, p_gift boolean, p_tasks boolean) returns void language plpgsql as $$
begin
  if p_gift then
    insert into core.inbox_events(user_id, kind, reward_day, action_status)
      select p_user, 'gift_ready', p_day, 'pending'
      where not exists (select 1 from core.inbox_events where user_id = p_user and kind = 'gift_ready' and reward_day = p_day);
  else
    update core.inbox_events set action_status = 'completed' where user_id = p_user and kind = 'gift_ready' and reward_day = p_day and action_status = 'pending';
  end if;
  if p_tasks then
    insert into core.inbox_events(user_id, kind, reward_day, action_status)
      select p_user, 'task_ready', p_day, 'pending'
      where not exists (select 1 from core.inbox_events where user_id = p_user and kind = 'task_ready' and reward_day = p_day);
  else
    update core.inbox_events set action_status = 'completed' where user_id = p_user and kind = 'task_ready' and reward_day = p_day and action_status = 'pending';
  end if;
  update core.inbox_events set action_status = 'expired'
    where user_id = p_user and kind in ('gift_ready', 'task_ready') and reward_day < p_day and action_status = 'pending';
end $$;

-- 6) a better rank is written only when it changed (the read no longer writes on every call)
create or replace function core.inbox_note_rank(p_user bigint, p_rank integer) returns void language plpgsql as $$
declare v_last integer;
begin
  if p_rank is null then return; end if;
  select last_rank into v_last from core.inbox_state where user_id = p_user for update;
  if v_last is not distinct from p_rank then return; end if;
  insert into core.inbox_state(user_id, last_rank) values (p_user, p_rank)
  on conflict (user_id) do update set last_rank = excluded.last_rank;
  if v_last is not null and p_rank < v_last then
    insert into core.inbox_events(user_id, kind, value) values (p_user, 'rank_up', p_rank);
  end if;
end $$;

-- 7) account deletion takes the read state too
create or replace function core.erase_user_inbox() returns trigger language plpgsql as $$
begin
  delete from core.inbox_events where user_id = new.id;
  delete from core.inbox_reads where user_id = new.id;
  delete from core.inbox_state where user_id = new.id;
  return new;
end $$;
