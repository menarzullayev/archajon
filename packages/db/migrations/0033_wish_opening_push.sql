-- 0033 ARCHA.41/42/45 (W2): the wishes box opens -> ONE silent push per owner ("letters_opened"), through the ordinary notification queue.
-- opens_at is already the owner's local New Year midnight (0011: core.next_new_year, Asia/Tashkent when the timezone is unknown);
-- this migration adds only the state "the owner was told" and the function the worker runs every minute.
-- Restart-safe: the state lives in the table, a worker that was down just runs the function later. Grace window: a wish that opened more than
-- 48 hours ago is marked as handled WITHOUT a push (a late "it is open" message after two days is noise, not news).

alter table core.letters add column open_notified_at timestamptz;
-- wishes that are already open when this migration runs were never meant to get a push
update core.letters set open_notified_at = now() where opens_at <= now();
create index letters_open_pending_idx on core.letters(opens_at) where open_notified_at is null;

-- One notification per owner and year: dedupe key `letters_opened:<year of the local opening>`, so a second run, a second worker or a
-- retry after a crash can never queue it twice. Written as transactional (bypasses the quiet hours 22:00-08:00 and the 3 a day limit,
-- ARCHA.42), so the /stop master switch is checked HERE (and again by the bot at send time). Banned and erased accounts get nothing.
-- send_after gets 0-30 s of jitter: the bot sends about 25 messages a second and the queue drains in that order.
create function core.notify_opened_letters(p_grace interval default interval '48 hours', p_limit integer default 1000)
returns table(o_user_id bigint, o_count integer, o_queued boolean) language plpgsql as $$
declare r record; v_tz text; v_lang text; v_ok boolean; v_year integer; v_id bigint;
begin
  if p_limit is null or p_limit < 1 or p_limit > 10000 then raise exception 'AJ_BAD_LIMIT' using errcode = 'AJ021'; end if;
  for r in
    select t.owner_id, max(l.opens_at) as last_open, array_agg(l.id) as ids,
           count(*) filter (where l.opens_at > now() - p_grace and not exists (select 1 from core.letter_unlocks k where k.letter_id = l.id))::int as n_new
      from (select x.id, x.tree_id, x.opens_at from core.letters x where x.open_notified_at is null and x.opens_at <= now()
             order by x.id limit p_limit for update skip locked) l
      join core.trees t on t.id = l.tree_id
     group by t.owner_id
  loop
    v_id := null;
    if r.n_new > 0 then
      select coalesce(u.timezone, 'Asia/Tashkent'), coalesce(us.language, u.language_code, 'uz'), coalesce(us.notify_all, true)
        into v_tz, v_lang, v_ok
        from core.users u left join core.user_settings us on us.user_id = u.id
       where u.id = r.owner_id and u.deleted_at is null and u.banned_at is null;
      if found and v_ok then
        v_year := extract(year from r.last_open at time zone v_tz)::int;
        insert into core.notifications(user_id, kind, payload, dedupe_key, transactional, send_after)
          values (r.owner_id, 'letters_opened', jsonb_build_object('count', r.n_new, 'year', v_year, 'lang', v_lang), 'letters_opened:' || v_year, true,
                  now() + random() * interval '30 seconds')
          on conflict (user_id, dedupe_key) do nothing returning id into v_id;
      end if;
    end if;
    update core.letters set open_notified_at = now() where id = any(r.ids);
    o_user_id := r.owner_id; o_count := r.n_new; o_queued := v_id is not null;
    return next;
  end loop;
end $$;

insert into jobs.schedules(name, cron, next_run_at) values ('core.notify_opened_letters', '* * * * *', now());
