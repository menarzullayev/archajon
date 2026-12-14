-- 0019 ARCHA.22 (ledger F3): Pro lifecycle in the database. "cancelled" = auto-renew switched off, access lasts until current_period_end.
create function ledger.is_pro(p_user bigint) returns boolean language sql stable as $$
  select exists (select 1 from ledger.subscriptions where user_id = p_user and status in ('active','cancelled') and current_period_end > now());
$$;
-- ends every subscription whose period is over (also the ones that were cancelled), writes the history, takes back the Pro-given designs
create function ledger.expire_due_subscriptions() returns integer language plpgsql as $$
declare ids bigint[]; n integer;
begin
  with e as (
    update ledger.subscriptions set status = 'expired', updated_at = now()
     where status in ('active','cancelled') and current_period_end < now() returning user_id, telegram_charge_id, current_period_end)
  select array_agg(user_id), count(*) into ids, n from e;
  if n = 0 then return 0; end if;
  insert into ledger.subscription_events(user_id, kind, charge_id, period_end)
    select s.user_id, 'expired', s.telegram_charge_id, s.current_period_end from ledger.subscriptions s where s.user_id = any(ids);
  delete from ledger.entitlements where user_id = any(ids) and source = 'subscription';
  return n;
end $$;
insert into jobs.schedules(name, cron, next_run_at) values ('ledger.expire_subscriptions', '*/10 * * * *', now());
