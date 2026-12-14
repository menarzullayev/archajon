-- 0015 ARCHA.20: leaderboard cache, letter-media scan queue, export builder queue, group membership (confirmed by the bot).

-- ===== leaderboard cache (the 1M-tree check showed 0.5-1.1 s per request for day/region) =====
-- Only ids and counts are cached: names and titles are read live, so a deleted/renamed user never shows from the cache.
create table core.leaderboard_cache (
  scope        text not null check (scope in ('day','region')),
  scope_value  text not null default '',
  rank         integer not null check (rank between 1 and 100),
  tree_id      uuid not null,
  owner_id     bigint not null,
  guess_count  integer not null check (guess_count >= 0),
  computed_at  timestamptz not null default now(),
  primary key (scope, scope_value, rank),
  check ((scope = 'day') = (scope_value = ''))
);
-- one transaction: readers see the old table until the new one is committed. Same order as the live query: count, created_at, id.
create function core.refresh_leaderboard() returns table(scope_name text, n_rows bigint) language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('leaderboard.refresh'));
  delete from core.leaderboard_cache;
  insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count)
    select 'day', '', x.rn, x.id, x.owner_id, x.n from (
      select t.id, t.owner_id, c.n, row_number() over (order by c.n desc, t.created_at, t.id)::int as rn
        from (select g.tree_id, count(*)::int as n from core.guesses g where g.created_at >= now() - interval '1 day' and g.deleted_at is null group by g.tree_id) c
        join core.trees t on t.id = c.tree_id where t.kind = 'personal' and t.deleted_at is null) x
    where x.rn <= 100;
  insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count)
    select 'region', x.region, x.rn, x.id, x.owner_id, x.n from (
      select t.id, t.owner_id, u.region, coalesce(c.n, 0) as n,
             row_number() over (partition by u.region order by coalesce(c.n, 0) desc, t.created_at, t.id)::int as rn
        from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null
        left join (select g.tree_id, count(*)::int as n from core.guesses g where g.deleted_at is null group by g.tree_id) c on c.tree_id = t.id
       where u.region is not null) x
    where x.rn <= 100;
  return query select lc.scope, count(*) from core.leaderboard_cache lc group by lc.scope order by lc.scope;
end $$;

-- ===== letter media scan queue =====
alter table core.letter_media add column scan_claimed_at timestamptz;
create function core.claim_pending_media(p_n integer default 10) returns table(id bigint, tg_file_id text, kind text, bytes integer)
language sql as $$
  update core.letter_media m set scan_claimed_at = now()
   where m.id in (select x.id from core.letter_media x
                   where x.scan_status = 'pending' and x.deleted_at is null and (x.scan_claimed_at is null or x.scan_claimed_at < now() - interval '10 minutes')
                   order by x.id limit p_n for update skip locked)
  returning m.id, m.tg_file_id, m.kind, m.bytes;
$$;
-- the scanner's verdict; a hash that was blocked before turns a "clean" verdict into "blocked"
create function core.record_media_scan(p_media bigint, p_status text, p_mime text, p_sha256 text, p_note text default null) returns text
language plpgsql as $$
declare v_status text := p_status;
begin
  if p_status not in ('clean','blocked') then raise exception 'AJ_BAD_SCAN_STATUS' using errcode = 'AJ017'; end if;
  if v_status = 'clean' and p_sha256 is not null and core.is_blocked_hash(p_sha256) then v_status := 'blocked'; p_note := 'this file was blocked before'; end if;
  update core.letter_media set scan_status = v_status, scanned_at = now(), mime = p_mime, sha256 = p_sha256, scan_note = left(p_note, 200)
   where id = p_media and scan_status = 'pending';
  return case when found then v_status else null end;
end $$;

-- ===== group membership, confirmed by the bot (getChatMember) =====
create table core.group_members (
  chat_id      bigint not null references core.groups(chat_id) on delete cascade,
  user_id      bigint not null,
  verified_at  timestamptz not null default now(),
  left_at      timestamptz,
  primary key (chat_id, user_id)
);
create index group_members_user_idx on core.group_members(user_id);
create function core.confirm_member(p_chat bigint, p_title text, p_user bigint, p_present boolean) returns void language plpgsql as $$
begin
  insert into core.groups(chat_id, title) values (p_chat, left(coalesce(nullif(p_title, ''), 'group'), 100))
    on conflict (chat_id) do update set title = left(coalesce(nullif(p_title, ''), core.groups.title), 100);
  if p_present then
    insert into core.group_members(chat_id, user_id) values (p_chat, p_user)
      on conflict (chat_id, user_id) do update set verified_at = now(), left_at = null;
  else
    update core.group_members set left_at = now() where chat_id = p_chat and user_id = p_user and left_at is null;
  end if;
