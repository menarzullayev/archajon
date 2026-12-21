-- 0073 seed: three synthetic countries (QA allowed, QB limited, QC blocked) with age rules, plus synthetic people in each.
-- Real country codes are not touched: a seed row for a real country would change access for real people on prod.
insert into core.countries(code, name_en, name_uz) values
  ('QA', 'Seed land A', 'Seed yurti A'), ('QB', 'Seed land B', 'Seed yurti B'), ('QC', 'Seed land C', 'Seed yurti C')
on conflict (code) do nothing;

insert into core.age_rules(country_code, min_age, purchase_min_age, parental_consent_below) values
  ('QA', 13, 16, null), ('QB', 14, 18, 16), ('QC', 16, 18, null)
on conflict (country_code) do nothing;

insert into core.country_policies(country_code, mode, note, features) values
  ('QA', 'allowed', 'seed: everything open', '{}'),
  ('QB', 'limited', 'seed: no new trees, no gifts', '{}'),
  ('QC', 'blocked', 'seed: closed market', '{}')
on conflict (country_code) do nothing;

insert into core.users(id, first_name, country_code, country_source, age_band, age_confirmed_at)
select x, 'Pol ' || x,
       (array['QA','QB','QC'])[(x - 9000500000001) % 3 + 1], 'self',
       (array['18plus','16_17','13_15'])[(x - 9000500000001) % 3 + 1], now()
from generate_series(9000500000001, 9000500000006) x
on conflict (id) do nothing;
