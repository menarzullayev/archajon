-- ARCHA.28 worker tests (migrations 0022 jobs.enqueue and 0023 core.close_marathons). Every rule has a negative case.
do $$
declare r record; n integer;
begin
  -- reward steps: 1st 50, 2nd-3rd 30, 4th-10th 15, 11th-100th 5, nothing outside the top 100; never above the ledger earn limit
  assert core.marathon_reward(1) = 50 and core.marathon_reward(2) = 30 and core.marathon_reward(3) = 30, 'ranks 1-3';
  assert core.marathon_reward(4) = 15 and core.marathon_reward(10) = 15, 'ranks 4-10';
  assert core.marathon_reward(11) = 5 and core.marathon_reward(100) = 5, 'ranks 11-100';
  assert core.marathon_reward(0) = 0 and core.marathon_reward(101) = 0 and core.marathon_reward(-1) = 0 and core.marathon_reward(null) = 0, 'outside the top 100 or invalid: nothing';
  assert (select max(core.marathon_reward(g)) from generate_series(1, 100) g) <= (select per_user_per_day from ledger.earn_limits where reason = 'daily_marathon'), 'a prize never exceeds the daily earn limit';
  assert (select count(*) from jobs.schedules where name = 'core.close_marathons' and enabled) = 1, 'the closer is scheduled';
  begin perform core.close_marathons(0); raise exception 'lookback 0 accepted'; exception when sqlstate 'AJ021' then null; end;
  begin perform core.close_marathons(31); raise exception 'lookback 31 accepted'; exception when sqlstate 'AJ021' then null; end;
  begin perform core.close_marathons(null); raise exception 'lookback null accepted'; exception when sqlstate 'AJ021' then null; end;
  raise notice 'V8 MARATHON REWARD TABLE PASS';
end $$;

do $$
declare tz text := 'Pacific/Kiritimati'; d date; t_a uuid; t_b uuid; t_c uuid; t_e uuid; t_f uuid; m bigint; n integer; before_cnt integer;
  at_ts timestamptz;
begin
  d := (now() at time zone tz)::date - 1;   -- local yesterday: already over
  insert into core.users(id, first_name, timezone) values (9910,'A',tz),(9911,'B',tz),(9912,'C',tz),(9913,'E',tz),(9914,'F',tz);
  insert into core.users(id, first_name) select g, 'G' || g from generate_series(9920, 9930) g;
  insert into core.trees(owner_id, title, topic, created_at) values (9910,'a','friends', now() - interval '30 days') returning id into t_a;
  insert into core.trees(owner_id, title, topic, created_at) values (9911,'b','friends', now() - interval '20 days') returning id into t_b;
  insert into core.trees(owner_id, title, topic, created_at) values (9912,'c','friends', now() - interval '10 days') returning id into t_c;
  insert into core.trees(owner_id, title, topic, created_at) values (9913,'e','friends', now() - interval '9 days') returning id into t_e;
  insert into core.trees(owner_id, title, topic, created_at, deleted_at) values (9914,'f','friends', now() - interval '9 days', now()) returning id into t_f;
  at_ts := (d::timestamp + time '12:00') at time zone tz;
  -- A: 3 guesses at noon + one at 00:00:00 sharp (inside) + one at the very next midnight (outside, belongs to the next day)
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values
    (t_a, 9920, 'x', 5, '[]', at_ts), (t_a, 9921, 'x', 5, '[]', at_ts), (t_a, 9922, 'x', 5, '[]', at_ts),
    (t_a, 9923, 'x', 5, '[]', d::timestamp at time zone tz),
    (t_a, 9924, 'x', 5, '[]', (d + 1)::timestamp at time zone tz);
  -- B: 3 guesses (ties with A, but its tree is younger) ; C: 2 live + the owner's own guess + a deleted guess = 2
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values
    (t_b, 9920, 'x', 5, '[]', at_ts), (t_b, 9921, 'x', 5, '[]', at_ts), (t_b, 9922, 'x', 5, '[]', at_ts),
    (t_c, 9920, 'x', 5, '[]', at_ts), (t_c, 9921, 'x', 5, '[]', at_ts), (t_c, 9912, 'self', 5, '[]', at_ts);
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at, deleted_at) values (t_c, 9922, 'x', 5, '[]', at_ts, now());
  -- E: one guess the day before (another day) and one today (not over yet): no score for this day; F: tree deleted
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values
    (t_e, 9920, 'x', 5, '[]', at_ts - interval '1 day'), (t_e, 9921, 'x', 5, '[]', now()),
    (t_f, 9920, 'x', 5, '[]', at_ts);
  assert (select count(*) from core.marathon_scores(d, tz)) = 3, 'three owners scored (A, B, C)';
  assert (select score from core.marathon_scores(d, tz) where owner_id = 9910) = 4, 'A: three at noon + midnight sharp; the next midnight belongs to the next day';
  assert (select score from core.marathon_scores(d, tz) where owner_id = 9912) = 2, 'C: own guess and deleted guess do not count';
  assert not exists (select 1 from core.marathon_scores(d, tz) where owner_id in (9913, 9914)), 'E (other days) and F (deleted tree) did not score';

  -- a marathon whose local day is not over is never closed
  insert into core.marathons(day, timezone) values ((now() at time zone tz)::date, tz);
  select count(*) into before_cnt from core.close_marathons();
  assert before_cnt >= 1, 'the closer closed the finished cohort';
  assert (select status from core.marathons where day = (now() at time zone tz)::date and timezone = tz) = 'open', 'today is still open';
  select id into m from core.marathons where day = d and timezone = tz;
  assert (select status from core.marathons where id = m) = 'closed', 'yesterday is closed';
  assert (select array_agg(user_id order by rank) from core.marathon_results where marathon_id = m) = array[9910::bigint, 9911, 9912], 'ranks: A (4), then B and C';
  assert (select array_agg(score order by rank) from core.marathon_results where marathon_id = m) = array[4, 3, 2], 'scores 4, 3, 2';
  assert (select array_agg(reward_points order by rank) from core.marathon_results where marathon_id = m) = array[50, 30, 30], 'rewards 50, 30, 30';
  assert (select count(*) from core.marathon_results where marathon_id = m and paid_at is not null) = 0, 'nothing is paid by the closer';

  -- idempotent: a second run changes nothing
  select count(*) into n from core.close_marathons();
  assert n = 0, 'second run closes nothing';
  assert (select count(*) from core.marathon_results where marathon_id = m) = 3, 'results unchanged';
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values (t_c, 9925, 'late', 5, '[]', at_ts);
  perform core.close_marathons();
  assert (select count(*) from core.marathon_results where marathon_id = m) = 3 and (select score from core.marathon_results where marathon_id = m and user_id = 9912) = 2, 'a closed marathon is never recomputed';

  -- pending_rewards sees the prizes of the closed marathon, the ledger-side key is stable, and paying the last one makes the marathon paid
  assert (select count(*) from core.pending_rewards(1000) where kind = 'marathon' and ref = m::text) = 3, 'three prizes are owed';
  assert (select key from core.pending_rewards(1000) where kind = 'marathon' and ref = m::text and user_id = 9910) = 'marathon:' || m || ':9910', 'stable key';
  assert core.mark_reward_paid('marathon', 9910, m::text) and core.mark_reward_paid('marathon', 9911, m::text) and core.mark_reward_paid('marathon', 9912, m::text), 'prizes marked';
  assert (select status from core.marathons where id = m) = 'paid', 'all paid: the marathon is paid';
  raise notice 'V8 MARATHON CLOSE PASS';
