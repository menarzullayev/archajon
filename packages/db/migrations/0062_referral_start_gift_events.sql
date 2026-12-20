-- 0062 decision 102 (A + B): referral on the first /start, and gift-link events for the sender's notifications.
-- A) /start ref_<id> used to keep only the marketing source 'ref' and never the inviter. The inviter is now stored with the person's
--    FIRST start (core.user_sources.referrer_id), and /v1/auth copies it to core.users.referrer_id when it creates the account.
--    Immutable: only a new row takes it (first start wins), never for a person who already has an account, never self, never a missing inviter.
-- B) The sweeper's refund and the claim are reported through the ledger outbox, so the worker can tell the sender (no identity in it).

alter table core.user_sources add column referrer_id bigint;

-- the first /start of a person: the marketing source and, for ref_<id>, the inviter. True only for the call that stored the row.
create function core.record_start(p_user bigint, p_source text, p_referrer bigint) returns boolean language plpgsql as $$
declare n integer; v_ref bigint := null;
begin
  if p_source !~ '^[a-z0-9_]{1,32}$' then raise exception 'AJ_BAD_KIND' using errcode = 'AJ011'; end if;
  -- an account that already exists is never given an inviter (it could only be rewritten by the API, which never does)
  if p_referrer is not null and p_referrer <> p_user
     and not exists (select 1 from core.users u where u.id = p_user)
     and exists (select 1 from core.users r where r.id = p_referrer and r.deleted_at is null) then
    v_ref := p_referrer;
  end if;
  insert into core.user_sources(user_id, source, referrer_id) values (p_user, p_source, v_ref) on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- the sweeper: as 0061, plus one outbox event per refund for the worker (the sender is told; nobody else is named)
create or replace function ledger.expire_gift_links(p_n integer default 100) returns integer
language plpgsql as $$
declare v_row ledger.gift_links; v_count integer := 0;
begin
  for v_row in select * from ledger.gift_links g where g.status = 'open' and g.expires_at <= now()
               order by g.expires_at limit p_n for update skip locked loop
    perform ledger.apply_entry(v_row.from_user, v_row.amount, 'gift_refund', v_row.code, 'gift:refund:' || v_row.code);
    update ledger.gift_links g set status = 'expired' where g.id = v_row.id;
    insert into ledger.outbox(topic, payload) values ('gift_link.refunded.v1', jsonb_build_object('code', v_row.code, 'fromUserId', v_row.from_user, 'amount', v_row.amount));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
