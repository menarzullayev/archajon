-- Country policies and age rules (G17, G10) seed. SYNTHETIC ONLY: three made-up country codes XA, XB, XC (not in core.countries of real markets,
-- never shown in the app: core.countries is internal), people with ids >= 9 000 000 000 000. Fills every mode of core.country_policies and
-- an age rule. Idempotent.
insert into core.countries (code, name_en, name_uz, name_ru) values
  ('XA', 'Seed country A', 'Seed davlat A', 'Тестовая страна A'),
  ('XB', 'Seed country B', 'Seed davlat B', 'Тестовая страна B'),
  ('XC', 'Seed country C', 'Seed davlat C', 'Тестовая страна C')
on conflict (code) do nothing;

insert into core.country_policies (country_code, mode, note) values
  ('XA', 'allowed', 'Seed: fully served'),
  ('XB', 'limited', 'Seed: no Stars purchases'),
  ('XC', 'blocked', 'Seed: nothing gated')
on conflict (country_code) do nothing;

insert into core.age_rules (country_code, min_age, purchase_min_age, parental_consent_below) values
  ('XB', 13, 18, 16)
on conflict (country_code) do nothing;

insert into core.users (id, first_name, language_code, country_code, country_source, age_band, age_confirmed_at) values
  (9000000000201, 'Seed Policy A', 'en', 'XA', 'self', '18plus', now()),
  (9000000000202, 'Seed Policy B', 'en', 'XB', 'self', '16_17', now()),
  (9000000000203, 'Seed Policy C', 'en', 'XC', 'self', '18plus', now())
on conflict (id) do nothing;
