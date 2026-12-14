-- ARCHA.22 tests (migration 0017 and later ledger migrations)
do $$
declare ord uuid; r uuid;
begin
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('v7-gift-1', 9701, 'p', 50, 'item');
  ord := ledger.record_gift_order('00000000-0000-4000-8000-0000000097a1', 9701, 9702, 'star', 'v7-gift-1');
  assert ord is not null, 'order recorded';
  assert ledger.refund_gift_order('v7-gift-1') = ord, 'refund marks the order and returns its id';
  assert (select status from ledger.gift_orders where id = ord) = 'refunded', 'order refunded';
  assert (select count(*) from ledger.outbox where topic = 'gift.refunded.v1' and payload->>'orderId' = ord::text) = 1, 'one refunded event';
  assert ledger.refund_gift_order('v7-gift-1') is null, 'a second refund is a no-op';
  assert (select count(*) from ledger.outbox where topic = 'gift.refunded.v1' and payload->>'orderId' = ord::text) = 1, 'no second event';
  assert ledger.refund_gift_order('no-such-charge') is null, 'unknown charge';
  begin insert into ledger.invoices(user_id, item_id, stars, payload, meta) values (9701, 'pack_5', 19, 'inv:v7-big-meta', jsonb_build_object('x', repeat('a', 3000))); raise exception 'huge meta accepted'; exception when check_violation then null; end;
  insert into ledger.invoices(user_id, item_id, stars, payload, meta) values (9701, 'pack_5', 19, 'inv:v7-ok', '{"points":5}');
  assert (select meta->>'points' from ledger.invoices where payload = 'inv:v7-ok') = '5', 'meta stored';
  raise notice 'V7 LEDGER TESTS PASS';
end $$;
do $$
declare e bigint;
begin
  select entry_id into e from ledger.apply_entry(9711, 5, 'admin_adjust', null, 'v7-spend-seed');
  insert into ledger.spend_log(key, user_id, item_id, points, entry_id) values ('v7-spend-key-1', 9711, 'retry', 2, e);
  insert into ledger.spend_log(key, user_id, item_id, points) values ('v7-spend-key-2', 9711, 'video_greeting', 0);
  begin insert into ledger.spend_log(key, user_id, item_id, points) values ('v7-spend-key-3', 9711, 'retry', 2); raise exception 'paid spend without an entry'; exception when check_violation then null; end;
  begin insert into ledger.spend_log(key, user_id, item_id, points, entry_id) values ('v7-spend-key-4', 9711, 'retry', 0, e); raise exception 'free spend with an entry'; exception when check_violation then null; end;
  begin insert into ledger.spend_log(key, user_id, item_id, points, entry_id) values ('v7-spend-key-1', 9711, 'retry', 2, e); raise exception 'duplicate key'; exception when unique_violation then null; end;
  begin insert into ledger.spend_log(key, user_id, item_id, points) values ('short', 9711, 'retry', 0); raise exception 'short key'; exception when check_violation then null; end;
  set local role archajon_ledger;
  update ledger.spend_log set refunded_at = now() where key = 'v7-spend-key-1';
  begin update ledger.spend_log set points = 0 where key = 'v7-spend-key-1'; raise exception 'points rewritten'; exception when insufficient_privilege then null; end;
  begin delete from ledger.spend_log; raise exception 'log deleted'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'V7 SPEND LOG TESTS PASS';
end $$;