end $$;

do $$
declare tz text := 'Pacific/Pago_Pago'; d date; m bigint; n integer;
begin
  d := (now() at time zone tz)::date - 1;
  -- 105 owners; owner i is guessed once by owner i+1 (the last one by owner 1): everyone scores 1, the OLDER tree ranks higher
  insert into core.users(id, first_name, timezone) select 20000 + g, 'O' || g, tz from generate_series(1, 105) g;
  insert into core.trees(owner_id, title, topic, created_at) select 20000 + g, 't' || g, 'friends', now() - (1000 - g) * interval '1 hour' from generate_series(1, 105) g;
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
    select t.id, 20000 + (case when g = 105 then 1 else g + 1 end), 'x', 5, '[]', ((d::timestamp + time '10:00') at time zone tz)
      from generate_series(1, 105) g join core.trees t on t.owner_id = 20000 + g;
  perform core.close_marathons();
  select id into m from core.marathons where day = d and timezone = tz;
  assert m is not null and (select status from core.marathons where id = m) = 'closed', 'closed';
  assert (select count(*) from core.marathon_results where marathon_id = m) = 100, 'only the top 100 are stored';
  assert (select sum(reward_points) from core.marathon_results where marathon_id = m) = 50 + 2 * 30 + 7 * 15 + 90 * 5, 'prize total 665';
  assert (select user_id from core.marathon_results where marathon_id = m and rank = 1) = 20001, 'oldest tree ranks first on equal scores';
  assert not exists (select 1 from core.marathon_results where marathon_id = m and user_id > 20100), 'the 101st-105th get nothing';
  assert (select max(reward_points) from core.marathon_results where marathon_id = m) <= 50, 'no prize above the earn limit';
  assert (select count(distinct rank) from core.marathon_results where marathon_id = m) = 100, 'ranks are unique';
  -- the cohort is the owner's time zone: the Kiritimati marathon of the previous block did not take these guesses
  assert (select count(*) from core.marathons where day = d and timezone = 'Pacific/Kiritimati') <= 1, 'one row per (day, time zone)';
  raise notice 'V8 MARATHON TOP 100 PASS';
end $$;

