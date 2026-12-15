-- 0028 tests (ARCHA.35): tree visibility, hidden guess names, the leaderboard cache, marathon fraud flags. Every rule has a negative case.
do $$
declare t_l uuid; t_u uuid; t_c uuid; failed boolean;
begin
  insert into core.users(id, first_name, region) values (9701,'L','samarqand'),(9702,'U','samarqand'),(9703,'C','samarqand'),(9704,'G1','samarqand'),(9705,'G2','samarqand');
  insert into core.trees(owner_id, title, topic) values (9701,'l','friends') returning id into t_l;
  insert into core.trees(owner_id, title, topic) values (9702,'u','friends') returning id into t_u;
  insert into core.trees(owner_id, title, topic) values (9703,'c','friends') returning id into t_c;

  -- defaults keep today's behaviour
  assert (select visibility from core.trees where id = t_l) = 'link', '0028: a tree is "link" by default';
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t_l, 9704, 'Ann', 5, '[]');
  assert (select name_hidden from core.guesses where tree_id = t_l) = false, '0028: a guess shows its name by default';
  begin update core.trees set visibility = 'public' where id = t_l; failed := false; exception when check_violation then failed := true; end;
  assert failed, '0028: an unknown visibility is refused';
  begin update core.trees set visibility = null where id = t_l; failed := false; exception when not_null_violation then failed := true; end;
  assert failed, '0028: visibility cannot be null';

  -- the day and region boards list "link" trees only
  update core.trees set visibility = 'unlisted' where id = t_u;
  update core.trees set visibility = 'closed' where id = t_c;
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t_u, 9704, 'Ann', 5, '[]'), (t_c, 9704, 'Ann', 5, '[]'), (t_l, 9705, 'Bob', 5, '[]');
  perform core.refresh_leaderboard();
  assert (select array_agg(tree_id) from core.leaderboard_cache where scope = 'day') = array[t_l], '0028: the day board holds the link tree only';
  assert (select array_agg(tree_id) from core.leaderboard_cache where scope = 'region') = array[t_l], '0028: the region board holds the link tree only';
  update core.trees set visibility = 'link' where id in (t_u, t_c);
  perform core.refresh_leaderboard();
  assert (select count(*) from core.leaderboard_cache where scope = 'day') = 3, '0028: reopened trees are listed again';
  raise notice 'V12 VISIBILITY PASS';
end $$;

