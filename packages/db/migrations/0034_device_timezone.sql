-- 0034 ARCHA.45 (W3): the Mini App saves the device time zone (PUT /v1/me) so a wish opens at the owner's own local New Year midnight.
-- One function does the whole change in one transaction: validate, rate-limit, store, and move the owner's STILL CLOSED wishes (once per wish,
-- the anti-cheat of 0011 stays: core.letters.reschedule_count <= 1). Wishes that are already open, were announced (open_notified_at), or were
-- unlocked early are never touched, and a wish never moves to a moment that has already passed (a zone change cannot open a wish early).

alter table core.users add column tz_changed_at timestamptz;
alter table core.users add column tz_changes smallint not null default 0 check (tz_changes >= 0);

create function core.set_user_timezone(p_user bigint, p_tz text, p_max_per_day integer default 5)
returns table(o_changed boolean, o_rescheduled integer) language plpgsql as $$
declare v_cur text; v_at timestamptz; v_n smallint; v_moved integer := 0;
begin
  if p_tz is null or char_length(p_tz) > 64 or not exists (select 1 from pg_timezone_names where name = p_tz) then
    raise exception 'AJ_BAD_TIMEZONE' using errcode = 'AJ011';
  end if;
  select timezone, tz_changed_at, tz_changes into v_cur, v_at, v_n from core.users where id = p_user and deleted_at is null for update;
  if not found then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ011'; end if;
  if v_cur = p_tz then o_changed := false; o_rescheduled := 0; return next; return; end if;
  -- abuse limit: at most p_max_per_day real changes in any 24 hours (two devices with different zones would otherwise flip it on every start)
  if v_at is not null and v_at > now() - interval '24 hours' then
    if v_n >= p_max_per_day then raise exception 'AJ_TIMEZONE_LIMIT' using errcode = 'AJ011'; end if;
    v_n := v_n + 1;
  else v_n := 1; end if;
  update core.users set timezone = p_tz, tz_changed_at = now(), tz_changes = v_n where id = p_user;
  update core.letters l set opens_at = core.next_new_year(p_tz, l.created_at), reschedule_count = l.reschedule_count + 1
    from core.trees t
   where t.id = l.tree_id and t.owner_id = p_user
     and l.open_notified_at is null and l.opens_at > now() and l.reschedule_count < 1
     and core.next_new_year(p_tz, l.created_at) > now() and core.next_new_year(p_tz, l.created_at) <> l.opens_at
     and not exists (select 1 from core.letter_unlocks k where k.letter_id = l.id);
  get diagnostics v_moved = row_count;
  o_changed := true; o_rescheduled := v_moved; return next;
end $$;
