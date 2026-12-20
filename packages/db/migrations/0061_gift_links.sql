-- 0061 decision 92 A: gift links ("Sovg'a havolasi"). Points leave the sender's balance when the link is created (held), are paid to the first
-- other person who claims it, and go back to the sender if the link expires unclaimed (7 days). The 50 points/day limit per sender is shared
-- with direct transfers (ledger.points_transfers). Error codes: AJ018 not found, AJ019 already claimed by someone else, AJ020 self claim, AJ021 expired.

alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image','spend_ai_video',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement','spend_letter_unlock',
   'daily_gift','daily_task','spend_pro','marathon_invites','spend_look','group_game','gift_hold','gift_claim','gift_refund'));

create table ledger.gift_links (
  id          bigserial primary key,
  code        text not null unique,
  from_user   bigint not null,
  to_user     bigint,
  amount      integer not null check (amount between 1 and 50),
  status      text not null default 'open' check (status in ('open', 'claimed', 'expired')),
  key         text not null unique,
  day         date not null default (now() at time zone 'UTC')::date,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,
  check (to_user is null or to_user <> from_user),
  check ((status = 'claimed') = (to_user is not null))
);
create index gift_links_from_day_idx on ledger.gift_links(from_user, day);
create index gift_links_open_expiry_idx on ledger.gift_links(expires_at) where status = 'open';

-- the 50 a day is shared: a direct transfer also counts the gift links the sender made today (same body as 0008 otherwise)
create or replace function ledger.transfer_points(p_from bigint, p_to bigint, p_amount integer, p_key text)
returns table(from_balance bigint, duplicate boolean) language plpgsql as $$
declare v_sent integer; v_bal bigint; v_dup boolean;
begin
  if p_from = p_to then raise exception 'AJ_TRANSFER_SELF' using errcode = 'AJ008'; end if;
  if exists (select 1 from ledger.points_transfers where key = p_key) then
    select a.balance into v_bal from ledger.accounts a where a.user_id = p_from;
    return query select coalesce(v_bal, 0), true; return;
  end if;
  perform pg_advisory_xact_lock(hashtext('transfer:' || p_from::text));
  select coalesce(sum(s.amount), 0) into v_sent from (
    select t.amount from ledger.points_transfers t where t.from_user = p_from and t.day = (now() at time zone 'UTC')::date
    union all
    select g.amount from ledger.gift_links g where g.from_user = p_from and g.day = (now() at time zone 'UTC')::date) s;
  if (v_sent + p_amount) > 50 then raise exception 'AJ_TRANSFER_DAILY_LIMIT' using errcode = 'AJ009'; end if;
  insert into ledger.accounts(user_id) values (least(p_from, p_to)), (greatest(p_from, p_to)) on conflict do nothing;
  perform 1 from ledger.accounts where user_id in (p_from, p_to) order by user_id for update;
  select e.balance, e.duplicate into v_bal, v_dup from ledger.apply_entry(p_from, -p_amount, 'transfer_out', p_to::text, p_key || ':out') e;
  perform ledger.apply_entry(p_to, p_amount, 'transfer_in', p_from::text, p_key || ':in');
  insert into ledger.points_transfers(from_user, to_user, amount, key) values (p_from, p_to, p_amount, p_key);
  return query select v_bal, false;
end $$;

-- creates the link and holds the points. The same key returns the same link (idempotent); the per-sender advisory lock serialises the daily limit.
create function ledger.create_gift_link(p_from bigint, p_amount integer, p_key text, p_code text)
returns table(gift_code text, gift_expires_at timestamptz, gift_balance bigint, gift_duplicate boolean)
language plpgsql as $$
declare v_row ledger.gift_links; v_sent integer; v_bal bigint; v_exp timestamptz := now() + interval '7 days';
begin
  select * into v_row from ledger.gift_links g where g.key = p_key;
  if not found then
    perform pg_advisory_xact_lock(hashtext('transfer:' || p_from::text));
    select * into v_row from ledger.gift_links g where g.key = p_key;
  end if;
  if found then
    select a.balance into v_bal from ledger.accounts a where a.user_id = p_from;
    return query select v_row.code, v_row.expires_at, coalesce(v_bal, 0)::bigint, true; return;
  end if;
  select coalesce(sum(s.amount), 0) into v_sent from (
    select t.amount from ledger.points_transfers t where t.from_user = p_from and t.day = (now() at time zone 'UTC')::date
    union all
    select g.amount from ledger.gift_links g where g.from_user = p_from and g.day = (now() at time zone 'UTC')::date) s;
  if (v_sent + p_amount) > 50 then raise exception 'AJ_TRANSFER_DAILY_LIMIT' using errcode = 'AJ009'; end if;
  insert into ledger.accounts(user_id) values (p_from) on conflict do nothing;
  select e.balance into v_bal from ledger.apply_entry(p_from, -p_amount, 'gift_hold', p_code, p_key || ':hold') e;
  insert into ledger.gift_links(code, from_user, amount, key, expires_at) values (p_code, p_from, p_amount, p_key, v_exp);
  return query select p_code, v_exp, v_bal, false;
end $$;

-- one claim per link: the claim's idempotency key is fixed by the code, so the same claimer twice is a duplicate and nobody else gets it
create function ledger.claim_gift_link(p_code text, p_to bigint)
returns table(gift_amount integer, gift_balance bigint, gift_duplicate boolean)
language plpgsql as $$
declare v_row ledger.gift_links; v_bal bigint;
begin
  select * into v_row from ledger.gift_links g where g.code = p_code for update;
  if not found then raise exception 'AJ_GIFT_NOT_FOUND' using errcode = 'AJ018'; end if;
  if v_row.status = 'claimed' then
    if v_row.to_user <> p_to then raise exception 'AJ_GIFT_CLAIMED' using errcode = 'AJ019'; end if;
    select a.balance into v_bal from ledger.accounts a where a.user_id = p_to;
    return query select v_row.amount, coalesce(v_bal, 0)::bigint, true; return;
  end if;
  if v_row.from_user = p_to then raise exception 'AJ_GIFT_SELF' using errcode = 'AJ020'; end if;
  if v_row.status = 'expired' or v_row.expires_at <= now() then raise exception 'AJ_GIFT_EXPIRED' using errcode = 'AJ021'; end if;
  insert into ledger.accounts(user_id) values (p_to) on conflict do nothing;
  select e.balance into v_bal from ledger.apply_entry(p_to, v_row.amount, 'gift_claim', p_code, 'gift:claim:' || p_code) e;
  update ledger.gift_links g set status = 'claimed', to_user = p_to, claimed_at = now() where g.id = v_row.id;
  return query select v_row.amount, v_bal, false;
end $$;

-- the sweeper: unclaimed links past their expiry give the points back to the sender, once each (the worker calls it every few minutes)
create function ledger.expire_gift_links(p_n integer default 100) returns integer
language plpgsql as $$
declare v_row ledger.gift_links; v_count integer := 0;
begin
  for v_row in select * from ledger.gift_links g where g.status = 'open' and g.expires_at <= now()
               order by g.expires_at limit p_n for update skip locked loop
    perform ledger.apply_entry(v_row.from_user, v_row.amount, 'gift_refund', v_row.code, 'gift:refund:' || v_row.code);
    update ledger.gift_links g set status = 'expired' where g.id = v_row.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
