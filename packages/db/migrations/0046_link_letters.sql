-- 0046: letters by link (ArchaYasaBot style). A person writes a New Year letter WITHOUT a tree; the bot returns a link
-- `https://t.me/<bot>?start=mk_<code>`. The FIRST other person who opens it becomes the recipient (claim); the letter opens at the
-- recipient's next local New Year midnight (core.next_new_year, same rule as tree letters). Kept apart from core.letters on purpose:
-- those rows hang on a tree (tree_id not null, 20 joins), a link letter hangs on a person.

create table core.link_letters (
  id               bigserial primary key,
  code             text not null unique check (code ~ '^[A-Za-z0-9_-]{16}$'),
  author_id        bigint not null references core.users(id),
  body             text not null check (char_length(body) between 10 and 500),
  anonymous        boolean not null default false,
  recipient_id     bigint references core.users(id),
  claimed_at       timestamptz,
  opens_at         timestamptz,
  expires_at       timestamptz not null default now() + interval '30 days',   -- an unclaimed link dies after 30 days
  unlocked_at      timestamptz,                                               -- opened early for points
  open_notified_at timestamptz,
  reported_at      timestamptz,
  deleted_at       timestamptz,
  created_at       timestamptz not null default now(),
  check ((recipient_id is null) = (claimed_at is null) and (claimed_at is null) = (opens_at is null)),
  check (recipient_id is distinct from author_id)
);
create index link_letters_author_idx on core.link_letters(author_id, created_at);
create index link_letters_recipient_idx on core.link_letters(recipient_id) where recipient_id is not null;
create index link_letters_open_pending_idx on core.link_letters(opens_at) where open_notified_at is null and opens_at is not null;

-- an erased account takes its link letters with it (both directions); process_deletion marks the user, it never deletes the row
create function core.link_letters_on_user_deleted() returns trigger language plpgsql as $$
begin
  delete from core.link_letters where author_id = new.id or recipient_id = new.id;
  return new;
end $$;
create trigger link_letters_user_deleted after update of deleted_at on core.users
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function core.link_letters_on_user_deleted();

-- the date passed or the recipient paid: the one place that decides whether a link letter may be read
create function core.link_letter_is_open(p_id bigint) returns boolean language sql stable as $$
  select exists (select 1 from core.link_letters l where l.id = p_id and l.deleted_at is null and l.opens_at is not null
                    and (l.opens_at <= now() or l.unlocked_at is not null));
$$;

-- New Year morning: ONE silent push to the recipient and ONE to the author per letter (dedupe key per letter and role). Same grace as
-- core.notify_opened_letters: a letter that opened more than 48 hours ago is marked handled without a push. Restart-safe: the state is in the table.
create function core.notify_opened_link_letters(p_grace interval default interval '48 hours', p_limit integer default 1000)
returns table(o_letter_id bigint, o_queued integer) language plpgsql as $$
declare r record; n integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 10000 then raise exception 'AJ_BAD_LIMIT' using errcode = 'AJ021'; end if;
  for r in
    select l.id, l.author_id, l.recipient_id, l.anonymous, l.opens_at, l.unlocked_at
      from core.link_letters l
     where l.open_notified_at is null and l.opens_at is not null and l.opens_at <= now() and l.deleted_at is null
     order by l.id limit p_limit for update skip locked
  loop
    n := 0;
    if r.opens_at > now() - p_grace then
      if r.unlocked_at is null and core.enqueue_notification(r.recipient_id, 'link_letter_opened', jsonb_build_object('role', 'recipient', 'id', r.id), 'lkopen:' || r.id || ':r', true) is not null then n := n + 1; end if;
      if core.enqueue_notification(r.author_id, 'link_letter_opened', jsonb_build_object('role', 'author', 'id', r.id), 'lkopen:' || r.id || ':a', true) is not null then n := n + 1; end if;
    end if;
    update core.link_letters set open_notified_at = now() where id = r.id;
    o_letter_id := r.id; o_queued := n;
    return next;
  end loop;
end $$;
insert into jobs.schedules(name, cron, next_run_at) values ('core.notify_opened_link_letters', '* * * * *', now());
