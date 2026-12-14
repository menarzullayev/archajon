-- 0020 ARCHA.22 (ledger F4): integrity checks that run on a schedule, fraud flags that get written, reconciliation journal helper.
create function ledger.record_reconciliation(p_check text, p_ok boolean, p_details jsonb default '{}') returns bigint language sql as $$
  insert into ledger.reconciliation_runs(check_name, ok, details) values (p_check, p_ok, coalesce(p_details, '{}')) returning id;
$$;

-- the hourly check: the original two plus the checks for gifts, subscriptions, invoices and spends. Returns how many checks failed.
create or replace function ledger.run_reconciliation() returns integer language plpgsql as $$
declare bad jsonb; failures integer := 0;
begin
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'balance', x.balance, 'sum', x.s)), '[]') into bad
  from (select a.user_id, a.balance, coalesce(sum(e.delta), 0) as s from ledger.accounts a
        left join ledger.entries e on e.user_id = a.user_id group by a.user_id, a.balance
        having a.balance <> coalesce(sum(e.delta), 0) limit 100) x;
  perform ledger.record_reconciliation('balance_equals_entries', bad = '[]'::jsonb, jsonb_build_object('mismatches', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;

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

-- fraud signals (D4: flags and limits only, nothing is blocked automatically). One open flag per user and kind per week.
create function ledger.scan_fraud() returns integer language plpgsql as $$
declare n integer := 0; k integer;
begin
  -- a referrer with a very large number of referral credits in a day
  insert into ledger.fraud_flags(user_id, kind, score, details)
    select c.referrer_id, 'referral_ring', least(100, c.n * 2), jsonb_build_object('referrals_24h', c.n)
      from (select referrer_id, count(*) n from ledger.referral_claims where created_at > now() - interval '24 hours' group by referrer_id having count(*) >= 30) c
     where not exists (select 1 from ledger.fraud_flags f where f.user_id = c.referrer_id and f.kind = 'referral_ring' and f.created_at > now() - interval '7 days');
  get diagnostics k = row_count; n := n + k;
  -- earning faster than a person plays: many earn credits within one hour
  insert into ledger.fraud_flags(user_id, kind, score, details)
    select c.user_id, 'velocity', least(100, c.n * 2), jsonb_build_object('earn_entries_1h', c.n)
      from (select user_id, count(*) n from ledger.entries
             where delta > 0 and reason in ('referral','daily_marathon','achievement','promo_redeem') and created_at > now() - interval '1 hour'
             group by user_id having count(*) >= 30) c
     where not exists (select 1 from ledger.fraud_flags f where f.user_id = c.user_id and f.kind = 'velocity' and f.created_at > now() - interval '7 days');
  get diagnostics k = row_count; n := n + k;
  -- one receiver collecting points from several senders (accounts feeding one account)
  insert into ledger.fraud_flags(user_id, kind, score, details)
    select c.to_user, 'multi_account', least(100, 40 + c.senders * 5), jsonb_build_object('senders_24h', c.senders, 'transfers_24h', c.n)
      from (select to_user, count(*) n, count(distinct from_user) senders from ledger.points_transfers where created_at > now() - interval '24 hours'
             group by to_user having count(*) >= 5 and count(distinct from_user) >= 3) c
     where not exists (select 1 from ledger.fraud_flags f where f.user_id = c.to_user and f.kind = 'multi_account' and f.created_at > now() - interval '7 days');
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;

insert into jobs.schedules(name, cron, next_run_at) values
  ('ledger.run_reconciliation', '7 * * * *',    now()),
  ('ledger.reconcile_telegram', '20 4 * * *',   now()),
  ('ledger.scan_fraud',         '*/30 * * * *', now());
