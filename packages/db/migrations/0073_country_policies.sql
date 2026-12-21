-- 0073 country policies (B4 item 4): core.country_policies (0011) gets per-feature switches; core.age_rules (0011) gives the
-- minimum ages for the country (the '*' row is the default; its values are placeholders pending legal review, not changed here).

alter table core.country_policies add column features jsonb not null default '{}' check (jsonb_typeof(features) = 'object');

-- what a country allows, combined with the age rule of the country (or '*')
create function core.country_rule(p_country text) returns table(mode text, min_age integer, purchase_min_age integer, features jsonb)
language plpgsql stable as $$
begin
  return query
    select coalesce(p.mode, 'allowed')::text, r.min_age::integer, r.purchase_min_age::integer, coalesce(p.features, '{}'::jsonb)
    from core.age_rules r
    left join core.country_policies p on p.country_code = p_country
    where r.country_code in (coalesce(p_country, '*'), '*')
    order by (r.country_code = '*')
    limit 1;
end $$;

-- the features a country switches off: blocked = every feature, limited = create_tree and gifts; a feature set to false is off too
create function core.feature_allowed(p_user bigint, p_feature text) returns boolean
language plpgsql stable as $$
declare v_country text; v_band text; v_mode text; v_features jsonb; v_purchase integer; v_min integer;
begin
  select u.country_code, u.age_band into v_country, v_band from core.users u where u.id = p_user;
  select mode, purchase_min_age, features into v_mode, v_purchase, v_features from core.country_rule(v_country);
  if v_mode = 'blocked' then return false; end if;
  if v_mode = 'limited' and p_feature in ('create_tree', 'gifts') then return false; end if;
  if v_features ->> p_feature = 'false' then return false; end if;
  -- purchases (gifts) need the purchase age of the country; an undeclared age does not buy
  if p_feature = 'gifts' then
    v_min := core.band_min_age(v_band);
    if v_min is null or v_min < v_purchase then return false; end if;
  end if;
  return true;
end $$;
