-- ARCHA.18: money and points extras (ledger, owned by services/ledger). Decisions 18(ledger), 21-30, 40(ledger), 54, 55, 58.

-- more reasons allowed in the append-only history
alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement'));

-- 21. versioned price catalogue (seed mirrors packages/shared/src/prices.ts; a test keeps them in sync)
create table ledger.price_catalog (
  id          bigserial primary key,
  item_id     text not null check (item_id ~ '^[a-z0-9_]{2,40}$'),
  kind        text not null check (kind in ('points_pack','point_cost','subscription')),
  points      integer check (points > 0),
  stars       integer check (stars > 0),
  valid_from  timestamptz not null,
  valid_to    timestamptz,
  unique (item_id, valid_from),
  check (valid_to is null or valid_to > valid_from),
  check ((kind = 'points_pack' and points is not null and stars is not null)
      or (kind = 'point_cost' and points is not null and stars is null)
      or (kind = 'subscription' and points is null and stars is not null))
);
create function ledger.reject_price_overlap() returns trigger language plpgsql as $$
begin
  if new.valid_to is not null and new.valid_to <= new.valid_from then return new; end if;  -- the CHECK reports it
  if exists (select 1 from ledger.price_catalog p
             where p.item_id = new.item_id and p.id is distinct from new.id
               and tstzrange(p.valid_from, p.valid_to) && tstzrange(new.valid_from, new.valid_to)) then
    raise exception 'AJ_PRICE_OVERLAP' using errcode = 'AJ005';
  end if;
  return new;
end $$;
create trigger price_catalog_no_overlap before insert or update on ledger.price_catalog
  for each row execute function ledger.reject_price_overlap();
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values
 ('pack_5','points_pack',5,19,'2026-12-14+05'),('pack_10','points_pack',10,35,'2026-12-14+05'),
 ('pack_25','points_pack',25,82,'2026-12-14+05'),('pack_50','points_pack',50,155,'2026-12-14+05'),
 ('pack_100','points_pack',100,292,'2026-12-14+05'),
 ('design','point_cost',2,null,'2026-12-14+05'),('all_tree_designs','point_cost',5,null,'2026-12-14+05'),
 ('all_card_designs','point_cost',3,null,'2026-12-14+05'),('retry','point_cost',2,null,'2026-12-14+05'),
 ('video_greeting','point_cost',5,null,'2026-12-14+05'),('ai_image','point_cost',6,null,'2026-12-14+05'),
 ('premium_3d_design','point_cost',8,null,'2026-12-14+05'),
 ('pro','subscription',null,59,'2026-12-14+05');

-- 22. first referrer wins, enforced by the database
create table ledger.referral_claims (
  new_user_id  bigint primary key,
  referrer_id  bigint not null,
  created_at   timestamptz not null default now(),
  check (referrer_id <> new_user_id)
);

-- 54. earning limits (per reason). Enforced by apply_entry for positive deltas.
create table ledger.earn_limits (
  reason            text primary key,
  per_user_per_day  integer check (per_user_per_day > 0),
  max_per_event     integer check (max_per_event > 0),
  enabled           boolean not null default true
);
insert into ledger.earn_limits(reason, per_user_per_day, max_per_event) values
 ('referral', 50, 1), ('achievement', 20, 5), ('daily_marathon', 50, 50), ('promo_redeem', 100, 100);

create or replace function ledger.apply_entry(
  p_user bigint, p_delta bigint, p_reason text, p_ref text, p_key text
) returns table(entry_id bigint, balance bigint, duplicate boolean)
language plpgsql as $$
declare
  v_bal bigint;
  v_id  bigint;
  v_lim record;
  v_today bigint;
begin
  if p_delta = 0 then raise exception 'AJ_ZERO_DELTA' using errcode = 'AJ002'; end if;

  select e.id, e.balance_after into v_id, v_bal from ledger.entries e where e.idempotency_key = p_key;
  if found then return query select v_id, v_bal, true; return; end if;

  insert into ledger.accounts(user_id) values (p_user) on conflict do nothing;
  select a.balance into v_bal from ledger.accounts a where a.user_id = p_user for update;

  select e.id, e.balance_after into v_id, v_bal from ledger.entries e where e.idempotency_key = p_key;
  if found then return query select v_id, v_bal, true; return; end if;

  select a.balance into v_bal from ledger.accounts a where a.user_id = p_user;
  if v_bal + p_delta < 0 then
    raise exception 'AJ_INSUFFICIENT_POINTS' using errcode = 'AJ001';
  end if;

  if p_delta > 0 then
    select l.* into v_lim from ledger.earn_limits l where l.reason = p_reason and l.enabled;
    if found then
      if v_lim.max_per_event is not null and p_delta > v_lim.max_per_event then
        raise exception 'AJ_EARN_LIMIT' using errcode = 'AJ004';
      end if;
      if v_lim.per_user_per_day is not null then
        select coalesce(sum(e.delta), 0) into v_today from ledger.entries e
         where e.user_id = p_user and e.reason = p_reason and e.delta > 0
           and e.created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
        if v_today + p_delta > v_lim.per_user_per_day then
          raise exception 'AJ_EARN_LIMIT' using errcode = 'AJ004';
        end if;
      end if;
    end if;
  end if;

  insert into ledger.entries(user_id, delta, balance_after, reason, ref, idempotency_key)
  values (p_user, p_delta, v_bal + p_delta, p_reason, p_ref, p_key) returning id into v_id;
  update ledger.accounts set balance = v_bal + p_delta, updated_at = now() where user_id = p_user;
  return query select v_id, v_bal + p_delta, false;
