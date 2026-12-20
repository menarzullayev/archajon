-- 0066 Qorbobo (Secret Santa). A room starts in a group (chat_id) or by a link alone (chat_id null, invite_code).
-- Members join while the room is open, each writes a wish, the organiser sets exclusions and draws; the giver learns only the target and the wish.
-- The reveal is on New Year (Asia/Tashkent): the room closes and every member is told. Additive only: columns, an index and one job function.

alter table core.santa_rooms alter column chat_id drop not null;
alter table core.santa_rooms add column invite_code text unique check (invite_code ~ '^[A-Za-z0-9]{10}$');
alter table core.santa_rooms add column title text not null default 'Qorbobo' check (char_length(title) between 1 and 60);
alter table core.santa_rooms add column reveal_at timestamptz not null
  default ((date_trunc('year', now() at time zone 'Asia/Tashkent') + interval '1 year') at time zone 'Asia/Tashkent');
-- one open room per group chat: /santa twice in a group returns the same room
create unique index santa_rooms_one_open_per_chat on core.santa_rooms(chat_id) where state = 'open' and chat_id is not null;
create index santa_rooms_reveal_idx on core.santa_rooms(reveal_at) where state = 'drawn';
alter table core.santa_members add column joined_at timestamptz not null default now();

-- the reveal: a drawn room whose day has come closes and tells every member (queued like any push, transactional: no quiet hours)
create function core.santa_enqueue_reveals(p_limit integer default 500) returns integer language plpgsql as $$
declare r record; m record; n integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 5000 then raise exception 'AJ_BAD_LIMIT' using errcode = 'AJ021'; end if;
  for r in
    select id from core.santa_rooms where state = 'drawn' and reveal_at <= now() order by reveal_at, id limit p_limit for update skip locked
  loop
    update core.santa_rooms set state = 'closed' where id = r.id;
    for m in select user_id from core.santa_members where room_id = r.id loop
      perform core.enqueue_notification(m.user_id, 'santa_revealed', jsonb_build_object('roomId', r.id), 'santa:reveal:' || r.id, true);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

insert into jobs.schedules(name, cron, next_run_at) values ('core.santa_enqueue_reveals', '*/5 * * * *', now());
