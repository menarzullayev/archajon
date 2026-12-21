-- 0101: groundwork for several trees, one per topic (idea 43, owner decision 2026-12-21).
-- The old rule trees_one_personal_per_user STAYS: nobody can have a second tree yet, not by creating one and not by restoring a deleted one.
-- The migration that ships the ranking and points rules drops it; trees_one_per_topic below is then the rule.
create unique index trees_one_per_topic on core.trees(owner_id, topic) where kind = 'personal' and deleted_at is null;

-- the tree the person last opened (no foreign key: a deleted tree is simply not current any more, see core.current_tree)
alter table core.user_settings add column current_tree_id uuid;
comment on column core.user_settings.current_tree_id is 'The personal tree the person last opened; read it through core.current_tree, which checks that it is still theirs.';

/* "My tree" for every place that needs one: the chosen one while it is the person's own live tree, else their oldest live tree, else null. */
create function core.current_tree(p_user bigint) returns uuid language sql stable as $$
  select t.id from core.trees t
   where t.owner_id = p_user and t.kind = 'personal' and t.deleted_at is null
   order by (t.id = (select s.current_tree_id from core.user_settings s where s.user_id = p_user)) desc nulls last, t.created_at, t.id
   limit 1
$$;

-- a person with several trees gets one reminder, about their current tree (the rest of the function is 0060's)
create or replace function core.enqueue_archa_reminders(p_limit integer default 500) returns integer language plpgsql as $$
declare r record; v_id bigint; n integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 5000 then raise exception 'AJ_BAD_LIMIT' using errcode = 'AJ021'; end if;
  for r in
    select u.id as user_id, t.id as tree_id,
           coalesce(u.draft_answered between 1 and 9 and u.draft_answered_at > now() - interval '30 days', false) as draft,
           (now() at time zone coalesce(u.timezone, 'Asia/Tashkent'))::date as local_day,
           case when s.reminder_last_at is not null and u.last_seen_at > s.reminder_last_at then 0 else coalesce(s.reminder_streak, 0) end as streak
      from core.users u
      left join core.user_settings s on s.user_id = u.id
      left join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null
        -- one reminder per person: only somebody with several trees costs a current_tree call (this scans all users)
        and (not exists (select 1 from core.trees o where o.owner_id = t.owner_id and o.id <> t.id and o.kind = 'personal' and o.deleted_at is null) or t.id = core.current_tree(u.id))
     where u.deleted_at is null and u.banned_at is null
       and coalesce(s.notify_all, true) and coalesce(s.notify_reminders, true)
       and not exists (select 1 from core.notifications b where b.user_id = u.id and b.status = 'blocked' and b.created_at > now() - interval '30 days')
       and (s.reminder_last_at is null or (s.reminder_last_at at time zone coalesce(u.timezone, 'Asia/Tashkent'))::date < (now() at time zone coalesce(u.timezone, 'Asia/Tashkent'))::date)
       and ((u.draft_answered between 1 and 9 and u.draft_answered_at > now() - interval '30 days')
            or (t.id is not null and (select count(*) from core.tree_ornaments o where o.tree_id = t.id) < 25))
     order by u.id
     limit p_limit
  loop
    if r.streak >= 3 then continue; end if;   -- three unanswered reminders in a row: stop until the person opens the app
    v_id := core.enqueue_notification(r.user_id, 'archa_reminder',
              jsonb_build_object('draft', r.draft, 'treeId', r.tree_id), 'archa_reminder:' || r.local_day::text, false);
    if v_id is not null then
      insert into core.user_settings(user_id, reminder_streak, reminder_last_at) values (r.user_id, r.streak + 1, now())
        on conflict (user_id) do update set reminder_streak = excluded.reminder_streak, reminder_last_at = excluded.reminder_last_at;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
