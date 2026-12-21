-- 0083 (2026-12-21): ledger.run_reconciliation works in bounded batches instead of one full scan (27.7 s on prod, limit 10 s).
--   1. incremental: accounts that received entries since the watermark (entries.id), at most 50 000 entries per run;
--   2. sweep: a full check of every account, 50 000 accounts per run, keyset by user_id, restarting from the start after the last account.
-- The watermark starts at the newest entry that exists when this migration runs; history before it is covered by the sweep.
-- An entry that commits after a newer id is seen is missed by pass 1 and caught by pass 2 within one sweep cycle.
-- One 'balance_equals_entries' result per run (ok only if neither pass finds a mismatch), exactly as before.
-- The other five checks are unchanged from 0020.

create table ledger.reconciliation_state (
  name        text primary key,
  cursor_id   bigint not null default 0,
  updated_at  timestamptz not null default now()
);
insert into ledger.reconciliation_state(name, cursor_id)
  values ('entries_watermark', (select coalesce(max(id), 0) from ledger.entries)), ('balance_sweep', 0);

-- accounts (of the given users) whose balance differs from the sum of their entries
create function ledger.balance_mismatches(p_users bigint[])
returns table(user_id bigint, balance bigint, s bigint) language sql stable as $$
  select a.user_id, a.balance, coalesce(x.s, 0)
    from ledger.accounts a
    left join (select e.user_id, sum(e.delta)::bigint as s from ledger.entries e where e.user_id = any(p_users) group by e.user_id) x
           on x.user_id = a.user_id
   where a.user_id = any(p_users) and a.balance <> coalesce(x.s, 0);
$$;

create or replace function ledger.run_reconciliation() returns integer language plpgsql as $$
declare bad jsonb; failures integer := 0; w bigint; hi bigint; users bigint[]; c bigint; batch bigint[]; found jsonb := '[]'; last_user bigint;
begin
  -- 1. pass 1: accounts that got entries since the watermark
  select cursor_id into w from ledger.reconciliation_state where name = 'entries_watermark' for update;
  select max(x.id) into hi from (select id from ledger.entries where id > w order by id limit 50000) x;
  if hi is not null then
    select coalesce(array_agg(distinct e.user_id), '{}') into users from ledger.entries e where e.id > w and e.id <= hi;
    select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'balance', m.balance, 'sum', m.s)), '[]') into bad
      from (select * from ledger.balance_mismatches(users) limit 100) m;
    found := bad;
    update ledger.reconciliation_state set cursor_id = hi, updated_at = now() where name = 'entries_watermark';
  end if;

  -- 2. pass 2: the next batch of accounts of the full sweep
  select cursor_id into c from ledger.reconciliation_state where name = 'balance_sweep' for update;
  select coalesce(array_agg(x.user_id order by x.user_id), '{}') into batch
    from (select user_id from ledger.accounts where user_id > c order by user_id limit 50000) x;
  if cardinality(batch) = 0 then   -- the cycle ended: start again from the first account, in this same run
    c := 0;
    select coalesce(array_agg(x.user_id order by x.user_id), '{}') into batch
      from (select user_id from ledger.accounts where user_id > c order by user_id limit 50000) x;
  end if;
  if cardinality(batch) > 0 then
    select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'balance', m.balance, 'sum', m.s)), '[]') into bad
      from (select * from ledger.balance_mismatches(batch) limit 100) m;
    if found = '[]'::jsonb then found := bad; else found := found || bad; end if;
    last_user := batch[cardinality(batch)];
    update ledger.reconciliation_state set cursor_id = last_user, updated_at = now() where name = 'balance_sweep';
    perform ledger.record_reconciliation('balance_sweep_progress', true,
      jsonb_build_object('from_user_exclusive', c, 'to_user', last_user, 'accounts', cardinality(batch), 'entries_to', hi));
  else
    update ledger.reconciliation_state set cursor_id = 0, updated_at = now() where name = 'balance_sweep';
  end if;

  perform ledger.record_reconciliation('balance_equals_entries', found = '[]'::jsonb,
    jsonb_build_object('mismatches', found, 'entries_to', hi, 'sweep_to', last_user));
  if found <> '[]'::jsonb then failures := failures + 1; end if;

  select coalesce(jsonb_agg(p.telegram_charge_id), '[]') into bad from ledger.stars_payments p
   where p.kind = 'points_pack' and p.status = 'paid'
     and not exists (select 1 from ledger.entries e where e.idempotency_key = 'tgcharge:' || p.telegram_charge_id);
  perform ledger.record_reconciliation('paid_packs_have_entries', bad = '[]'::jsonb, jsonb_build_object('missing', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;

  select coalesce(jsonb_agg(p.telegram_charge_id), '[]') into bad from ledger.stars_payments p
   where p.kind = 'item' and p.status = 'paid' and not exists (select 1 from ledger.gift_orders g where g.telegram_charge_id = p.telegram_charge_id);
  perform ledger.record_reconciliation('paid_gifts_have_orders', bad = '[]'::jsonb, jsonb_build_object('missing', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;

  select coalesce(jsonb_agg(p.telegram_charge_id), '[]') into bad from ledger.stars_payments p
   where p.kind = 'subscription' and p.status = 'paid' and not exists (select 1 from ledger.subscriptions s where s.user_id = p.user_id);
  perform ledger.record_reconciliation('paid_subscriptions_have_rows', bad = '[]'::jsonb, jsonb_build_object('missing', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;

  select coalesce(jsonb_agg(i.id), '[]') into bad from ledger.invoices i
   where i.status = 'paid' and not exists (select 1 from ledger.stars_payments p where p.invoice_payload = i.payload);
  perform ledger.record_reconciliation('paid_invoices_have_payments', bad = '[]'::jsonb, jsonb_build_object('missing', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;

  select coalesce(jsonb_agg(s.key), '[]') into bad from ledger.spend_log s left join ledger.entries e on e.id = s.entry_id
   where s.points > 0 and (e.id is null or e.delta <> -s.points or e.user_id <> s.user_id);
  perform ledger.record_reconciliation('spends_match_entries', bad = '[]'::jsonb, jsonb_build_object('mismatches', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;

  -- Telegram trouble shows up as invoices that never got a link: the user pressed buy, the link call failed and nobody retried
  select coalesce(jsonb_agg(i.id), '[]') into bad from ledger.invoices i
   where i.status = 'created' and i.link is null and i.created_at < now() - interval '10 minutes' and i.created_at > now() - interval '1 day'
   having count(*) >= 5;
  bad := coalesce(bad, '[]'::jsonb);
  perform ledger.record_reconciliation('invoices_got_links', bad = '[]'::jsonb, jsonb_build_object('stuck', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;
  return failures;
end $$;

grant select, insert, update on ledger.reconciliation_state to archajon_ledger;
grant execute on function ledger.balance_mismatches(bigint[]) to archajon_ledger;
