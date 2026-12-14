-- Run after migrations on a scratch DB. Every check raises on failure. Prints PASS lines.
\set ON_ERROR_STOP on
\pset tuples_only on
do $$
declare r record; v_err text;
begin
  -- 1 credit
  select * into r from ledger.apply_entry(1001, 5, 'signup_bonus', 'bonus:2002', 'k1');
  assert r.balance = 5 and r.duplicate = false, 'credit 5';
  -- 2 idempotent replay returns original result, balance unchanged
  select * into r from ledger.apply_entry(1001, 5, 'signup_bonus', 'bonus:2002', 'k1');
  assert r.balance = 5 and r.duplicate = true, 'replay must be duplicate';
  assert (select balance from ledger.accounts where user_id = 1001) = 5, 'balance not double-credited';
  assert (select count(*) from ledger.entries where idempotency_key = 'k1') = 1, 'one entry per key';
  -- 3 spend
  select * into r from ledger.apply_entry(1001, -2, 'spend_design', 'design:gold', 'k2');
  assert r.balance = 3, 'spend 2';
  -- 4 overspend must fail with AJ001 and change nothing
  begin
    perform * from ledger.apply_entry(1001, -4, 'spend_video', 'v', 'k3');
    raise exception 'overspend should have failed';
  exception when sqlstate 'AJ001' then null; end;
  assert (select balance from ledger.accounts where user_id = 1001) = 3, 'balance unchanged after failed overspend';
  assert (select count(*) from ledger.entries where idempotency_key = 'k3') = 0, 'no entry for failed spend';
  -- 5 zero delta rejected
  begin
    perform * from ledger.apply_entry(1001, 0, 'admin_adjust', null, 'k4');
    raise exception 'zero delta should have failed';
  exception when sqlstate 'AJ002' then null; end;
  -- 6 spend from unknown account (no points) fails and does not leave a negative balance
  begin
    perform * from ledger.apply_entry(9999, -1, 'spend_design', null, 'k5');
    raise exception 'spend from empty account should have failed';
  exception when sqlstate 'AJ001' then null; end;
  -- 7 ledger sum equals balance (consistency)
  assert (select sum(delta) from ledger.entries where user_id = 1001) = (select balance from ledger.accounts where user_id = 1001), 'sum(entries) = balance';
  -- 8 invalid reason rejected by check
  begin
    perform * from ledger.apply_entry(1001, 1, 'made_up_reason', null, 'k6');
    raise exception 'bad reason should have failed';
  exception when check_violation then null; end;
  -- 9 stars payment dedupe
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('ch1', 1001, 'pack5', 19, 'points_pack');
  begin
    insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('ch1', 1001, 'pack5', 19, 'points_pack');
    raise exception 'duplicate charge id should have failed';
  exception when unique_violation then null; end;
  raise notice 'LEDGER TESTS PASS (9 checks)';
end $$;

-- core constraints
do $$
begin
  insert into core.users(id, first_name) values (1, 'A'), (2, 'B');
  insert into core.trees(owner_id, title, topic) values (1, 'Tree A', 'friends');
  begin
    insert into core.trees(owner_id, title, topic) values (1, 'Second', 'friends');
    raise exception 'second personal tree should have failed';
  exception when unique_violation then null; end;
  begin
    insert into core.users(id, first_name, referrer_id) values (3, 'C', 3);
    raise exception 'self referral should have failed';
  exception when check_violation or foreign_key_violation then null; end;
  insert into core.guesses(tree_id, guesser_id, display_name, score, answers)
    select id, 2, 'Bobur', 10, '[]' from core.trees where owner_id = 1;
  begin
    insert into core.guesses(tree_id, guesser_id, display_name, score, answers)
      select id, 2, 'Bobur2', 9, '[]' from core.trees where owner_id = 1;
    raise exception 'second guess by same user should have failed';
  exception when unique_violation then null; end;
  begin
    insert into core.guesses(tree_id, guesser_id, display_name, score, answers)
      select id, 1, 'X', 11, '[]' from core.trees where owner_id = 1;
    raise exception 'score 11 should have failed';
  exception when check_violation then null; end;
  raise notice 'CORE TESTS PASS (4 checks)';
end $$;

-- jobs queue: two workers must never get the same job
do $$
declare a int; b int;
begin
  insert into jobs.jobs(user_id, kind, params, idempotency_key) select 1, 'poem', '{}', 'j' || g from generate_series(1, 5) g;
  select count(*) into a from jobs.claim('w1', 3);
  select count(*) into b from jobs.claim('w2', 3);
  assert a = 3 and b = 2, 'claim split 3+2, got ' || a || '+' || b;
  assert (select count(distinct id) from jobs.jobs where state = 'running') = 5, 'all five running once';
  assert (select max(attempts) from jobs.jobs) = 1, 'attempts = 1';
  raise notice 'JOBS TESTS PASS (3 checks)';
end $$;