do $$
declare tz text := 'Pacific/Kiritimati'; d date; at_ts timestamptz; m bigint; n integer; t uuid; failed boolean;
begin
  d := (now() at time zone tz)::date - 1;
  at_ts := (d::timestamp + time '12:00') at time zone tz;
  -- owners: X fresh accounts with one referrer, Y a burst from old accounts, Z old spread accounts, W only 4 fresh accounts
  insert into core.users(id, first_name) values (9799,'Ref');
  insert into core.users(id, first_name, timezone) values (9710,'X',tz),(9711,'Y',tz),(9712,'Z',tz),(9713,'W',tz);
  -- guessers 9720-9725 fresh + referred by 9799, 9730-9739 old, 9740-9745 old, 9750-9753 fresh
  insert into core.users(id, first_name, referrer_id) select g, 'F' || g, 9799 from generate_series(9720, 9725) g;
  -- two of Z's guessers (9740, 9741) have a referrer: far below the minimum of 5, so Z stays unflagged
  insert into core.users(id, first_name, created_at, referrer_id) select g, 'O' || g, now() - interval '90 days', case when g in (9740, 9741) then 9799::bigint end from generate_series(9730, 9745) g;
  insert into core.users(id, first_name) select g, 'N' || g from generate_series(9750, 9753) g;
  for n in 0..3 loop
    insert into core.trees(owner_id, title, topic, created_at) values (9710 + n, 't' || n, 'friends', now() - interval '30 days' + n * interval '1 day');
  end loop;
  select id into t from core.trees where owner_id = 9710;
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) select t, g, 'x', 5, '[]', at_ts + (g - 9720) * interval '1 hour' from generate_series(9720, 9725) g;
  select id into t from core.trees where owner_id = 9711;
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) select t, g, 'x', 5, '[]', at_ts + (g - 9730) * interval '2 seconds' from generate_series(9730, 9739) g;
  select id into t from core.trees where owner_id = 9712;
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) select t, g, 'x', 5, '[]', at_ts + (g - 9740) * interval '1 hour' from generate_series(9740, 9745) g;
  select id into t from core.trees where owner_id = 9713;
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) select t, g, 'x', 5, '[]', at_ts + (g - 9750) * interval '1 hour' from generate_series(9750, 9753) g;

  perform core.close_marathons();
  select id into m from core.marathons where day = d and timezone = tz;
  assert (select status from core.marathons where id = m) = 'closed', '0028: the marathon closed';
  assert (select count(*) from core.marathon_results where marathon_id = m and reward_points > 0) = 4, '0028: flagging does not take a reward away';
  assert (select count(*) from core.marathon_results where marathon_id = m and paid_at is null) = 4, '0028: nothing is paid or banned by the closer';
  assert (select array_agg(reason order by reason) from core.marathon_flags where marathon_id = m and owner_id = 9710) = array['fresh_accounts','same_referrer'], '0028: X is flagged for fresh accounts and one referrer';
  assert (select details->>'fresh' from core.marathon_flags where marathon_id = m and owner_id = 9710 and reason = 'fresh_accounts') = '6', '0028: the flag counts the fresh guessers';
  assert (select array_agg(reason) from core.marathon_flags where marathon_id = m and owner_id = 9711) = array['burst'], '0028: Y is flagged for a burst only (old accounts, no referrer)';
  assert (select details->>'perMinute' from core.marathon_flags where marathon_id = m and owner_id = 9711) = '10', '0028: the burst flag counts the guesses in the minute';
  assert not exists (select 1 from core.marathon_flags where owner_id = 9712), '0028: Z (old accounts, spread out) is not flagged';
  assert not exists (select 1 from core.marathon_flags where owner_id = 9713), '0028: W (only 4 fresh accounts, below the minimum) is not flagged';
  assert not exists (select 1 from core.marathon_flags where details::text ~ '97[0-9][0-9]' and details::text ~ 'id'), '0028: a flag holds counts, no ids or names';
  assert (select count(*) from core.marathon_flags where status = 'open' and reviewed_at is null and reviewed_by is null) = 3, '0028: new flags are open';
  assert core.flag_marathon(m) = 0, '0028: a second pass adds nothing';
  assert core.flag_marathon(-1) = 0, '0028: an unknown marathon flags nothing';
  select count(*) into n from core.close_marathons();
  assert n = 0 and (select count(*) from core.marathon_flags where marathon_id = m) = 3, '0028: closing twice does not flag twice';

  -- a flag is reviewed once, with who and when; the status and the review columns agree
  begin update core.marathon_flags set status = 'confirmed' where owner_id = 9711; failed := false; exception when check_violation then failed := true; end;
  assert failed, '0028: a reviewed flag must say when';
  begin update core.marathon_flags set reviewed_at = now() where owner_id = 9711; failed := false; exception when check_violation then failed := true; end;
  assert failed, '0028: an open flag cannot have a review time';
  update core.marathon_flags set status = 'dismissed', reviewed_by = 9799, reviewed_at = now() where owner_id = 9711;
  begin update core.marathon_flags set status = 'maybe', reviewed_at = now() where owner_id = 9710; failed := false; exception when check_violation then failed := true; end;
  assert failed, '0028: an unknown status is refused';
  begin insert into core.marathon_flags(marathon_id, owner_id, reason) values (m, 9710, 'fresh_accounts'); failed := false; exception when unique_violation then failed := true; end;
  assert failed, '0028: one flag per marathon, owner and reason';
  begin insert into core.marathon_flags(marathon_id, owner_id, reason) values (m, 9710, 'vibes'); failed := false; exception when check_violation then failed := true; end;
  assert failed, '0028: an unknown reason is refused';
  raise notice 'V12 MARATHON FLAGS PASS';
end $$;
