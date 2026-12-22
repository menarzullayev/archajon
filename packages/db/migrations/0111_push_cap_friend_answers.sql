-- 0111: owner decision 2026-12-22, superseding the daily cap of 0025 ("at most 3 value notifications a day").
-- (1) A friend's answer (guess_received) is exempt from the daily cap: it is never pushed to another day because of it.
--     The person's own settings still apply as before: quiet hours move it to the end of the quiet window (core.next_allowed_send),
--     and /stop (notify_all) and the friend-answer switch (notify_guess) stop it (core.enqueue_notification; core.push_muted at the claim).
-- (2) Every other non-transactional push: at most 50 a local day (was 3). Friend answers do not use up that budget.
--     The 51st moves to the next day after quiet hours, as before, never dropped.
-- (3) Pending rows the old cap of 3 had pushed to a later day come back: friend answers to their first allowed time from now
--     (quiet hours respected), the others are placed again under the cap of 50. Running this file again changes nothing that matters.

create or replace function core.notifications_quiet() returns trigger language plpgsql as $$
declare tz text; n integer; i integer := 0;
begin
  if new.transactional then return new; end if;
  new.send_after := core.next_allowed_send(new.user_id, new.send_after);   -- quiet hours apply to every kind, friend answers too
  if new.kind = 'guess_received' then return new; end if;                    -- exempt from the daily cap only
  select coalesce(u.timezone, 'Asia/Tashkent') into tz from core.users u where u.id = new.user_id;
  tz := coalesce(tz, 'Asia/Tashkent');
  perform pg_advisory_xact_lock(hashtextextended('notif-day:' || new.user_id::text, 3));   -- two concurrent inserts cannot both take the 50th slot
  loop
    select count(*)::int into n from core.notifications x
     where x.user_id = new.user_id and not x.transactional and x.kind <> 'guess_received' and x.status in ('pending','sending','sent')
       and (x.send_after at time zone tz)::date = (new.send_after at time zone tz)::date;
    exit when n < 50 or i >= 30;
    new.send_after := core.next_allowed_send(new.user_id, ((new.send_after at time zone tz)::date + 1)::timestamp at time zone tz);
    i := i + 1;
  end loop;
  return new;
end $$;

-- (3a) friend answers the cap moved to a later day: their first allowed time from now (quiet hours respected)
update core.notifications n
   set send_after = core.next_allowed_send(n.user_id, now())
 where n.status = 'pending' and not n.transactional and n.kind = 'guess_received'
   and n.send_after > core.next_allowed_send(n.user_id, greatest(now(), n.created_at)) + interval '1 hour';

-- (3b) other pushes the old cap moved to a later day (more than an hour past their own first allowed time): placed again under 50 a day
do $$
declare r record; tz text; t timestamptz; n integer; i integer;
begin
  for r in select x.id, x.user_id, x.created_at from core.notifications x
            where x.status = 'pending' and not x.transactional and x.kind <> 'guess_received'
              and x.send_after > core.next_allowed_send(x.user_id, x.created_at) + interval '1 hour'
            order by x.user_id, x.created_at, x.id
  loop
    select coalesce(u.timezone, 'Asia/Tashkent') into tz from core.users u where u.id = r.user_id;
    tz := coalesce(tz, 'Asia/Tashkent');
    t := core.next_allowed_send(r.user_id, greatest(now(), r.created_at));
    i := 0;
    loop
      select count(*)::int into n from core.notifications x
       where x.user_id = r.user_id and x.id <> r.id and not x.transactional and x.kind <> 'guess_received' and x.status in ('pending','sending','sent')
         and (x.send_after at time zone tz)::date = (t at time zone tz)::date;
      exit when n < 50 or i >= 30;
      t := core.next_allowed_send(r.user_id, ((t at time zone tz)::date + 1)::timestamp at time zone tz);
      i := i + 1;
    end loop;
    update core.notifications set send_after = t where id = r.id;
  end loop;
end $$;
