-- 0031 (FLOWS-1 achievements by name) and 0032 (marketing source tracking) tests.
do $$
declare t1 uuid; t2 uuid; g text[]; i integer; failed boolean;
begin
  insert into core.users(id, first_name) select 9400 + x, 'U' || x from generate_series(0, 9) x;
  insert into core.trees(id, owner_id, title, topic) values (gen_random_uuid(), 9400, 'T', 'friends') returning id into t1;
  insert into core.trees(id, owner_id, title, topic) values (gen_random_uuid(), 9401, 'T2', 'friends') returning id into t2;

  -- first_tree: once
  assert core.grant_achievements('tree.created.v1', 9400, t1) = '{first_tree}', '0031: the first tree event grants first_tree';
  assert core.grant_achievements('tree.created.v1', 9400, t1) = '{}', '0031: a repeated event grants nothing';
  assert (select count(*) from core.user_achievements where user_id = 9400) = 1, '0031: one row';

  -- first_guess goes to the guesser, nothing else yet
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t1, 9402, 'G', 5, '[0,0,0,0,0,0,0,0,0,0]');
  assert core.grant_achievements('guess.submitted.v1', 9400, t1, 9402) = '{first_guess}', '0031: the guesser gets first_guess, the owner nothing yet';
  assert not exists (select 1 from core.user_achievements where user_id = 9400 and code <> 'first_tree'), '0031: a friend''s guess gives the owner no achievement by itself';
  assert core.grant_achievements('guess.submitted.v1', 9400, t1, 9402) = '{}', '0031: a repeated guess event grants nothing';

  -- 3 guessers -> level silver -> silver_tree; 5 distinct -> five_friends; 10 -> gold_tree
  for i in 1..2 loop
    insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t1, 9402 + i, 'G', 5, '[0,0,0,0,0,0,0,0,0,0]');
  end loop;
  update core.trees set level = 'silver' where id = t1;
  assert core.grant_achievements('guess.submitted.v1', 9400, t1, 9404) = '{first_guess,silver_tree}', '0031: silver';
  assert exists (select 1 from core.user_achievements where user_id = 9400 and code = 'silver_tree'), '0031: silver_tree is granted at level silver';
  assert not exists (select 1 from core.user_achievements where user_id = 9400 and code in ('five_friends','gold_tree')), '0031: not yet five friends, not gold';
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t1, 9405, 'G', 5, '[0,0,0,0,0,0,0,0,0,0]'), (t1, 9406, 'G', 5, '[0,0,0,0,0,0,0,0,0,0]');
  assert 'five_friends' = any(core.grant_achievements('guess.submitted.v1', 9400, t1, 9406)), '0031: the 5th distinct guesser grants five_friends';
  assert not exists (select 1 from core.user_achievements where user_id = 9400 and code = 'gold_tree'), '0031: gold needs level gold';
  update core.trees set level = 'gold' where id = t1;
  assert core.grant_achievements('guess.submitted.v1', 9400, t1, 9406) = '{gold_tree}', '0031: gold_tree at level gold';
  assert (select sum(a.reward_points) from core.user_achievements ua join core.achievements a using (code) where ua.user_id = 9400) = 7, '0031: the owner can never earn more than 7 points in total';

  -- a soft-deleted guess does not count toward five_friends
  update core.guesses set deleted_at = now() where tree_id = t1 and guesser_id in (9405, 9406);
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (t2, 9403, 'G', 5, '[0,0,0,0,0,0,0,0,0,0]');
  assert core.grant_achievements('guess.submitted.v1', 9401, t2, 9403) = '{first_guess}', '0031: first_guess for the other guesser';
  assert not exists (select 1 from core.user_achievements where user_id = 9401 and code = 'five_friends'), '0031: one friend is not five';

  -- a deleted tree grants no level, and nothing is written for it (a grant inside a half-evaluated AND would write anyway)
  update core.users set deleted_at = null where id = 9408;
  insert into core.trees(id, owner_id, title, topic, level, deleted_at) values (gen_random_uuid(), 9408, 'D', 'friends', 'gold', now()) returning id into t2;
  assert core.grant_achievements('guess.submitted.v1', 9408, t2, 9407) = '{first_guess}', '0031: a deleted gold tree grants first_guess to the guesser only';
  assert not exists (select 1 from core.user_achievements where user_id = 9408), '0031: a deleted tree grants its owner nothing';

  -- the two ungranted codes are refused, and so is an unknown topic
  failed := false; begin perform core.grant_achievement(9400, 'streak_7'); exception when sqlstate 'AJ011' then failed := true; end;
  assert failed, '0031: streak_7 is never granted';
  failed := false; begin perform core.grant_achievement(9400, 'midnight_open'); exception when sqlstate 'AJ011' then failed := true; end;
  assert failed, '0031: midnight_open is never granted';
  failed := false; begin perform core.grant_achievements('tree.deleted.v1', 9400, t1); exception when sqlstate 'AJ011' then failed := true; end;
  assert failed, '0031: an unknown topic is refused';
  -- an erased user gets nothing
  update core.users set deleted_at = now() where id = 9409;
  assert core.grant_achievements('tree.created.v1', 9409, t1) = '{}', '0031: a deleted account is not granted anything';
  -- the pay path sees exactly the unpaid rows with points
  assert (select count(*) from core.pending_rewards(100) where user_id = 9400) = 4, '0031: first_tree, five_friends, silver_tree, gold_tree wait for payment (first_guess pays 0)';

  -- ===== 0032 sources =====
  assert core.record_source(9410, 'tg') = true, '0032: the first start stores the source';
  assert core.record_source(9410, 'ig') = false, '0032: a later start with another code changes nothing';
  assert (select source from core.user_sources where user_id = 9410) = 'tg', '0032: the first source wins';
  failed := false; begin perform core.record_source(9411, 'Bad Code'); exception when sqlstate 'AJ011' then failed := true; end;
  assert failed, '0032: a code outside [a-z0-9_]{1,32} is refused';
  failed := false; begin perform core.record_source(9411, repeat('a', 33)); exception when sqlstate 'AJ011' then failed := true; end;
  assert failed, '0032: 33 characters are refused';
  perform core.record_source(9402, 'yt'); perform core.record_source(9403, 'yt'); perform core.record_source(9400, 'ref');
  assert core.record_source_purchase(9402, 'ch_a', 50) = true and core.record_source_purchase(9402, 'ch_a', 50) = false, '0032: a charge is stored once';
  assert core.record_source_purchase(9407, 'ch_none', 50) = false, '0032: a person without a source stores no purchase';
  perform core.record_source_purchase(9403, 'ch_b', 30);
  assert core.refund_source_purchase('ch_b') = true and core.refund_source_purchase('ch_b') = false, '0032: a refund is marked once';
  assert core.refund_source_purchase('ch_unknown') = false, '0032: an unknown charge is ignored';
  perform core.record_source_purchase(9400, 'ch_c', 20);
  insert into core.trees(owner_id, title, topic) values (9403, 'Y', 'friends');
  assert (select count(*) from core.trees where owner_id in (9400, 9401, 9402, 9403)) = 3, '0032: setup trees';
  -- report: yt = 2 starts, 1 tree (9403), 1 purchase of 50 (the refunded one is not counted); ref = 1 start, 1 tree (9400), 1 purchase of 20; tg = 1 start
  assert (select row(starts, trees, purchases, stars) from core.source_report(current_date - 1, current_date + 1) where source = 'yt') = row(2::bigint, 1::bigint, 1::bigint, 50::bigint), '0032: yt row';
  assert (select row(starts, trees, purchases, stars) from core.source_report(current_date - 1, current_date + 1) where source = 'ref') = row(1::bigint, 1::bigint, 1::bigint, 20::bigint), '0032: ref row';
  assert (select row(starts, trees, purchases, stars) from core.source_report(current_date - 1, current_date + 1) where source = 'tg') = row(1::bigint, 0::bigint, 0::bigint, 0::bigint), '0032: tg row';
  assert (select array_agg(source order by source) from core.source_report(current_date - 1, current_date + 1)) = array['ref','tg','yt'], '0032: only sources with activity';
  assert not exists (select 1 from core.source_report(current_date - 10, current_date - 5)), '0032: a range without activity is empty';
  assert (select source from core.source_report(current_date - 1, current_date + 1) limit 1) = 'yt', '0032: the biggest source (by starts) is first';

  -- account deletion erases the source and the purchase rows
  update core.users set deleted_at = now() where id = 9402;
  assert not exists (select 1 from core.user_sources where user_id = 9402) and not exists (select 1 from core.source_purchases where user_id = 9402), '0032: deleting the account removes its source and purchases';
  assert exists (select 1 from core.user_sources where user_id = 9403), '0032: others stay';
end $$;
