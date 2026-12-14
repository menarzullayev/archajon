do $$
begin
  insert into core.users(id, first_name) values (9001, 'R'), (9002, 'N'), (9003, 'O');
  update core.users set referrer_id = 9001 where id = 9002;          -- first set is allowed
  begin
    update core.users set referrer_id = 9003 where id = 9002;        -- rewrite must fail
    raise exception 'referrer rewrite should have failed';
  exception when sqlstate 'AJ003' then null; end;
  begin
    update core.users set referrer_id = null where id = 9002;        -- removal must fail
    raise exception 'referrer removal should have failed';
  exception when sqlstate 'AJ003' then null; end;
  update core.users set first_name = 'N2' where id = 9002;           -- unrelated updates still work
  assert (select referrer_id from core.users where id = 9002) = 9001, 'referrer unchanged';
  assert (select count(*) from pg_indexes where indexname in
          ('guesses_created_idx','guesses_guesser_idx','users_region_idx','ledger_referral_daily_idx','ledger_referral_newuser_idx')) = 5, 'five indexes exist';
  raise notice 'HARDENING TESTS PASS (4 checks)';
end $$;
