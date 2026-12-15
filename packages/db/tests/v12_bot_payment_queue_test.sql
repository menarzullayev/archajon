-- Migration 0029: bot.pending_payments (durable retry queue for Stars payments).
do $$
declare r record; st text; n integer; t1 timestamptz;
begin
  -- enqueue is idempotent: the same charge twice is one row
  assert bot.payment_enqueue('paid:c1', 'paid', 1001, '{"telegramChargeId":"c1"}', 0), '0029: first enqueue is new';
  assert not bot.payment_enqueue('paid:c1', 'paid', 1001, '{"telegramChargeId":"c1"}', 0), '0029: a duplicate delivery is not queued twice';
  assert (select count(*) from bot.pending_payments where key = 'paid:c1') = 1, '0029: one row per charge';

  -- claim counts the attempt and leases the item: a second claim does not hand it out again
  select * into r from bot.payment_claim(10, 30) where key = 'paid:c1';
  assert r.key = 'paid:c1' and r.attempts = 1 and r.status = 'sending', '0029: claim -> sending, attempts 1';
  assert (select count(*) from bot.payment_claim(10, 30) where key = 'paid:c1') = 0, '0029: a leased item is not claimed twice';

  -- the grace period keeps the worker away while the handler is still trying inline
  assert bot.payment_enqueue('paid:grace', 'paid', 1002, '{}', 3600);
  assert (select count(*) from bot.pending_payments where key = 'paid:grace' and status <> 'pending') = 0, '0029: an item inside its grace period is not claimed';

  -- crash: the lease ran out, the item is claimed again (attempts 2), nothing is lost
  update bot.pending_payments set next_attempt_at = now() - interval '1 second' where key = 'paid:c1';
  select * into r from bot.payment_claim(10, 30) where key = 'paid:c1';
  assert r.attempts = 2, '0029: an expired lease is reclaimed and counted';

  -- backoff doubles and is capped; 12 attempts max
  st := bot.payment_retry('paid:c1', 'Error', 10, 60, 12);
  assert st = 'pending', '0029: below the cap it stays pending';
  assert (select next_attempt_at between now() + interval '15 seconds' and now() + interval '25 seconds' from bot.pending_payments where key = 'paid:c1'), '0029: attempt 2 waits base*2 = 20 s';
  update bot.pending_payments set attempts = 9, status = 'sending' where key = 'paid:c1';
  st := bot.payment_retry('paid:c1', 'Error', 10, 60, 12);
  assert (select next_attempt_at between now() + interval '55 seconds' and now() + interval '65 seconds' from bot.pending_payments where key = 'paid:c1'), '0029: the wait is capped at 60 s';
  update bot.pending_payments set attempts = 12, status = 'sending' where key = 'paid:c1';
  st := bot.payment_retry('paid:c1', repeat('x', 500), 10, 60, 12);
  assert st = 'failed', '0029: at the attempt cap the item is failed';
  assert (select length(last_error) = 80 from bot.pending_payments where key = 'paid:c1'), '0029: the stored error is short';
  assert (select count(*) from bot.payment_claim(10, 30) where key = 'paid:c1') = 0, '0029: a failed item is never claimed again';

  -- the owner alert path: listed until it is marked alerted
  assert (select count(*) from bot.payment_unalerted(10) where key = 'paid:c1') = 1, '0029: failed item waits for the owner alert';
  perform bot.payment_alerted('paid:c1');
  assert (select count(*) from bot.payment_unalerted(10)) = 0, '0029: an alerted item is not listed again';

  -- done is final; a late retry after done changes nothing
  assert bot.payment_enqueue('paid:c2', 'paid', 1003, '{}', 0);
  perform bot.payment_claim(10, 30);
  perform bot.payment_done('paid:c2');
  assert bot.payment_retry('paid:c2', 'Error', 10, 60, 12) is null, '0029: retry on a done item is a no-op';
  assert (select status from bot.pending_payments where key = 'paid:c2') = 'done', '0029: done stays done';

  -- pre_checkout is only recorded, never retried
  assert bot.payment_enqueue('pre:q1', 'pre_checkout', 1004, '{}', 0);
  assert (select status from bot.pending_payments where key = 'pre:q1') = 'expired', '0029: a pre_checkout record is expired at once';
  assert (select count(*) from bot.payment_claim(10, 30) where key = 'pre:q1') = 0, '0029: a pre_checkout record is never claimed';
  begin
    insert into bot.pending_payments(key, kind, user_id, payload) values ('pre:bad', 'pre_checkout', 1, '{}');
    assert false, '0029: a pending pre_checkout must be rejected';
  exception when check_violation then null; end;

  -- stats for /health
  assert bot.payment_enqueue('paid:c3', 'paid', 1005, '{}', 0);
  select * into r from bot.payment_queue_stats();
  assert r.pending = 2 and r.failed = 1 and r.expired_pre_checkout_24h = 1 and r.oldest_pending_seconds >= 0, '0029: stats count pending (grace + c3), failed, expired pre_checkout';
end $$;
