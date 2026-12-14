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
do $$
declare n integer;
begin
  insert into ledger.subscriptions(user_id, plan, telegram_charge_id, current_period_end, status) values
    (9721, 'pro', 'v7-sub-a', now() + interval '10 days', 'active'), (9722, 'pro', 'v7-sub-b', now() - interval '1 minute', 'active'),
    (9723, 'pro', 'v7-sub-c', now() - interval '1 minute', 'cancelled'), (9724, 'pro', 'v7-sub-d', now() + interval '2 days', 'cancelled'),
    (9725, 'pro', 'v7-sub-e', now() - interval '1 day', 'expired');
  insert into ledger.entitlements(user_id, item_id, source) values (9722, 'all_tree_designs', 'subscription'), (9722, 'design3d:x', 'points'), (9723, 'all_card_designs', 'subscription');
  assert ledger.is_pro(9721) and ledger.is_pro(9724), 'active and cancelled-but-paid subscriptions are Pro';
  assert not ledger.is_pro(9722) and not ledger.is_pro(9725) and not ledger.is_pro(9999999), 'lapsed, expired and unknown users are not';
  assert ledger.expire_due_subscriptions() = 2, 'two lapsed subscriptions (active and cancelled) expire';
  assert (select count(*) from ledger.subscription_events where kind = 'expired' and user_id in (9722, 9723)) = 2, 'one expired event each';
  assert (select status from ledger.subscriptions where user_id = 9721) = 'active' and (select status from ledger.subscriptions where user_id = 9724) = 'cancelled', 'paid periods untouched';
  assert (select array_agg(item_id) from ledger.entitlements where user_id = 9722) = array['design3d:x'], 'only the subscription-sourced rows are taken back';
  assert not exists (select 1 from ledger.entitlements where user_id = 9723), 'cancelled one loses its Pro designs too';
  assert ledger.expire_due_subscriptions() = 0, 'nothing is expired twice';
  raise notice 'V7 SUBSCRIPTION TESTS PASS';
end $$;
