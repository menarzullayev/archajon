-- Bot payment retry queue. A Stars successful_payment whose call to the ledger fails is stored here BEFORE the call, so a crash, a restart or a long
-- ledger outage cannot lose it (Telegram never redelivers a successful_payment). The ledger is idempotent on the Telegram charge id, so a retry can never credit twice.
-- A pre_checkout_query cannot be retried (Telegram wants the answer within 10 s): its transient failures are only recorded as 'expired' for the owner's picture.
create table bot.pending_payments (
  key             text primary key,                      -- 'paid:<telegram charge id>' | 'pre:<pre_checkout_query id>': the same payment can be queued once
  kind            text not null check (kind in ('paid', 'pre_checkout')),
  user_id         bigint not null,
  payload         jsonb not null,                        -- PaidInput / PreCheckoutInput exactly as sent to the ledger
  status          text not null default 'pending' check (status in ('pending', 'sending', 'done', 'failed', 'expired')),
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),    -- while 'sending' this is the lease end: a crashed worker's row is picked up again after it
  last_error      text,                                  -- error class name only (messages can embed URLs)
  alerted_at      timestamptz,                           -- set once the owner has been told about a 'failed' item
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (kind = 'paid' or status = 'expired')
);
create index pending_payments_due_idx on bot.pending_payments(next_attempt_at) where status in ('pending', 'sending');
create index pending_payments_failed_idx on bot.pending_payments(created_at) where status = 'failed' and alerted_at is null;

-- true when the row is new; false when this payment was already queued (a duplicate delivery changes nothing)
create function bot.payment_enqueue(p_key text, p_kind text, p_user bigint, p_payload jsonb, p_grace_seconds integer default 60) returns boolean
language plpgsql as $$
declare n integer;
begin
  insert into bot.pending_payments(key, kind, user_id, payload, status, next_attempt_at)
    values (p_key, p_kind, p_user, p_payload, case when p_kind = 'paid' then 'pending' else 'expired' end, now() + make_interval(secs => p_grace_seconds))
    on conflict (key) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- takes up to p_n due items; attempts is counted here, so an item that crashes its worker every time still reaches the cap
create function bot.payment_claim(p_n integer, p_lease_seconds integer) returns setof bot.pending_payments
language sql as $$
  update bot.pending_payments p set status = 'sending', attempts = p.attempts + 1, updated_at = now(), next_attempt_at = now() + make_interval(secs => p_lease_seconds)
   where p.key in (select key from bot.pending_payments where status in ('pending', 'sending') and next_attempt_at <= now()
                    order by next_attempt_at limit p_n for update skip locked)
  returning p.*;
$$;

create function bot.payment_done(p_key text) returns void language sql as $$
  update bot.pending_payments set status = 'done', updated_at = now(), last_error = null where key = p_key and status in ('pending', 'sending');
$$;

-- capped exponential backoff: base * 2^(attempts-1) seconds, at most p_cap; past p_max attempts the item is 'failed' (owner alert path)
create function bot.payment_retry(p_key text, p_error text, p_base_seconds integer, p_cap_seconds integer, p_max_attempts integer) returns text
language plpgsql as $$
declare v_attempts integer; v_status text;
begin
  select attempts into v_attempts from bot.pending_payments where key = p_key and status in ('pending', 'sending') for update;
  if not found then return null; end if;
  v_status := case when v_attempts >= p_max_attempts then 'failed' else 'pending' end;
  update bot.pending_payments set status = v_status, last_error = left(p_error, 80), updated_at = now(),
         next_attempt_at = now() + make_interval(secs => least(p_cap_seconds::float8, p_base_seconds * power(2, least(v_attempts - 1, 30))))
   where key = p_key;
  return v_status;
end $$;

-- failed items the owner has not been told about yet (restart-safe: the alert is retried until alerted_at is set)
create function bot.payment_unalerted(p_n integer) returns setof bot.pending_payments language sql as $$
  select * from bot.pending_payments where status = 'failed' and alerted_at is null order by created_at limit p_n;
$$;
create function bot.payment_alerted(p_key text) returns void language sql as $$
  update bot.pending_payments set alerted_at = now() where key = p_key and status = 'failed';
$$;

-- for /health
create function bot.payment_queue_stats() returns table(pending integer, failed integer, oldest_pending_seconds integer, expired_pre_checkout_24h integer)
language sql stable as $$
  select count(*) filter (where status in ('pending', 'sending'))::int,
         count(*) filter (where status = 'failed')::int,
         (extract(epoch from now() - min(created_at) filter (where status in ('pending', 'sending'))))::int,
         count(*) filter (where status = 'expired' and created_at > now() - interval '24 hours')::int
    from bot.pending_payments;
$$;

grant select, insert, update, delete on bot.pending_payments to archajon_bot;
grant execute on function bot.payment_enqueue(text, text, bigint, jsonb, integer), bot.payment_claim(integer, integer), bot.payment_done(text),
  bot.payment_retry(text, text, integer, integer, integer), bot.payment_unalerted(integer), bot.payment_alerted(text), bot.payment_queue_stats() to archajon_bot;
