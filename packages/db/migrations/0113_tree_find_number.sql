-- Idea 13 (owner decision variant a, 2026-12-22): a tree can be found by a 6-digit number, only when its owner switches it on.
-- Off by default: find_number is NULL. Additive: a nullable column, a partial unique index, two functions. No backfill (existing trees stay unfindable).
alter table core.trees add column find_number text;
create unique index trees_find_number_key on core.trees (find_number) where find_number is not null;

-- on: give the tree a number (random, 100000..999999, unique; keeps the number it already has); off: remove it.
create or replace function core.set_find_number(p_tree uuid, p_on boolean) returns text
language plpgsql security definer set search_path = pg_catalog, core as $$
declare v_n text; v_try int := 0;
begin
  if not p_on then
    update core.trees set find_number = null where id = p_tree;
    return null;
  end if;
  select find_number into v_n from core.trees where id = p_tree and deleted_at is null;
  if v_n is not null then return v_n; end if;
  loop
    v_try := v_try + 1;
    v_n := (100000 + floor(random() * 900000))::int::text;
    begin
      update core.trees set find_number = v_n where id = p_tree and deleted_at is null and find_number is null;
      if found then return v_n; end if;
      select find_number into v_n from core.trees where id = p_tree and deleted_at is null;
      if v_n is not null then return v_n; end if;
      return null;
    exception when unique_violation then
      if v_try >= 20 then raise exception 'AJ_FIND_NUMBER_BUSY' using errcode = 'AJ020'; end if;
    end;
  end loop;
end $$;
