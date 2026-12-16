-- 0042 ARCHA.63: the wishes box in the chat. Self letters (sealed for a year), the letter_received push, Stars prices for opening early.

-- ===== M5: a letter to oneself =====
-- It sits in the author's own tree, opens one New Year later than a normal letter (opens_at is written by the API, so the
-- "only the column DEFAULT is replaced" rule of letters_set_opens_at leaves it alone), cannot be moved or opened early.
alter table core.letters add column self_letter boolean not null default false;
create index letters_author_day_idx on core.letters(author_id, created_at);   -- M7: today's count per author

-- the owner changed timezone: still-closed letters move ONCE; a self letter keeps its date (it is a promise to oneself)
create or replace function core.reschedule_letters(p_owner bigint) returns integer language plpgsql as $$
declare n integer; tz text;
begin
  select timezone into tz from core.users where id = p_owner;
  update core.letters l set opens_at = core.next_new_year(tz, l.created_at), reschedule_count = l.reschedule_count + 1
    from core.trees t where t.id = l.tree_id and t.owner_id = p_owner and l.opens_at > now() and l.reschedule_count < 1 and not l.self_letter;
  get diagnostics n = row_count;
  return n;
end $$;

-- safety net under the API check: nobody can pay a self letter open (an unlock row would show it)
create function core.letter_unlock_guard() returns trigger language plpgsql as $$
begin
  if exists (select 1 from core.letters l where l.id = new.letter_id and l.self_letter) then
    raise exception 'AJ_SELF_LETTER_SEALED' using errcode = 'AJ019';
  end if;
  return new;
end $$;
create trigger letter_unlocks_self_sealed before insert on core.letter_unlocks
  for each row execute function core.letter_unlock_guard();

-- ===== M3: letter_received honours the master switch and the "letters" switch =====
create or replace function core.enqueue_notification(p_user bigint, p_kind text, p_payload jsonb default '{}', p_dedupe text default null, p_transactional boolean default false) returns bigint
language plpgsql as $$
declare v_lang text; v_ok boolean := true; v_id bigint;
begin
  select coalesce(us.language, u.language_code, 'uz') into v_lang from core.users u left join core.user_settings us on us.user_id = u.id where u.id = p_user and u.deleted_at is null;
  if not found then return null; end if;
  if not p_transactional then
    select coalesce((select us.notify_all from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  if not p_transactional and p_kind in ('guess_received', 'gift_received') then
    select coalesce((select us.notify_guess from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  if not p_transactional and p_kind = 'letter_received' then
    select coalesce((select us.notify_letters from core.user_settings us where us.user_id = p_user), true) into v_ok;
    if not v_ok then return null; end if;
  end if;
  insert into core.notifications(user_id, kind, payload, dedupe_key, transactional)
    values (p_user, p_kind, coalesce(p_payload, '{}') || jsonb_build_object('lang', v_lang), coalesce(p_dedupe, p_kind || ':' || gen_random_uuid()::text), p_transactional)
    on conflict (user_id, dedupe_key) do nothing returning id into v_id;
  return v_id;
end $$;

-- ===== M9: opening early =====
-- One more point price (the whole box) and two Stars prices. A Stars price is a catalogue row of its own kind: the ledger reads the
-- price here, never from the caller. The constraints are rebuilt because the kind list and the points/stars combinations grow.
do $$ declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'ledger.price_catalog'::regclass and contype = 'c' loop
    execute format('alter table ledger.price_catalog drop constraint %I', c);
  end loop;
end $$;
alter table ledger.price_catalog
  add constraint price_catalog_item_id_check check (item_id ~ '^[a-z0-9_]{2,40}$'),
  add constraint price_catalog_kind_check check (kind in ('points_pack','point_cost','subscription','design_unlock','letter_unlock')),
  add constraint price_catalog_points_check check (points > 0),
  add constraint price_catalog_stars_check check (stars > 0),
  add constraint price_catalog_valid_check check (valid_to is null or valid_to > valid_from),
  add constraint price_catalog_shape_check check ((kind = 'points_pack' and points is not null and stars is not null)
      or (kind = 'point_cost' and points is not null and stars is null)
      or (kind in ('subscription', 'design_unlock', 'letter_unlock') and points is null and stars is not null));
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values
  ('letters_unlock_all','point_cost',10,null,'2026-12-16+05'),
  ('letter_unlock_stars','letter_unlock',null,15,'2026-12-16+05'),
  ('letters_unlock_all_stars','letter_unlock',null,39,'2026-12-16+05');

-- the worker runs this when the ledger says a Stars unlock was paid (outbox letter.unlock_paid.v1): one letter, or every closed letter of the owner's tree.
-- Idempotent: an unlock row exists once per letter. Self letters are never opened.
create function core.unlock_letters_paid(p_owner bigint, p_letter bigint, p_ref text) returns integer language plpgsql as $$
declare n integer;
begin
  insert into core.letter_unlocks(letter_id, owner_id, ledger_ref)
    select l.id, p_owner, p_ref
      from core.letters l join core.trees t on t.id = l.tree_id
     where t.owner_id = p_owner and t.deleted_at is null and l.deleted_at is null and not l.self_letter and l.opens_at > now()
       and (p_letter is null or l.id = p_letter)
    on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
