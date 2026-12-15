-- 0032 marketing source tracking. The bot reads /start src_<code> (code [a-z0-9_]{1,32}) and ref_<id> (stored as the code 'ref', never the id)
-- and keeps ONLY the code, once, at the person's first start. No FK to core.users: the person may start the bot before opening the Mini App.
-- Nothing else is stored (no name, no link text); the row goes when the account is deleted.
create table core.user_sources (
  user_id        bigint primary key,
  source         text not null check (source ~ '^[a-z0-9_]{1,32}$'),
  first_start_at timestamptz not null default now()
);
create index user_sources_source_idx on core.user_sources(source, first_start_at);

-- purchases of people who have a source: filled by the worker from the ledger's payment.paid.v1 / payment.refunded.v1 (the core role cannot read the ledger)
create table core.source_purchases (
  charge_id    text primary key,
  user_id      bigint not null,
  stars        integer not null check (stars > 0),
  paid_at      timestamptz not null default now(),
  refunded_at  timestamptz
);
create index source_purchases_user_idx on core.source_purchases(user_id);

-- true only for the call that stored the source (the first start wins; a later /start with another code changes nothing)
create function core.record_source(p_user bigint, p_source text) returns boolean language plpgsql as $$
declare n integer;
begin
  if p_source !~ '^[a-z0-9_]{1,32}$' then raise exception 'AJ_BAD_KIND' using errcode = 'AJ011'; end if;
  insert into core.user_sources(user_id, source) values (p_user, p_source) on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create function core.record_source_purchase(p_user bigint, p_charge text, p_stars integer) returns boolean language plpgsql as $$
declare n integer;
begin
  insert into core.source_purchases(charge_id, user_id, stars)
    select p_charge, p_user, p_stars where exists (select 1 from core.user_sources where user_id = p_user)
    on conflict (charge_id) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create function core.refund_source_purchase(p_charge text) returns boolean language plpgsql as $$
declare n integer;
begin
  update core.source_purchases set refunded_at = now() where charge_id = p_charge and refunded_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- account deletion (also the under-13 wipe) removes the person's source and purchase rows in the same transaction
create function core.erase_user_source() returns trigger language plpgsql as $$
begin
  delete from core.user_sources where user_id = new.id;
  delete from core.source_purchases where user_id = new.id;
  return new;
end $$;
create trigger users_erase_source after update of deleted_at on core.users
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function core.erase_user_source();

-- starts, trees created and purchases per source. Days are Asia/Tashkent days, p_from and p_to inclusive.
--   starts     people whose first start with this source falls in the range
--   trees      trees created in the range by people with this source (deleted trees are gone)
--   purchases  payments in the range by people with this source, refunded ones not counted; stars = their sum
create function core.source_report(p_from date, p_to date)
returns table(source text, starts bigint, trees bigint, purchases bigint, stars bigint) language sql stable as $$
  with r as (select (p_from::timestamp at time zone 'Asia/Tashkent') as a, ((p_to + 1)::timestamp at time zone 'Asia/Tashkent') as b),
  s as (select us.source, count(*) n from core.user_sources us, r where us.first_start_at >= r.a and us.first_start_at < r.b group by 1),
  t as (select us.source, count(*) n from core.trees tr join core.user_sources us on us.user_id = tr.owner_id, r
         where tr.created_at >= r.a and tr.created_at < r.b and tr.deleted_at is null group by 1),
  p as (select us.source, count(*) n, sum(sp.stars) st from core.source_purchases sp join core.user_sources us on us.user_id = sp.user_id, r
         where sp.paid_at >= r.a and sp.paid_at < r.b and sp.refunded_at is null group by 1)
  select k.source, coalesce(s.n, 0), coalesce(t.n, 0), coalesce(p.n, 0), coalesce(p.st, 0)::bigint
    from (select source from s union select source from t union select source from p) k
    left join s using (source) left join t using (source) left join p using (source)
   order by coalesce(s.n, 0) desc, k.source
$$;