end $$;
-- a confirmation is valid for 30 days; after that the user types the group command again
create function core.is_member(p_chat bigint, p_user bigint) returns boolean language sql stable as $$
  select exists (select 1 from core.group_members where chat_id = p_chat and user_id = p_user and left_at is null and verified_at > now() - interval '30 days');
$$;

-- ===== export builder queue =====
alter table core.data_exports add column claimed_at timestamptz;
create function core.claim_export() returns table(id uuid, user_id bigint) language sql as $$
  update core.data_exports e set status = 'building', claimed_at = now()
   where e.id = (select x.id from core.data_exports x
                  where x.status = 'requested' or (x.status = 'building' and x.claimed_at < now() - interval '15 minutes')
                  order by x.requested_at limit 1 for update skip locked)
  returning e.id, e.user_id;
$$;
create function core.finish_export(p_id uuid, p_path text, p_bytes bigint) returns boolean language plpgsql as $$
begin
  update core.data_exports set status = 'ready', ready_at = now(), expires_at = now() + interval '7 days', asset_path = p_path, bytes = p_bytes, error = null
   where id = p_id and status = 'building';
  return found;
end $$;
create function core.fail_export(p_id uuid, p_error text) returns boolean language plpgsql as $$
begin
  update core.data_exports set status = 'failed', error = left(p_error, 300) where id = p_id and status = 'building';
  return found;
end $$;
-- ready exports past their 7 days: the row becomes 'expired' and loses its file reference; the caller deletes the returned files
create function core.expire_exports() returns table(asset_path text) language plpgsql as $$
begin
  return query with old as (select e.id, e.asset_path as p from core.data_exports e where e.status = 'ready' and e.expires_at < now() for update skip locked),
    u as (update core.data_exports d set status = 'expired', ready_at = null, expires_at = null, asset_path = null, bytes = null from old where d.id = old.id returning old.p)
    select u.p from u;
end $$;

-- memberships are kept 90 days; the 0014 purge gets one more line (settings are read once, see 0014)
create or replace function core.purge_expired() returns table(item text, deleted bigint) language plpgsql as $$
declare
  n bigint;
  d_sessions integer := core.retention_days('retention.sessions_grace_days', 1);
  d_notifications integer := core.retention_days('retention.notifications_days', 30);
  d_tree_events integer := core.retention_days('retention.tree_events_days', 180);
  d_outbox integer := core.retention_days('retention.outbox_days', 30);
begin
  delete from core.idempotency_keys where expires_at < now(); get diagnostics n = row_count; item := 'idempotency_keys'; deleted := n; return next;
  delete from core.user_sessions where expires_at < now() - d_sessions * interval '1 day'; get diagnostics n = row_count; item := 'user_sessions'; deleted := n; return next;
  delete from core.notifications where status in ('sent','cancelled','blocked') and created_at < now() - d_notifications * interval '1 day'; get diagnostics n = row_count; item := 'notifications'; deleted := n; return next;
  delete from core.tree_events where created_at < now() - d_tree_events * interval '1 day'; get diagnostics n = row_count; item := 'tree_events'; deleted := n; return next;
  delete from core.outbox o where o.processed_at is not null and o.created_at < now() - d_outbox * interval '1 day'; get diagnostics n = row_count; item := 'outbox'; deleted := n; return next;
  delete from core.group_members m where m.verified_at < now() - interval '90 days' or m.user_id in (select u.id from core.users u where u.deleted_at is not null and u.id = m.user_id); get diagnostics n = row_count; item := 'group_members'; deleted := n; return next;
end $$;

-- ===== the new maintenance jobs (the worker has a handler for every row; a test keeps the two lists equal) =====
insert into jobs.schedules(name, cron, next_run_at) values
  ('core.refresh_leaderboard', '*/5 * * * *', now()),
  ('exports.build',            '* * * * *',   now()),
  ('exports.expire',           '10 * * * *',  now()),
  ('media.scan_letter_media',  '* * * * *',   now()),
  ('inputs.scan_pending',      '* * * * *',   now());
