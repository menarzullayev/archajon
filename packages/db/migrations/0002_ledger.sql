-- ledger: owned by services/ledger. ONLY this service writes points/payments/subscriptions.
create schema if not exists ledger;

create table ledger.accounts (
  user_id     bigint primary key,
  balance     bigint not null default 0 check (balance >= 0),
  updated_at  timestamptz not null default now()
);

create table ledger.entries (
  id               bigserial primary key,
  user_id          bigint not null references ledger.accounts(user_id),
  delta            bigint not null check (delta <> 0),
  balance_after    bigint not null check (balance_after >= 0),
  reason           text not null check (reason in
                     ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video',
                      'spend_ai_image','spend_retry','refund','admin_adjust','daily_marathon')),
  ref              text,
  idempotency_key  text not null unique,
  created_at       timestamptz not null default now()
);
create index ledger_entries_user_idx on ledger.entries(user_id, id desc);

-- Atomic, idempotent balance change. Replaying the same key returns the original result (duplicate = true).
create or replace function ledger.apply_entry(
  p_user bigint, p_delta bigint, p_reason text, p_ref text, p_key text
) returns table(entry_id bigint, balance bigint, duplicate boolean)
language plpgsql as $$
declare
  v_bal bigint;
  v_id  bigint;
begin
  if p_delta = 0 then raise exception 'AJ_ZERO_DELTA' using errcode = 'AJ002'; end if;

  select e.id, e.balance_after into v_id, v_bal from ledger.entries e where e.idempotency_key = p_key;
  if found then return query select v_id, v_bal, true; return; end if;

  insert into ledger.accounts(user_id) values (p_user) on conflict do nothing;
  select a.balance into v_bal from ledger.accounts a where a.user_id = p_user for update;

  -- re-check under the row lock: a concurrent call with the same key may have finished first
  select e.id, e.balance_after into v_id, v_bal from ledger.entries e where e.idempotency_key = p_key;
  if found then return query select v_id, v_bal, true; return; end if;

  select a.balance into v_bal from ledger.accounts a where a.user_id = p_user;
  if v_bal + p_delta < 0 then
    raise exception 'AJ_INSUFFICIENT_POINTS' using errcode = 'AJ001';
  end if;

  insert into ledger.entries(user_id, delta, balance_after, reason, ref, idempotency_key)
  values (p_user, p_delta, v_bal + p_delta, p_reason, p_ref, p_key) returning id into v_id;
  update ledger.accounts set balance = v_bal + p_delta, updated_at = now() where user_id = p_user;
  return query select v_id, v_bal + p_delta, false;
end $$;

-- Telegram Stars payments. telegram_charge_id is the global dedupe key (Telegram may redeliver).
create table ledger.stars_payments (
  id                  bigserial primary key,
  telegram_charge_id  text not null unique,
  provider_charge_id  text,
  user_id             bigint not null,
  invoice_payload     text not null,
  stars               integer not null check (stars > 0),
  kind                text not null check (kind in ('points_pack','subscription','item')),
  status              text not null default 'paid' check (status in ('paid','refunded')),
  created_at          timestamptz not null default now(),
  refunded_at         timestamptz
);
create index stars_payments_user_idx on ledger.stars_payments(user_id, id desc);

create table ledger.subscriptions (
  user_id              bigint primary key,
  plan                 text not null check (plan in ('pro')),
  telegram_charge_id   text not null,
  current_period_end   timestamptz not null,
  status               text not null check (status in ('active','cancelled','expired')),
  updated_at           timestamptz not null default now()
);

-- Purchased one-time items (premium designs etc.)
create table ledger.entitlements (
  user_id     bigint not null,
  item_id     text not null,
  source      text not null check (source in ('points','stars','subscription','gift')),
  created_at  timestamptz not null default now(),
  primary key (user_id, item_id)
);

create table ledger.outbox (
  id            bigserial primary key,
  topic         text not null,
  payload       jsonb not null,
  created_at    timestamptz not null default now(),
  processed_at  timestamptz
);
create index ledger_outbox_pending_idx on ledger.outbox(id) where processed_at is null;