end $$;

-- 23. promo codes (points only in this version; Pro-days promos need a subscription grant path first)
create table ledger.promo_codes (
  code           text primary key check (code ~ '^[A-Z0-9_-]{4,32}$'),
  reward_points  integer not null check (reward_points between 1 and 100),
  max_uses       integer check (max_uses > 0),
  used           integer not null default 0 check (used >= 0),
  valid_from     timestamptz not null default now(),
  valid_to       timestamptz,
  active         boolean not null default true,
  check (valid_to is null or valid_to > valid_from),
  check (max_uses is null or used <= max_uses)
);
create table ledger.promo_redemptions (
  code     text not null references ledger.promo_codes(code),
  user_id  bigint not null,
  at       timestamptz not null default now(),
  primary key (code, user_id)
);
create function ledger.redeem_promo(p_code text, p_user bigint, p_key text)
returns table(balance bigint, duplicate boolean) language plpgsql as $$
declare v_promo ledger.promo_codes; r record;
begin
  select * into v_promo from ledger.promo_codes where code = upper(p_code) for update;
  if not found or not v_promo.active or v_promo.valid_from > now() or (v_promo.valid_to is not null and v_promo.valid_to <= now()) then
    raise exception 'AJ_PROMO_INVALID' using errcode = 'AJ006';
  end if;
  if exists (select 1 from ledger.promo_redemptions where code = v_promo.code and user_id = p_user) then
    select a.balance into r from ledger.accounts a where a.user_id = p_user;
    return query select coalesce(r.balance, 0), true; return;
  end if;
  if v_promo.max_uses is not null and v_promo.used >= v_promo.max_uses then
    raise exception 'AJ_PROMO_EXHAUSTED' using errcode = 'AJ007';
  end if;
  insert into ledger.promo_redemptions(code, user_id) values (v_promo.code, p_user);
  update ledger.promo_codes set used = used + 1 where code = v_promo.code;
  return query select e.balance, false from ledger.apply_entry(p_user, v_promo.reward_points, 'promo_redeem', v_promo.code, p_key) e;
end $$;

-- 24. friend-to-friend points transfers (the service checks friendship: it cannot see core). 50 points/day per sender.
create table ledger.points_transfers (
  id          bigserial primary key,
  from_user   bigint not null,
  to_user     bigint not null,
  amount      integer not null check (amount between 1 and 50),
  day         date not null default (now() at time zone 'UTC')::date,
  key         text not null unique,
  created_at  timestamptz not null default now(),
  check (from_user <> to_user)
);
create index points_transfers_from_day_idx on ledger.points_transfers(from_user, day);
create function ledger.transfer_points(p_from bigint, p_to bigint, p_amount integer, p_key text)
returns table(from_balance bigint, duplicate boolean) language plpgsql as $$
declare v_sent integer; v_bal bigint; v_dup boolean;
begin
  if p_from = p_to then raise exception 'AJ_TRANSFER_SELF' using errcode = 'AJ008'; end if;
  if exists (select 1 from ledger.points_transfers where key = p_key) then
    select a.balance into v_bal from ledger.accounts a where a.user_id = p_from;
    return query select coalesce(v_bal, 0), true; return;
  end if;
  -- serialize per sender (daily limit) and lock accounts in a fixed order (no deadlock between opposite transfers)
  perform pg_advisory_xact_lock(hashtext('transfer:' || p_from::text));
  select coalesce(sum(amount), 0) into v_sent from ledger.points_transfers
   where from_user = p_from and day = (now() at time zone 'UTC')::date;
  if v_sent + p_amount > 50 then raise exception 'AJ_TRANSFER_DAILY_LIMIT' using errcode = 'AJ009'; end if;
  insert into ledger.accounts(user_id) values (least(p_from, p_to)), (greatest(p_from, p_to)) on conflict do nothing;
  perform 1 from ledger.accounts where user_id in (p_from, p_to) order by user_id for update;
  select e.balance, e.duplicate into v_bal, v_dup from ledger.apply_entry(p_from, -p_amount, 'transfer_out', p_to::text, p_key || ':out') e;
  perform ledger.apply_entry(p_to, p_amount, 'transfer_in', p_from::text, p_key || ':in');
  insert into ledger.points_transfers(from_user, to_user, amount, key) values (p_from, p_to, p_amount, p_key);
  return query select v_bal, false;
end $$;

