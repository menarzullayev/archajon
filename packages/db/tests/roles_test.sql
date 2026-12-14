-- Each service role can touch only its own schema; ledger history is append-only even for the ledger role.
do $$
declare ok boolean;
begin
  -- core role must NOT read ledger or jobs
  set local role archajon_core;
  begin perform 1 from ledger.accounts limit 1; raise exception 'core read ledger.accounts should be denied';
  exception when insufficient_privilege then null; end;
  begin perform 1 from jobs.jobs limit 1; raise exception 'core read jobs.jobs should be denied';
  exception when insufficient_privilege then null; end;
  perform 1 from core.users limit 1;  -- own schema works
  reset role;

  -- ledger role: can apply entries, cannot rewrite history
  set local role archajon_ledger;
  perform * from ledger.apply_entry(8001, 3, 'signup_bonus', null, 'role-k1');
  begin update ledger.entries set delta = 999 where idempotency_key = 'role-k1'; raise exception 'update on entries should be denied';
  exception when insufficient_privilege then null; end;
  begin delete from ledger.entries where idempotency_key = 'role-k1'; raise exception 'delete on entries should be denied';
  exception when insufficient_privilege then null; end;
  begin perform 1 from core.users limit 1; raise exception 'ledger read core.users should be denied';
  exception when insufficient_privilege then null; end;
  reset role;

  -- bot role: only bot schema
  set local role archajon_bot;
  insert into bot.processed_updates(update_id) values (1);
  begin insert into bot.processed_updates(update_id) values (1); raise exception 'duplicate update id should fail';
  exception when unique_violation then null; end;
  begin perform 1 from ledger.entries limit 1; raise exception 'bot read ledger should be denied';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'ROLE ISOLATION TESTS PASS (10 checks)';
end $$;
