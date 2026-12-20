-- 0064 perf: two per-row costs found on the 1M seed.
-- (1) core.users timezone check read pg_timezone_names on every insert/update (~38 ms per call on prod).
--     Static set of zone names + the same AJ_BAD_TIMEZONE error; pg_timezone_names stays as a fallback for zones added by a later tzdata.
-- (2) core.inbox_on_guess counted all answers of a tree on every new answer (quadratic). core.trees.guess_count is kept exact by triggers
--     on insert, soft delete (update of deleted_at) and hard delete; the tier_up check reads the counter.

create table core.valid_timezones (name text primary key);
insert into core.valid_timezones(name) select name from pg_timezone_names on conflict do nothing;
grant select on core.valid_timezones to public;

create or replace function core.validate_timezone() returns trigger language plpgsql stable as $$
begin
  if not exists (select 1 from core.valid_timezones where name = new.timezone)
     and not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'AJ_BAD_TIMEZONE' using errcode = 'AJ011';
  end if;
  return new;
end $$;

alter table core.trees add column guess_count integer not null default 0 check (guess_count >= 0);
update core.trees t set guess_count = c.n
  from (select tree_id, count(*)::int as n from core.guesses where deleted_at is null group by tree_id) c
 where c.tree_id = t.id;

create or replace function core.inbox_on_guess() returns trigger language plpgsql as $$
declare v_owner bigint; n integer;
begin
  update core.trees set guess_count = guess_count + (case when new.deleted_at is null then 1 else 0 end)
   where id = new.tree_id returning owner_id, guess_count into v_owner, n;
  if v_owner is null or v_owner = new.guesser_id then return new; end if;
  insert into core.inbox_events(user_id, kind, guess_id) values (v_owner, 'friend_guessed', new.id);
  if n in (15, 25) then
    insert into core.inbox_events(user_id, kind, value) values (v_owner, 'tier_up', case n when 15 then 25 else 40 end)
    on conflict (user_id, value) where kind = 'tier_up' do nothing;
  end if;
  return new;
end $$;

-- soft delete / restore (core.soft_delete, core.restore_deleted, direct updates) and hard delete keep the counter exact
create function core.guess_count_sync() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    update core.trees set guess_count = guess_count - 1 where id = old.tree_id;
  elsif old.deleted_at is null then
    update core.trees set guess_count = guess_count - 1 where id = new.tree_id;
  else
    update core.trees set guess_count = guess_count + 1 where id = new.tree_id;
  end if;
  return null;
end $$;
create trigger guesses_count_soft after update of deleted_at on core.guesses
  for each row when ((old.deleted_at is null) <> (new.deleted_at is null)) execute function core.guess_count_sync();
create trigger guesses_count_del after delete on core.guesses
  for each row when (old.deleted_at is null) execute function core.guess_count_sync();