do $$
declare a uuid; b uuid; c boolean; ok_params jsonb := '{"prompt":"a fox","language":"uz"}';
begin
  set local role archajon_core;
  -- the API role can enqueue, and nothing else on the jobs schema
  select job_id, created into a, c from jobs.enqueue(9950, 'poem', ok_params, 'job-key-0001', 'job:spend-0001');
  assert a is not null and c, 'created';
  select job_id, created into b, c from jobs.enqueue(9950, 'poem', ok_params, 'job-key-0001', 'job:spend-0001');
  assert b = a and not c, 'the same key returns the same job, created = false';
  begin perform jobs.enqueue(9951, 'poem', ok_params, 'job-key-0001'); raise exception 'key of another user accepted'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'ai_image', '{"prompt":"x"}', 'job-key-0001'); raise exception 'key of another kind accepted'; exception when sqlstate 'AJ020' then null; end;
  begin perform 1 from jobs.jobs limit 1; raise exception 'core reads jobs.jobs'; exception when insufficient_privilege then null; end;
  begin insert into jobs.jobs(user_id, kind, params, idempotency_key) values (1, 'poem', '{}', 'direct-insert'); raise exception 'core wrote jobs.jobs directly'; exception when insufficient_privilege then null; end;
  begin perform 1 from jobs.outbox limit 1; raise exception 'core reads jobs.outbox'; exception when insufficient_privilege then null; end;
  -- validation: every kind has its own rules, unknown keys are refused
  begin perform jobs.enqueue(9950, 'nope', ok_params, 'job-key-0002'); raise exception 'unknown kind'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(0, 'poem', ok_params, 'job-key-0003'); raise exception 'user 0'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(null, 'poem', ok_params, 'job-key-0004'); raise exception 'null user'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', ok_params, 'short'); raise exception 'short key'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', ok_params, null); raise exception 'null key'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', '[]', 'job-key-0005'); raise exception 'params not an object'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', null, 'job-key-0006'); raise exception 'null params'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', '{"prompt":"x","language":"uz","extra":1}', 'job-key-0007'); raise exception 'unknown key accepted'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', '{"language":"uz"}', 'job-key-0008'); raise exception 'missing prompt'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', '{"prompt":"   ","language":"uz"}', 'job-key-0009'); raise exception 'blank prompt'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', jsonb_build_object('prompt', repeat('a', 501), 'language', 'uz'), 'job-key-0010'); raise exception 'prompt too long'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', '{"prompt":5,"language":"uz"}', 'job-key-0011'); raise exception 'prompt not a string'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', '{"prompt":"x","language":"de"}', 'job-key-0012'); raise exception 'bad language'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', '{"prompt":"x"}', 'job-key-0013'); raise exception 'missing language'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'ai_image', '{"prompt":"x","inputPath":""}', 'job-key-0014'); raise exception 'empty input path'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'ai_image', '{"prompt":"x","inputPath":7}', 'job-key-0015'); raise exception 'input path not a string'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'ai_image', jsonb_build_object('prompt', 'x', 'inputPath', repeat('p', 261)), 'job-key-0016'); raise exception 'input path too long'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'greeting_video', '{"name":"Ali","recipientKind":"boss","language":"uz"}', 'job-key-0017'); raise exception 'bad recipient'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'greeting_video', '{"name":"","recipientKind":"friend","language":"uz"}', 'job-key-0018'); raise exception 'empty name'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'greeting_video', jsonb_build_object('name', repeat('n', 33), 'recipientKind', 'friend', 'language', 'uz'), 'job-key-0019'); raise exception 'name too long'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'greeting_video', '{"recipientKind":"friend","language":"uz"}', 'job-key-0020'); raise exception 'missing name'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', jsonb_build_object('prompt', 'x', 'language', 'uz', 'pad', repeat('z', 5000)), 'job-key-0021'); raise exception 'oversized params'; exception when sqlstate 'AJ020' then null; end;
  begin perform jobs.enqueue(9950, 'poem', ok_params, 'job-key-0022', 'short'); raise exception 'short spend key'; exception when check_violation then null; end;
  perform jobs.enqueue(9950, 'greeting_video', '{"name":"Ali","recipientKind":"friend","language":"ru"}', 'job-key-0023');
  perform jobs.enqueue(9950, 'ai_video', '{"prompt":"x","inputPath":"inputs/a.jpg"}', 'job-key-0024');
  reset role;
  assert (select count(*) from jobs.jobs where user_id = 9950) = 3, 'only the accepted jobs exist (poem, greeting, ai_video)';
  assert (select spend_key from jobs.jobs where id = a) = 'job:spend-0001', 'the spend key is stored for the refund';
  assert (select spend_key from jobs.jobs where idempotency_key = 'job-key-0023') is null, 'no spend key when nothing was charged';
  assert (select state from jobs.jobs where id = a) = 'queued' and (select max_attempts from jobs.jobs where id = a) = 3, 'a new job is queued with the default attempts';
  begin perform jobs.enqueue(9950, 'poem', ok_params, 'job-key-0030', null, a); raise exception 'duplicate id'; exception when unique_violation then null; end;
  raise notice 'V8 JOBS ENQUEUE PASS';
end $$;
