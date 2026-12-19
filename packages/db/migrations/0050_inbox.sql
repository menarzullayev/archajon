-- 0050: notifications centre (owner decision 20, 2026-12-19). Events are written by triggers where they happen
-- (a friend guessed, a letter arrived, the tree reached 15/25/40 places, the person climbed in the ranking) and read with
-- core.inbox_feed. Names are never copied: the feed reads the guess row, so a hidden or removed guess shows as such.
-- App news (core.app_news) is shared by everyone. Daily gift and task "ready" items are not stored: the API adds them from core.daily_state.

create table core.inbox_events (
  id          bigserial primary key,
  user_id     bigint not null references core.users(id) on delete cascade,
  kind        text not null check (kind in ('friend_guessed', 'new_letter', 'tier_up', 'rank_up')),
  guess_id    bigint references core.guesses(id) on delete cascade,
  letter_id   bigint references core.letters(id) on delete cascade,
  value       integer,          -- tier_up: the new number of places (25 or 40); rank_up: the new rank
  created_at  timestamptz not null default now(),
  check ((kind = 'friend_guessed') = (guess_id is not null)),
  check ((kind = 'new_letter') = (letter_id is not null)),
  check ((kind in ('tier_up', 'rank_up')) = (value is not null))
);
create index inbox_events_user_idx on core.inbox_events(user_id, created_at desc);
-- a new set of places is told once, even when two friends finish at the same moment
create unique index inbox_events_tier_once on core.inbox_events(user_id, value) where kind = 'tier_up';

-- what the person has seen (everything up to read_upto) and the last rank told, so a rank is announced once
create table core.inbox_state (
  user_id     bigint primary key references core.users(id) on delete cascade,
  read_upto   timestamptz not null default '-infinity',
  last_rank   integer
);

create table core.app_news (
  id          bigserial primary key,
  title       jsonb not null check (jsonb_typeof(title) = 'object' and title ? 'uz'),   -- {"uz": "...", "ru": "...", ...}
  link        text check (link is null or link ~ '^/[a-z0-9/_-]*$'),                   -- an in-app path
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- the places on a tree grow 15 -> 25 -> 40 (miniapp tree/tiers.ts): crossing 15 or 25 friends opens the next set
create function core.inbox_on_guess() returns trigger language plpgsql as $$
declare v_owner bigint; n integer;
begin
  select owner_id into v_owner from core.trees where id = new.tree_id;
  if v_owner is null or v_owner = new.guesser_id then return new; end if;
  insert into core.inbox_events(user_id, kind, guess_id) values (v_owner, 'friend_guessed', new.id);
  select count(*) into n from core.guesses where tree_id = new.tree_id and deleted_at is null;
  if n in (15, 25) then
    insert into core.inbox_events(user_id, kind, value) values (v_owner, 'tier_up', case n when 15 then 25 else 40 end)
    on conflict (user_id, value) where kind = 'tier_up' do nothing;
  end if;
  return new;
end $$;
create trigger guesses_inbox after insert on core.guesses for each row execute function core.inbox_on_guess();

create function core.inbox_on_letter() returns trigger language plpgsql as $$
declare v_owner bigint;
begin
  select owner_id into v_owner from core.trees where id = new.tree_id;
  if v_owner is not null and v_owner <> new.author_id then
    insert into core.inbox_events(user_id, kind, letter_id) values (v_owner, 'new_letter', new.id);
  end if;
  return new;
end $$;
create trigger letters_inbox after insert on core.letters for each row execute function core.inbox_on_letter();

-- called by the API with the person's current rank (null: not ranked); stores a rank_up when it is better than the last one told
create function core.inbox_note_rank(p_user bigint, p_rank integer) returns void language plpgsql as $$
declare v_last integer;
begin
  if p_rank is null then return; end if;
  select last_rank into v_last from core.inbox_state where user_id = p_user for update;
  insert into core.inbox_state(user_id, last_rank) values (p_user, p_rank)
  on conflict (user_id) do update set last_rank = excluded.last_rank;
  if v_last is not null and p_rank < v_last then
    insert into core.inbox_events(user_id, kind, value) values (p_user, 'rank_up', p_rank);
  end if;
end $$;

-- newest first: stored events (a removed guess or letter drops out) and the active news; `read` from notification_state
create function core.inbox_feed(p_user bigint, p_limit integer default 50) returns jsonb language sql stable as $$
  with st as (select coalesce((select read_upto from core.inbox_state where user_id = p_user), '-infinity') as upto),
  ev as (
    select 'e' || n.id as id, n.kind, n.created_at as at, n.value,
           g.display_name as name, g.name_hidden as hidden, g.score::int as score, coalesce(g.tree_id, l.tree_id) as tree_id
    from core.inbox_events n
    left join core.guesses g on g.id = n.guess_id
    left join core.letters l on l.id = n.letter_id
    where n.user_id = p_user
      and (n.guess_id is null or g.deleted_at is null)
    union all
    select 'n' || a.id, 'news', a.created_at, null, null, null, null, null
    from core.app_news a where a.active
  ),
  page as (select * from ev order by at desc, id desc limit p_limit)
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'at', p.at, 'value', p.value, 'name', p.name, 'hidden', p.hidden,
                         'score', p.score, 'treeId', p.tree_id, 'read', p.at <= (select upto from st)) order by p.at desc, p.id desc) from page p), '[]'::jsonb),
    'unread', (select count(*) from ev where at > (select upto from st))::int);
$$;

create function core.inbox_news(p_ids bigint[]) returns table(id bigint, title jsonb, link text) language sql stable as $$
  select id, title, link from core.app_news where id = any(p_ids) and active;
$$;

create function core.inbox_mark_read(p_user bigint) returns void language sql as $$
  insert into core.inbox_state(user_id, read_upto) values (p_user, now())
  on conflict (user_id) do update set read_upto = now();
$$;

-- account deletion takes the person's notifications with it, in the same transaction
create function core.erase_user_inbox() returns trigger language plpgsql as $$
begin
  delete from core.inbox_events where user_id = new.id;
  delete from core.inbox_state where user_id = new.id;
  return new;
end $$;
create trigger users_erase_inbox after update of deleted_at on core.users
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function core.erase_user_inbox();
