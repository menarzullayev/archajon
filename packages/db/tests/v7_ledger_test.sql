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
do $$
declare n integer; pay uuid;
begin
  -- a clean slate for the global checks
  delete from ledger.reconciliation_runs;
  n := ledger.run_reconciliation();
  assert (select count(*) from ledger.reconciliation_runs) = 7, 'seven checks are journaled';
  raise notice 'reconciliation failures on the shared test data: %', n;
  -- each new check catches its own corruption
  insert into ledger.stars_payments(telegram_charge_id, user_id, invoice_payload, stars, kind) values ('v7-rc-gift', 9731, 'p', 50, 'item'), ('v7-rc-sub', 9732, 'p', 59, 'subscription');
  insert into ledger.invoices(user_id, item_id, stars, payload, status, paid_at) values (9733, 'pack_5', 19, 'inv:v7-rc-orphan', 'paid', now());
  delete from ledger.reconciliation_runs;
  perform ledger.run_reconciliation();
  assert (select details->'missing' ? 'v7-rc-gift' from ledger.reconciliation_runs where check_name = 'paid_gifts_have_orders'), 'a paid gift without an order is found';
  assert (select details->'missing' ? 'v7-rc-sub' from ledger.reconciliation_runs where check_name = 'paid_subscriptions_have_rows'), 'a paid subscription without a row is found';
  assert (select not ok from ledger.reconciliation_runs where check_name = 'paid_invoices_have_payments'), 'a paid invoice without a payment is found';
  perform * from ledger.apply_entry(9734, 3, 'admin_adjust', null, 'v7-rc-spend');
  insert into ledger.spend_log(key, user_id, item_id, points, entry_id) select 'v7-rc-badspend', 9734, 'retry', 2, id from ledger.entries where idempotency_key = 'v7-rc-spend';
  delete from ledger.reconciliation_runs;
  perform ledger.run_reconciliation();
  assert (select not ok from ledger.reconciliation_runs where check_name = 'spends_match_entries'), 'a spend whose entry has another amount is found';
  insert into ledger.invoices(user_id, item_id, stars, payload, status, created_at) select 9750 + g, 'pack_5', 19, 'inv:v7-nolink-' || g, 'created', now() - interval '30 minutes' from generate_series(1, 5) g;
  delete from ledger.reconciliation_runs;
  perform ledger.run_reconciliation();
  assert (select not ok from ledger.reconciliation_runs where check_name = 'invoices_got_links'), 'five invoices without a link for 30 minutes are reported';
  delete from ledger.invoices where payload like 'inv:v7-nolink-%';
  delete from ledger.reconciliation_runs;
  perform ledger.run_reconciliation();
  assert (select ok from ledger.reconciliation_runs where check_name = 'invoices_got_links'), 'no stuck invoices, no alarm';
  -- tidy: the corrupted rows would fail every later check
  delete from ledger.spend_log where key = 'v7-rc-badspend'; delete from ledger.invoices where payload = 'inv:v7-rc-orphan';
  delete from ledger.stars_payments where telegram_charge_id in ('v7-rc-gift', 'v7-rc-sub');
  assert ledger.record_reconciliation('telegram_vs_ledger', true, '{"x":1}') > 0, 'external checks can journal their result';
  raise notice 'V7 RECONCILIATION TESTS PASS';
end $$;
do $$
declare n integer; u bigint;
begin
  -- fraud scan: three rules, one open flag per user and kind per week
  for u in 9741..9775 loop insert into ledger.referral_claims(new_user_id, referrer_id) values (u, 9740); end loop;
  for u in 9741..9745 loop perform * from ledger.apply_entry(9780 + (u % 3), 1, 'daily_marathon', null, 'v7-fr-m-' || u); end loop;
  insert into ledger.accounts(user_id, balance) values (9790, 50) on conflict do nothing;
  for u in 9781..9784 loop
    insert into ledger.accounts(user_id, balance) values (u, 10) on conflict do nothing;
  end loop;
  for u in 1..6 loop insert into ledger.points_transfers(from_user, to_user, amount, key) values (9781 + (u % 4), 9790, 1, 'v7-fr-t-' || u); end loop;
  n := ledger.scan_fraud();
  assert n >= 2, 'the referral funnel and the transfer funnel are flagged';
  assert (select score from ledger.fraud_flags where user_id = 9740 and kind = 'referral_ring') = 70, 'referral flag: 35 referrals = score 70';
  assert (select details->>'senders_24h' from ledger.fraud_flags where user_id = 9790 and kind = 'multi_account') = '4', 'transfer flag knows the sender count';
  assert (select status from ledger.fraud_flags where user_id = 9740) = 'open', 'flags start open';
  assert ledger.scan_fraud() = 0, 'a second scan adds nothing while the flags are open';
  update ledger.fraud_flags set status = 'dismissed', reviewed_at = now() where user_id = 9740;
  assert ledger.scan_fraud() = 0, 'a reviewed flag is not re-raised within the week';
  raise notice 'V7 FRAUD TESTS PASS';
end $$;
do $$
declare p text[]; ok boolean;
begin
  -- F6 rewards: achievements and marathon prizes owed to core, paid through the ledger
  insert into core.users(id, first_name) values (9801, 'R1'), (9802, 'R2') on conflict do nothing;
  insert into core.user_achievements(user_id, code) values (9801, 'gold_tree'), (9801, 'first_guess'), (9802, 'five_friends');
  insert into core.marathons(day, status) values ('2031-01-01', 'open'), ('2031-01-02', 'closed');
  insert into core.marathon_results(marathon_id, user_id, rank, score, reward_points)
    select m.id, 9801, 1, 10, 20 from core.marathons m where m.day in ('2031-01-01', '2031-01-02');
  assert (select count(*) from core.pending_rewards(1000) where user_id = 9801 and kind = 'achievement') = 1, 'only achievements with a reward are owed (first_guess pays 0)';
  assert (select count(*) from core.pending_rewards(1000) where user_id = 9802) = 1, 'second user: one achievement';
  assert (select count(*) from core.pending_rewards(1000) where kind = 'marathon' and user_id = 9801) = 1, 'an open marathon pays nothing; a closed one does';
  assert (select key from core.pending_rewards(1000) where kind = 'achievement' and user_id = 9801) = 'ach:9801:gold_tree', 'stable idempotency key';
  assert (select count(*) from core.pending_rewards(1)) <= 2, 'the limit applies per kind';
  assert core.mark_reward_paid('achievement', 9801, 'gold_tree'), 'first mark returns true';
  assert not core.mark_reward_paid('achievement', 9801, 'gold_tree'), 'second mark returns false';
  assert (select count(*) from core.pending_rewards(1000) where user_id = 9801 and kind = 'achievement') = 0, 'a paid achievement is no longer owed';
  assert (select status from core.marathons where day = '2031-01-02') = 'closed', 'still closed before the prize is paid';
  assert core.mark_reward_paid('marathon', 9801, (select id::text from core.marathons where day = '2031-01-02')), 'marathon prize marked';
  assert (select status from core.marathons where day = '2031-01-02') = 'paid', 'the marathon becomes paid when nothing is left';
  begin perform core.mark_reward_paid('bogus', 1, 'x'); raise exception 'unknown kind accepted'; exception when others then if sqlerrm = 'unknown kind accepted' then raise; end if; end;
  assert (select count(*) from jobs.schedules where name = 'ledger.pay_rewards') = 1, 'the payout schedule exists';
  raise notice 'V7 REWARDS TESTS PASS';
end $$;
