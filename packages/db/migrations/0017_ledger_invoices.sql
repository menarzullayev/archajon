-- 0017 ARCHA.22 (ledger F1): invoices carry what they are for (gifts need a tree and its owner), open-invoice lookups are indexed,
-- and a refunded gift leaves the tree through an outbox event.
alter table ledger.invoices add column meta jsonb not null default '{}' check (pg_column_size(meta) < 2048);
create index invoices_open_idx on ledger.invoices(user_id, created_at) where status = 'created';

create function ledger.refund_gift_order(p_charge text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  update ledger.gift_orders set status = 'refunded' where telegram_charge_id = p_charge and status = 'paid' returning id into v_id;
  if v_id is not null then
    insert into ledger.outbox(topic, payload) values ('gift.refunded.v1', jsonb_build_object('orderId', v_id));
  end if;
  return v_id;
end $$;