-- 25. payment events journal (webhook replay)
create table ledger.payment_events (
  id                  bigserial primary key,
  type                text not null check (type in ('pre_checkout','paid','refund','subscription_cancel','other')),
  telegram_charge_id  text,
  user_id             bigint,
  raw                 jsonb,
  received_at         timestamptz not null default now(),
  processed_at        timestamptz,
  error               text
);
create unique index payment_events_charge_type on ledger.payment_events(type, telegram_charge_id) where telegram_charge_id is not null;
create index payment_events_unprocessed on ledger.payment_events(id) where processed_at is null;

-- 26. invoices
create table ledger.invoices (
  id          uuid primary key default gen_random_uuid(),
  user_id     bigint not null,
  item_id     text not null,
  stars       integer not null check (stars > 0),
  payload     text not null unique,
  link        text,
  status      text not null default 'created' check (status in ('created','paid','expired','cancelled')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz,
  paid_at     timestamptz,
  check ((status = 'paid') = (paid_at is not null))
);
create index invoices_user_idx on ledger.invoices(user_id, created_at desc);

-- 27. subscription history (append-only)
create table ledger.subscription_events (
  id          bigserial primary key,
  user_id     bigint not null,
  kind        text not null check (kind in ('started','renewed','cancelled','expired','refunded')),
  charge_id   text,
  period_end  timestamptz,
  at          timestamptz not null default now()
);
create index subscription_events_user_idx on ledger.subscription_events(user_id, id desc);

-- 28. refund requests (two-step: approve first, call Telegram second)
create table ledger.refund_requests (
  id          bigserial primary key,
  charge_id   text not null references ledger.stars_payments(telegram_charge_id),
  user_id     bigint not null,
  reason      text check (char_length(reason) <= 500),
  status      text not null default 'requested' check (status in ('requested','approved','rejected','refund_pending','refunded','failed')),
  decided_by  bigint,
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((status in ('approved','rejected','refund_pending','refunded','failed')) = (decided_by is not null))
);
create unique index refund_requests_one_active on ledger.refund_requests(charge_id) where status in ('requested','approved','refund_pending');

-- 29-30. gifts (X13, PROVISIONAL schema: payout to the tree owner is NOT designed and is deliberately absent)
create table ledger.gift_catalog (
  id       text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name_uz  text not null,
  name_ru  text,
  name_en  text,
  stars    integer not null check (stars > 0),
  active   boolean not null default true,
  sort     smallint not null default 100
);
create table ledger.gift_orders (
  id                  uuid primary key default gen_random_uuid(),
  tree_id             uuid not null,
  sender_id           bigint not null,
  owner_id            bigint not null,
  gift_id             text not null references ledger.gift_catalog(id),
  stars               integer not null check (stars > 0),
  telegram_charge_id  text unique references ledger.stars_payments(telegram_charge_id),
  status              text not null default 'paid' check (status in ('paid','refunded')),
  created_at          timestamptz not null default now(),
  check (sender_id <> owner_id)
);
create index gift_orders_tree_idx on ledger.gift_orders(tree_id);

-- 55. reconciliation
create table ledger.reconciliation_runs (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  check_name  text not null,
  ok      boolean not null,
  details jsonb not null default '{}'
);
create function ledger.run_reconciliation() returns integer language plpgsql as $$
declare bad jsonb; failures integer := 0;
begin
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'balance', x.balance, 'sum', x.s)), '[]') into bad
  from (select a.user_id, a.balance, coalesce(sum(e.delta), 0) as s from ledger.accounts a
        left join ledger.entries e on e.user_id = a.user_id group by a.user_id, a.balance
        having a.balance <> coalesce(sum(e.delta), 0) limit 100) x;
  insert into ledger.reconciliation_runs(check_name, ok, details) values ('balance_equals_entries', bad = '[]'::jsonb, jsonb_build_object('mismatches', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;

  select coalesce(jsonb_agg(p.telegram_charge_id), '[]') into bad from ledger.stars_payments p
   where p.kind = 'points_pack' and p.status = 'paid'
     and not exists (select 1 from ledger.entries e where e.idempotency_key = 'tgcharge:' || p.telegram_charge_id);
  insert into ledger.reconciliation_runs(check_name, ok, details) values ('paid_packs_have_entries', bad = '[]'::jsonb, jsonb_build_object('missing', bad));
  if bad <> '[]'::jsonb then failures := failures + 1; end if;
  return failures;
end $$;

-- 58. fraud flags
create table ledger.fraud_flags (
  id           bigserial primary key,
  user_id      bigint not null,
  kind         text not null check (kind in ('multi_account','referral_ring','velocity','other')),
  score        smallint not null check (score between 0 and 100),
  details      jsonb not null default '{}',
  status       text not null default 'open' check (status in ('open','confirmed','dismissed')),
  reviewed_by  bigint,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  check ((status = 'open') = (reviewed_at is null))
);
create index fraud_flags_user_idx on ledger.fraud_flags(user_id) where status = 'open';

-- 18. audit log (ledger)
create table ledger.audit_log (
  id           bigserial primary key,
  at           timestamptz not null default now(),
  actor_id     bigint,
  action       text not null check (char_length(action) between 2 and 64),
  target_kind  text,
  target_id    text,
  details      jsonb not null default '{}'
);
create index ledger_audit_target_idx on ledger.audit_log(target_kind, target_id, id desc);
