do $$
declare r record; i int; fails int; lim int;
begin
  -- 21 price catalogue: no overlapping validity, kind consistency, seed equals the code constants (checked in TS too)
  begin insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('pack_5','points_pack',5,17,'2026-12-20+05'); raise exception 'overlap accepted';
  exception when sqlstate 'AJ005' then null; end;
  update ledger.price_catalog set valid_to = '2027-01-10+05' where item_id = 'pack_5';
  insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('pack_5','points_pack',5,17,'2027-01-10+05'); -- next period is fine
  begin insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('weird','points_pack',5,null,'2026-12-20+05'); raise exception 'pack without stars';
  exception when check_violation then null; end;
  begin insert into ledger.price_catalog(item_id, kind, points, stars, valid_from, valid_to) values ('weird2','subscription',null,9,'2026-12-20+05','2026-12-19+05'); raise exception 'valid_to before from';
  exception when check_violation then null; end;

  -- 54 earn limits inside apply_entry
  begin perform * from ledger.apply_entry(2001, 2, 'referral', null, 'e-ev1'); raise exception 'per-event limit not enforced';
  exception when sqlstate 'AJ004' then null; end;
  for i in 1..50 loop perform * from ledger.apply_entry(2001, 1, 'referral', 'r' || i, 'e-day-' || i); end loop;
  begin perform * from ledger.apply_entry(2001, 1, 'referral', 'r51', 'e-day-51'); raise exception 'daily limit not enforced';
  exception when sqlstate 'AJ004' then null; end;
  assert (select balance from ledger.accounts where user_id = 2001) = 50, 'exactly 50 credited';
  perform * from ledger.apply_entry(2001, 1, 'referral', 'r1', 'e-day-1');   -- replay of an old key stays a harmless duplicate
  update ledger.earn_limits set enabled = false where reason = 'referral';
  perform * from ledger.apply_entry(2001, 1, 'referral', 'r52', 'e-day-52'); -- limit disabled: allowed
  update ledger.earn_limits set enabled = true where reason = 'referral';

  -- 23 promo codes
  insert into ledger.promo_codes(code, reward_points, max_uses) values ('WELCOME10', 10, 1);
  select * into r from ledger.redeem_promo('welcome10', 2002, 'promo-k-2002');
  assert r.balance = 10 and r.duplicate = false, 'promo credited (case-insensitive code)';
  select * into r from ledger.redeem_promo('WELCOME10', 2002, 'promo-k-2002b');
  assert r.duplicate = true and r.balance = 10, 'same user twice = duplicate, no extra points';
  begin perform * from ledger.redeem_promo('WELCOME10', 2003, 'promo-k-2003'); raise exception 'exhausted promo accepted';
  exception when sqlstate 'AJ007' then null; end;
  begin perform * from ledger.redeem_promo('NOPE_CODE', 2003, 'promo-k-2003b'); raise exception 'unknown promo accepted';
  exception when sqlstate 'AJ006' then null; end;
  begin insert into ledger.promo_codes(code, reward_points) values ('bad code', 5); raise exception 'bad code format';
  exception when check_violation then null; end;

  -- 24 transfers
  perform * from ledger.apply_entry(2010, 40, 'signup_bonus', null, 't-seed-2010');
  select * into r from ledger.transfer_points(2010, 2011, 30, 't-1');
  assert r.from_balance = 10 and r.duplicate = false, 'transfer ok';
  assert (select balance from ledger.accounts where user_id = 2011) = 30, 'receiver credited';
  select * into r from ledger.transfer_points(2010, 2011, 30, 't-1');
  assert r.duplicate = true and (select balance from ledger.accounts where user_id = 2010) = 10, 'replay is a no-op';
  begin perform * from ledger.transfer_points(2010, 2011, 21, 't-2'); raise exception 'overspend/limit accepted';
  exception when sqlstate 'AJ009' or sqlstate 'AJ001' then null; end;
  begin perform * from ledger.transfer_points(2010, 2010, 1, 't-3'); raise exception 'self transfer';
  exception when sqlstate 'AJ008' then null; end;
  perform * from ledger.apply_entry(2010, 60, 'signup_bonus', null, 't-seed2-2010');
  begin perform * from ledger.transfer_points(2010, 2012, 25, 't-4'); raise exception 'daily 50 limit not enforced (30+25)';
  exception when sqlstate 'AJ009' then null; end;
  assert (select count(*) from ledger.points_transfers where key = 't-4') = 0, 'failed transfer leaves no row';
  begin perform * from ledger.transfer_points(2013, 2014, 5, 't-5'); raise exception 'transfer from empty account';
  exception when sqlstate 'AJ001' then null; end;
  assert (select count(*) from ledger.entries where idempotency_key like 't-5:%') = 0, 'failed transfer leaves no entries';

  -- 28 refunds, 26 invoices, 22 referral claims, 29/30 gifts, 58 fraud
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('chg-r1', 2020, 'p', 19, 'points_pack');
  insert into ledger.refund_requests(charge_id, user_id, reason) values ('chg-r1', 2020, 'mistake');
  begin insert into ledger.refund_requests(charge_id, user_id) values ('chg-r1', 2020); raise exception 'two active refund requests';
  exception when unique_violation then null; end;
  begin update ledger.refund_requests set status = 'approved'; raise exception 'approved without decided_by';
  exception when check_violation then null; end;
  begin insert into ledger.invoices(user_id, item_id, stars, payload, status) values (2020, 'pack_5', 19, 'pl-1', 'paid'); raise exception 'paid without paid_at';
  exception when check_violation then null; end;
  insert into ledger.referral_claims(new_user_id, referrer_id) values (3001, 3000);
  begin insert into ledger.referral_claims(new_user_id, referrer_id) values (3001, 3002); raise exception 'second referrer for same user';
  exception when unique_violation then null; end;
  begin insert into ledger.referral_claims(new_user_id, referrer_id) values (3003, 3003); raise exception 'self referral claim';
  exception when check_violation then null; end;
  insert into ledger.gift_catalog(id, name_uz, stars) values ('star_gift','Yulduz',10);
  begin insert into ledger.gift_orders(tree_id, sender_id, owner_id, gift_id, stars) values (gen_random_uuid(), 5, 5, 'star_gift', 10); raise exception 'gift to self';
  exception when check_violation then null; end;
  begin insert into ledger.gift_orders(tree_id, sender_id, owner_id, gift_id, stars) values (gen_random_uuid(), 5, 6, 'nope', 10); raise exception 'unknown gift';
  exception when foreign_key_violation then null; end;
  begin insert into ledger.fraud_flags(user_id, kind, score, status) values (9, 'velocity', 101, 'open'); raise exception 'score above 100';
  exception when check_violation then null; end;

  -- 55 reconciliation prep: remove leftovers of earlier tests (superuser) so the clean-state check is meaningful
  delete from ledger.refund_requests where charge_id = 'chg-r1';
  delete from ledger.stars_payments where telegram_charge_id in ('chg-r1', 'ch1');
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('chg-ok', 2030, 'p', 19, 'points_pack');
  perform * from ledger.apply_entry(2030, 5, 'purchase_pack', 'pack:pack_5', 'tgcharge:chg-ok');
end $$;

do $$
declare fails int;
begin
  assert ledger.run_reconciliation() = 0, 'clean ledger reconciles';
  update ledger.accounts set balance = balance + 7 where user_id = 2030;
  assert ledger.run_reconciliation() = 1, 'corrupted balance detected';
  update ledger.accounts set balance = balance - 7 where user_id = 2030;
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('chg-missing', 2031, 'p', 19, 'points_pack');
  assert ledger.run_reconciliation() = 1, 'paid pack without entry detected';
  assert (select count(*) from ledger.reconciliation_runs where not ok) = 2, 'failures journaled';
  raise notice 'V2 LEDGER TESTS PASS';
end $$;
