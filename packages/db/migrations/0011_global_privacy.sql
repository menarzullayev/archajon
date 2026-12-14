-- ARCHA.19: privacy (deletion/export), runtime config and global readiness. Decisions D1-D4 and G1-G20 of the 2026-12-14 review.

-- ===== G1/G2/G14: languages and script variants =====
-- 'uz' is kept as an alias of uz_latn so every row written before this migration stays valid.
create table core.languages (
  code        text primary key check (code ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$'),
  alias_of    text references core.languages(code),
  base_lang   text not null check (base_lang ~ '^[a-z]{2,3}$'),
  script      text not null check (script ~ '^[A-Z][a-z]{3}$'),
  name_native text not null,
  name_en     text not null,
  rtl         boolean not null default false,
  enabled     boolean not null default false,
  sort        smallint not null default 100,
  check (alias_of is null or alias_of <> code)
);
insert into core.languages(code, alias_of, base_lang, script, name_native, name_en, rtl, enabled, sort) values
 ('uz_latn',  null,      'uz','Latn','Oʻzbekcha (Lotin)','Uzbek (Latin, current)',false,true,1);
insert into core.languages(code, alias_of, base_lang, script, name_native, name_en, rtl, enabled, sort) values
 ('uz',       'uz_latn', 'uz','Latn','Oʻzbekcha (Lotin)','Uzbek (Latin, current; alias)',false,true,1),
 ('uz_cyrl',  null,      'uz','Cyrl','Ўзбекча (Кирилл)','Uzbek (Cyrillic)',false,false,2),
 ('uz_latn26',null,      'uz','Latn','Oʻzbekcha (yangi alifbo)','Uzbek (Latin, 2026 alphabet)',false,false,3),
 ('ru',null,'ru','Cyrl','Русский','Russian',false,true,10),
 ('en',null,'en','Latn','English','English',false,true,11),
 ('kk',null,'kk','Cyrl','Қазақша','Kazakh',false,true,20),
 ('tg',null,'tg','Cyrl','Тоҷикӣ','Tajik',false,true,21),
 ('ky',null,'ky','Cyrl','Кыргызча','Kyrgyz',false,false,22),
 ('tr',null,'tr','Latn','Türkçe','Turkish',false,false,30),
 ('az',null,'az','Latn','Azərbaycanca','Azerbaijani',false,false,31),
 ('ar',null,'ar','Arab','العربية','Arabic',true,false,40),
 ('fa',null,'fa','Arab','فارسی','Persian',true,false,41),
 ('de',null,'de','Latn','Deutsch','German',false,false,50),
 ('es',null,'es','Latn','Español','Spanish',false,false,51);
-- widen the old 2-3 letter checks to allow script variants such as uz_cyrl
alter table core.users drop constraint users_language_code_check;
alter table core.users add constraint users_language_code_check check (language_code ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$');
alter table core.questions drop constraint questions_lang_check;
alter table core.questions add constraint questions_lang_check check (lang ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$');
alter table core.question_translations drop constraint question_translations_lang_check;
alter table core.question_translations add constraint question_translations_lang_fk foreign key (lang) references core.languages(code);
alter table core.text_blocklist drop constraint text_blocklist_lang_check;
alter table core.text_blocklist add constraint text_blocklist_lang_check check (lang ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$');
alter table core.share_cards drop constraint share_cards_lang_check;
alter table core.share_cards add constraint share_cards_lang_check check (lang ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$');
alter table core.user_settings drop constraint user_settings_language_check;
alter table core.user_settings add constraint user_settings_language_fk foreign key (language) references core.languages(code);
alter table bot.user_state drop constraint user_state_lang_check;
alter table bot.user_state add constraint user_state_lang_check check (lang ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$');
-- G14: where a translation came from (informational, never gates publishing)
alter table core.question_translations add column origin text not null default 'ai_skill'
  check (origin in ('human','ai_skill','machine','transliteration'));
alter table core.question_translations add column reviewed boolean not null default false;
create function core.resolve_lang(p_code text) returns text language sql stable as $$
  select coalesce((select coalesce(l.alias_of, l.code) from core.languages l where l.code = p_code), 'en');
$$;

-- ===== G7: countries and admin areas replace the Uzbekistan-only regions/districts =====
create table core.countries (
  code     text primary key check (code ~ '^[A-Z]{2}$'),
  name_en  text not null,
  name_uz  text,
  name_ru  text
);
-- partial list of target markets; extend as markets open
insert into core.countries(code, name_en, name_uz) values
 ('UZ','Uzbekistan','Oʻzbekiston'),('KZ','Kazakhstan','Qozogʻiston'),('KG','Kyrgyzstan','Qirgʻiziston'),('TJ','Tajikistan','Tojikiston'),
 ('TM','Turkmenistan','Turkmaniston'),('RU','Russia','Rossiya'),('UA','Ukraine','Ukraina'),('BY','Belarus','Belarus'),('AZ','Azerbaijan','Ozarbayjon'),
 ('AM','Armenia','Armaniston'),('GE','Georgia','Gruziya'),('TR','Turkey','Turkiya'),('AE','United Arab Emirates','BAA'),('SA','Saudi Arabia','Saudiya Arabistoni'),
 ('EG','Egypt','Misr'),('IR','Iran','Eron'),('IQ','Iraq','Iroq'),('AF','Afghanistan','Afgʻoniston'),('DE','Germany','Germaniya'),('FR','France','Fransiya'),
 ('ES','Spain','Ispaniya'),('IT','Italy','Italiya'),('GB','United Kingdom','Buyuk Britaniya'),('PL','Poland','Polsha'),('NL','Netherlands','Niderlandiya'),
 ('US','United States','AQSh'),('CA','Canada','Kanada'),('IN','India','Hindiston'),('ID','Indonesia','Indoneziya'),('KR','South Korea','Janubiy Koreya');
create table core.admin_areas (
  code         text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  country_code text not null references core.countries(code),
  parent_code  text references core.admin_areas(code),
  level        smallint not null check (level between 1 and 3),
  name_uz      text not null,
  name_ru      text,
  name_en      text,
  sort         smallint,
  check (parent_code is distinct from code)
);
create index admin_areas_country_idx on core.admin_areas(country_code, level);
insert into core.admin_areas(code, country_code, parent_code, level, name_uz, name_ru, name_en, sort)
  select code, 'UZ', null, 1, name_uz, name_ru, name_en, sort from core.regions;
insert into core.admin_areas(code, country_code, parent_code, level, name_uz, name_ru, name_en)
  select code, 'UZ', region_code, 2, name_uz, name_ru, name_en from core.districts;
alter table core.users drop constraint users_region_fk;
alter table core.users drop constraint users_district_id_fkey;
alter table core.users add constraint users_region_fk foreign key (region) references core.admin_areas(code);
alter table core.users add constraint users_district_fk foreign key (district_id) references core.admin_areas(code);
drop table core.districts;
drop table core.regions;
create view core.regions as select code, name_uz, name_ru, name_en, sort from core.admin_areas where country_code = 'UZ' and level = 1;
create view core.districts as select code, parent_code as region_code, name_uz, name_ru, name_en from core.admin_areas where country_code = 'UZ' and level = 2;

-- ===== users: G3 timezone, G8 country, G10 age, G16 data region =====
alter table core.users add column timezone text not null default 'Asia/Tashkent';
alter table core.users add column country_code text references core.countries(code);
alter table core.users add column country_source text check (country_source in ('self','inferred'));
alter table core.users add column age_band text check (age_band in ('under13','13_15','16_17','18plus'));
alter table core.users add column age_confirmed_at timestamptz;
alter table core.users add column data_region text not null default 'primary' check (data_region ~ '^[a-z0-9_]{2,16}$');
alter table core.users add column deleted_at timestamptz;
alter table core.users add constraint users_country_source_ck check ((country_code is null) = (country_source is null));
alter table core.users add constraint users_age_ck check ((age_band is null) = (age_confirmed_at is null));
create function core.validate_timezone() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'AJ_BAD_TIMEZONE' using errcode = 'AJ011';
  end if;
  return new;
end $$;
create trigger users_timezone_valid before insert or update of timezone on core.users
  for each row execute function core.validate_timezone();
create function core.local_today(p_user bigint) returns date language sql stable as $$
  select (now() at time zone (select u.timezone from core.users u where u.id = p_user))::date;
$$;

-- G10 age rules; '*' is the default row. Values are PLACEHOLDERS pending legal review.
create table core.age_rules (
  country_code      text primary key check (country_code = '*' or country_code ~ '^[A-Z]{2}$'),
  min_age           smallint not null check (min_age between 0 and 21),
  purchase_min_age  smallint not null check (purchase_min_age between 0 and 21),
  parental_consent_below smallint check (parental_consent_below between 0 and 21),
  check (purchase_min_age >= min_age)
);
insert into core.age_rules(country_code, min_age, purchase_min_age) values ('*', 13, 16);
create function core.band_min_age(p_band text) returns integer language sql immutable as $$
  select case p_band when 'under13' then 0 when '13_15' then 13 when '16_17' then 16 when '18plus' then 18 end;
$$;
-- true when the user's declared age meets the rule for their country (or '*'); undeclared age = false
create function core.age_ok(p_user bigint, p_purchase boolean default false) returns boolean language sql stable as $$
  select coalesce((
    select core.band_min_age(u.age_band) >= case when p_purchase then r.purchase_min_age else r.min_age end
    from core.users u
    join lateral (select a.* from core.age_rules a where a.country_code in (coalesce(u.country_code, '*'), '*')
                  order by (a.country_code = '*') limit 1) r on true
    where u.id = p_user and u.age_band is not null), false);
$$;

-- G11 per-country content restrictions
create table core.content_restrictions (
  id            serial primary key,
  target_kind   text not null check (target_kind in ('question','topic','design','season','gift')),
  target_id     text not null,
  country_code  text not null references core.countries(code),
  reason        text,
  unique (target_kind, target_id, country_code)
);
create function core.is_restricted(p_kind text, p_id text, p_country text) returns boolean language sql stable as $$
  select exists (select 1 from core.content_restrictions c where c.target_kind = p_kind and c.target_id = p_id and c.country_code = p_country);
$$;

-- G12 regional seasons (dates are approximate and inactive until reviewed)
alter table core.seasons add column countries text[];
alter table core.seasons add column sensitive boolean not null default false;
alter table core.seasons add constraint seasons_countries_ck check (countries is null or cardinality(countries) > 0);
update core.seasons set countries = array['UZ','KZ','KG','TJ','TM','AZ','TR','IR','AF','IQ'] where code = 'navruz';
update core.seasons set countries = array['UZ'] where code = 'independence';
insert into core.seasons(code, name_uz, name_en, theme, starts_at, ends_at, active, sensitive, countries) values
 ('christmas','Rojdestvo','Christmas','christmas_red','2026-12-18+00','2027-01-02+00',false,true,array['DE','FR','ES','IT','GB','PL','NL','US','CA']),
 ('orthodox_xmas','Pravoslav Rojdestvo','Orthodox Christmas','christmas_red','2027-01-05+00','2027-01-09+00',false,true,array['RU','UA','BY','GE','AM']),
 ('lunar_newyear','Oy Yangi yili','Lunar New Year','lunar_red','2027-02-04+00','2027-02-14+00',false,true,array['KR']),
 ('ramadan','Ramazon','Ramadan','crescent_gold','2027-02-07+00','2027-03-08+00',false,true,array['UZ','KZ','KG','TJ','TM','AZ','TR','AE','SA','EG','IR','IQ','AF','ID']),
 ('eid','Hayit','Eid','crescent_gold','2027-03-09+00','2027-03-13+00',false,true,array['UZ','KZ','KG','TJ','TM','AZ','TR','AE','SA','EG','IR','IQ','AF','ID']);

-- G13 legal documents by version, language and jurisdiction
create table core.legal_documents (
  id            bigserial primary key,
  kind          text not null check (kind in ('terms','privacy','children')),
  version       text not null check (char_length(version) between 1 and 32),
  lang          text not null check (lang ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$'),
  jurisdiction  text not null default '*' check (jurisdiction = '*' or jurisdiction ~ '^[A-Z]{2}$'),
  url           text not null check (url ~ '^https://'),
  effective_at  timestamptz not null,
  retired_at    timestamptz,
  unique (kind, version, lang, jurisdiction),
  check (retired_at is null or retired_at > effective_at)
);
alter table core.user_consents add column document_id bigint references core.legal_documents(id);
create function core.current_document(p_kind text, p_lang text, p_jurisdiction text default '*') returns bigint language sql stable as $$
  select d.id from core.legal_documents d
   where d.kind = p_kind and d.effective_at <= now() and d.retired_at is null
     and d.lang in (p_lang, 'en') and d.jurisdiction in (p_jurisdiction, '*')
   order by (d.lang = p_lang) desc, (d.jurisdiction = p_jurisdiction) desc, d.effective_at desc limit 1;
$$;

-- G17 country policy
create table core.country_policies (
  country_code  text primary key references core.countries(code),
  mode          text not null default 'allowed' check (mode in ('allowed','limited','blocked')),
  note          text,
  updated_at    timestamptz not null default now(),
  updated_by    bigint references core.users(id)
);
create function core.country_mode(p_country text) returns text language sql stable as $$
  select coalesce((select mode from core.country_policies where country_code = p_country), 'allowed');
$$;

-- G6 quiet hours and G20 locale (user_settings); notifications honour quiet hours unless transactional
alter table core.user_settings add column quiet_enabled boolean not null default true;
alter table core.user_settings add column quiet_start time not null default '23:00';
alter table core.user_settings add column quiet_end time not null default '08:00';
alter table core.user_settings add column locale text check (locale ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$');
alter table core.notifications add column transactional boolean not null default false;
-- next moment (>= p_at) that is outside the user's quiet window, in the user's timezone
create function core.next_allowed_send(p_user bigint, p_at timestamptz) returns timestamptz language plpgsql stable as $$
declare tz text; qs time; qe time; en boolean; local_t time; local_ts timestamp;
begin
  select u.timezone, coalesce(s.quiet_start, '23:00'), coalesce(s.quiet_end, '08:00'), coalesce(s.quiet_enabled, true)
    into tz, qs, qe, en from core.users u left join core.user_settings s on s.user_id = u.id where u.id = p_user;
  if not found or not en then return p_at; end if;
  local_ts := p_at at time zone tz; local_t := local_ts::time;
  if qs > qe then  -- the window crosses midnight
    if local_t >= qs then return ((local_ts::date + 1) + qe) at time zone tz;
    elsif local_t < qe then return (local_ts::date + qe) at time zone tz; end if;
  else
    if local_t >= qs and local_t < qe then return (local_ts::date + qe) at time zone tz; end if;
  end if;
  return p_at;
end $$;
create function core.notifications_quiet() returns trigger language plpgsql as $$
begin
  if not new.transactional then new.send_after := core.next_allowed_send(new.user_id, new.send_after); end if;
  return new;
end $$;
create trigger notifications_quiet_hours before insert on core.notifications
  for each row execute function core.notifications_quiet();

-- ===== G4: letters open at the owner's local midnight; paid early unlock =====
alter table core.letters add column reschedule_count smallint not null default 0 check (reschedule_count between 0 and 1);
create function core.next_new_year(p_tz text, p_from timestamptz default now()) returns timestamptz language sql stable as $$
  select make_timestamptz(extract(year from (p_from at time zone p_tz))::int + 1, 1, 1, 0, 0, 0, p_tz);
$$;
-- only the column DEFAULT (2027-01-01 +05) is replaced; an explicit opens_at (tests, admin tools) is respected
create function core.letters_set_opens_at() returns trigger language plpgsql as $$
declare tz text;
begin
  if new.opens_at = timestamptz '2027-01-01 00:00:00+05' then
    select u.timezone into tz from core.trees t join core.users u on u.id = t.owner_id where t.id = new.tree_id;
    new.opens_at := core.next_new_year(coalesce(tz, 'Asia/Tashkent'), now());
  end if;
  return new;
end $$;
create trigger letters_local_midnight before insert on core.letters
  for each row execute function core.letters_set_opens_at();
-- the owner changed timezone: move still-closed letters ONCE (anti-cheat)
create function core.reschedule_letters(p_owner bigint) returns integer language plpgsql as $$
declare n integer; tz text;
begin
  select timezone into tz from core.users where id = p_owner;
  update core.letters l set opens_at = core.next_new_year(tz, l.created_at), reschedule_count = l.reschedule_count + 1
    from core.trees t where t.id = l.tree_id and t.owner_id = p_owner and l.opens_at > now() and l.reschedule_count < 1;
  get diagnostics n = row_count;
  return n;
end $$;
create table core.letter_unlocks (
  letter_id    bigint primary key references core.letters(id) on delete cascade,
  owner_id     bigint not null references core.users(id),
  unlocked_at  timestamptz not null default now(),
  ledger_ref   text not null check (char_length(ledger_ref) between 8 and 200)
);
create function core.letter_is_open(p_letter bigint) returns boolean language sql stable as $$
  select exists (select 1 from core.letters l where l.id = p_letter
                 and (l.opens_at <= now() or exists (select 1 from core.letter_unlocks u where u.letter_id = l.id)));
$$;
-- G5: marathons are per local-day cohort (timezone); points/earn limits stay on the UTC day in the ledger
alter table core.marathons add column timezone text not null default 'Asia/Tashkent';
alter table core.marathons drop constraint marathons_day_key;
alter table core.marathons add constraint marathons_day_tz_key unique (day, timezone);

-- ===== D4: app_config with history (never for secrets) =====
create table core.app_config (
  id           bigserial primary key,
  key          text not null check (key ~ '^[a-z0-9_.]{2,80}$' and key !~ '(secret|token|password|passwd|api_key|private_key)'),
  scope        text not null default 'global' check (scope in ('global','lang','region')),
  scope_value  text not null default '',
  value        jsonb not null check (pg_column_size(value) < 16384),
  version      integer not null default 1,
  updated_by   bigint references core.users(id),
  updated_at   timestamptz not null default now(),
  unique (key, scope, scope_value),
  check ((scope = 'global') = (scope_value = ''))
);
create table core.app_config_history (
  id           bigserial primary key,
  key          text not null,
  scope        text not null,
  scope_value  text not null,
  old_value    jsonb,
  new_value    jsonb,
  version      integer not null,
  changed_by   bigint,
  changed_at   timestamptz not null default now()
);
create function core.app_config_audit() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    insert into core.app_config_history(key, scope, scope_value, old_value, new_value, version, changed_by)
      values (old.key, old.scope, old.scope_value, old.value, null, old.version + 1, old.updated_by);
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.value is distinct from old.value then new.version := old.version + 1; new.updated_at := now(); end if;
    insert into core.app_config_history(key, scope, scope_value, old_value, new_value, version, changed_by)
      values (new.key, new.scope, new.scope_value, old.value, new.value, new.version, new.updated_by);
    return new;
  end if;
  insert into core.app_config_history(key, scope, scope_value, old_value, new_value, version, changed_by)
    values (new.key, new.scope, new.scope_value, null, new.value, new.version, new.updated_by);
  return new;
end $$;
create trigger app_config_history_trg before insert or update or delete on core.app_config
  for each row execute function core.app_config_audit();
-- the most specific scope wins: region > lang > global
create function core.get_config(p_key text, p_lang text default null, p_region text default null) returns jsonb language sql stable as $$
  select c.value from core.app_config c
   where c.key = p_key and ((c.scope = 'region' and c.scope_value = p_region) or (c.scope = 'lang' and c.scope_value = p_lang) or c.scope = 'global')
   order by case c.scope when 'region' then 1 when 'lang' then 2 else 3 end limit 1;
$$;
insert into core.app_config(key, value) values
 ('support.hours', '{"tz":"Asia/Tashkent","days":[1,2,3,4,5],"from":"09:00","to":"18:00"}'),
 ('ui.maintenance', 'false');

-- ===== D1-D3: deletion and export =====
create table core.deletion_requests (
  id            bigserial primary key,
  user_id       bigint not null references core.users(id),
  status        text not null default 'grace' check (status in ('grace','processing','done','cancelled')),
  requested_at  timestamptz not null default now(),
  grace_until   timestamptz not null default now() + interval '14 days',
  processed_at  timestamptz,
  cancelled_at  timestamptz,
  check ((status = 'done') = (processed_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check (grace_until > requested_at)
);
create unique index deletion_requests_one_active on core.deletion_requests(user_id) where status in ('grace','processing');
create table core.data_exports (
  id            uuid primary key default gen_random_uuid(),
  user_id       bigint not null references core.users(id),
  status        text not null default 'requested' check (status in ('requested','building','ready','expired','failed')),
  requested_at  timestamptz not null default now(),
  ready_at      timestamptz,
  expires_at    timestamptz,
  asset_path    text check (asset_path !~ '(^/|\.\.|\\)'),
  bytes         bigint check (bytes >= 0),
  error         text,
  check ((status = 'ready') = (ready_at is not null and expires_at is not null and asset_path is not null)),
  check (expires_at is null or ready_at is null or expires_at <= ready_at + interval '7 days')
);
create index data_exports_user_idx on core.data_exports(user_id, requested_at desc);

create function core.request_deletion(p_user bigint) returns bigint language plpgsql as $$
declare v_id bigint;
begin
  insert into core.deletion_requests(user_id) values (p_user) returning id into v_id;
  insert into core.outbox(topic, payload) values ('user.deletion_requested.v1', jsonb_build_object('userId', p_user));
  insert into core.audit_log(actor_id, action, target_kind, target_id) values (p_user, 'deletion.requested', 'user', p_user::text);
  return v_id;
end $$;
create function core.cancel_deletion(p_user bigint) returns boolean language plpgsql as $$
begin
  update core.deletion_requests set status = 'cancelled', cancelled_at = now() where user_id = p_user and status = 'grace';
  if found then
    insert into core.audit_log(actor_id, action, target_kind, target_id) values (p_user, 'deletion.cancelled', 'user', p_user::text);
    return true;
  end if;
  return false;
end $$;
-- ONE export per 24 hours per user
create function core.request_export(p_user bigint) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('export:' || p_user::text));
  if exists (select 1 from core.data_exports where user_id = p_user and requested_at > now() - interval '24 hours') then
    raise exception 'AJ_EXPORT_RATE_LIMIT' using errcode = 'AJ010';
  end if;
  insert into core.data_exports(user_id) values (p_user) returning id into v_id;
  return v_id;
end $$;
-- the user's OWN data only: never other people's names or letter bodies written by others
create function core.export_user_data(p_user bigint) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(u) - 'referrer_id' from core.users u where u.id = p_user),
    'settings', (select to_jsonb(s) from core.user_settings s where s.user_id = p_user),
    'consents', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from core.user_consents c where c.user_id = p_user), '[]'),
    'trees', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'topic', t.topic, 'level', t.level, 'design', t.design_id, 'created_at', t.created_at,
                 'guesses_received', (select count(*) from core.guesses g where g.tree_id = t.id), 'letters_received', (select count(*) from core.letters l where l.tree_id = t.id)))
               from core.trees t where t.owner_id = p_user), '[]'),
    'guesses_made', coalesce((select jsonb_agg(jsonb_build_object('tree_id', g.tree_id, 'score', g.score, 'display_name', g.display_name, 'created_at', g.created_at))
               from core.guesses g where g.guesser_id = p_user), '[]'),
    'letters_written', coalesce((select jsonb_agg(jsonb_build_object('tree_id', l.tree_id, 'body', l.body, 'created_at', l.created_at)) from core.letters l where l.author_id = p_user), '[]'),
    'achievements', coalesce((select jsonb_agg(to_jsonb(a)) from core.user_achievements a where a.user_id = p_user), '[]'),
    'activity_days', coalesce((select jsonb_agg(d.day order by d.day) from core.daily_activity d where d.user_id = p_user), '[]'),
    'friend_count', (select count(*) from core.friendships f where f.a = p_user or f.b = p_user)
  );
$$;

-- Anonymize one user. Idempotent and atomic. Financial records in `ledger` are NOT touched here (kept for legal and dispute purposes);
-- the other schemas anonymize their own data through ledger/bot/jobs functions triggered by the user.deleted.v1 event.
create function core.process_deletion(p_user bigint, p_force boolean default false) returns boolean language plpgsql as $$
declare r core.deletion_requests;
begin
  select * into r from core.deletion_requests where user_id = p_user and status in ('grace','processing') for update;
  if not found then return false; end if;
  if r.status = 'grace' and r.grace_until > now() and not p_force then
    raise exception 'AJ_DELETION_GRACE' using errcode = 'AJ013';
  end if;
  update core.deletion_requests set status = 'processing' where id = r.id;

  -- team trees: hand over to the oldest admin/member, otherwise they go away with their owner
  update core.trees t set owner_id = x.user_id
    from (select distinct on (tm.tree_id) tm.tree_id, tm.user_id from core.team_members tm
           where tm.user_id <> p_user order by tm.tree_id, (tm.role = 'admin') desc, tm.joined_at) x
   where t.id = x.tree_id and t.owner_id = p_user and t.kind = 'team';
  delete from core.trees where owner_id = p_user;                       -- personal trees (+ team trees nobody inherits); children cascade
  delete from core.letters where author_id = p_user;                    -- letters this user wrote (media cascades)
  delete from core.team_members where user_id = p_user;
  delete from core.user_settings where user_id = p_user;
  delete from core.user_sessions where user_id = p_user;
  delete from core.user_clients where user_id = p_user;
  delete from core.idempotency_keys where user_id = p_user;
  delete from core.notifications where user_id = p_user;
  delete from core.user_blocks where blocker = p_user or blocked = p_user;
  delete from core.friendships where a = p_user or b = p_user;
  delete from core.experiment_assignments where user_id = p_user;
  delete from core.user_achievements where user_id = p_user;
  delete from core.daily_activity where user_id = p_user;
  delete from core.invite_links where owner_id = p_user;
  delete from core.compat_tests where user_a = p_user or user_b = p_user;
  delete from core.santa_wishes where user_id = p_user;
  update core.guesses set display_name = 'Deleted user' where guesser_id = p_user;
  update core.users set first_name = 'Deleted user', last_name = null, username = null, is_premium = false, region = null, district_id = null,
         country_code = null, country_source = null, age_band = null, age_confirmed_at = null, timezone = 'Asia/Tashkent', deleted_at = now()
   where id = p_user;
  update core.deletion_requests set status = 'done', processed_at = now() where user_id = p_user and status = 'processing';
  insert into core.outbox(topic, payload) values ('user.deleted.v1', jsonb_build_object('userId', p_user));
  insert into core.audit_log(actor_id, action, target_kind, target_id) values (null, 'deletion.processed', 'user', p_user::text);
  return true;
end $$;

-- ===== other schemas: their share of deletion/export =====
alter table bot.support_tickets add column lang text check (lang ~ '^[a-z]{2,3}(_[a-z0-9]{2,8})?$');
create function bot.anonymize_user(p_user bigint) returns void language plpgsql as $$
begin
  delete from bot.user_state where user_id = p_user;
  update bot.support_messages m set body = '[deleted]' from bot.support_tickets t where t.id = m.ticket_id and t.user_id = p_user;
  delete from bot.broadcast_deliveries where user_id = p_user and status = 'pending';
end $$;
create function bot.export_user_data(p_user bigint) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'state', (select to_jsonb(s) from bot.user_state s where s.user_id = p_user),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'topic', t.topic, 'status', t.status, 'created_at', t.created_at,
                'messages', (select coalesce(jsonb_agg(jsonb_build_object('author', m.author, 'body', m.body, 'at', m.at) order by m.id), '[]') from bot.support_messages m where m.ticket_id = t.id)))
              from bot.support_tickets t where t.user_id = p_user), '[]'));
$$;

create function jobs.erase_user_files(p_user bigint) returns integer language plpgsql as $$
declare n integer;
begin
  update jobs.job_assets a set expires_at = now() from jobs.jobs j where j.id = a.job_id and j.user_id = p_user and a.deleted_at is null;
  get diagnostics n = row_count;
  update jobs.job_inputs i set expires_at = least(i.expires_at, now()) from jobs.jobs j where j.id = i.job_id and j.user_id = p_user and i.deleted_at is null;
  update jobs.jobs set params = '{}'::jsonb where user_id = p_user;
  return n;
end $$;
create function jobs.export_user_data(p_user bigint) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'kind', j.kind, 'state', j.state, 'created_at', j.created_at)), '[]') from jobs.jobs j where j.user_id = p_user;
$$;

-- ===== ledger: G9, G15, G19 and the paid letter unlock =====
alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement','spend_letter_unlock'));
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('letter_unlock','point_cost',3,null,'2026-12-14+05');
alter table ledger.price_catalog add column country_codes text[] check (country_codes is null or cardinality(country_codes) > 0);
alter table ledger.promo_codes add column allowed_countries text[] check (allowed_countries is null or cardinality(allowed_countries) > 0);
drop function ledger.redeem_promo(text, bigint, text);
create function ledger.redeem_promo(p_code text, p_user bigint, p_key text, p_country text default null)
returns table(balance bigint, duplicate boolean) language plpgsql as $$
declare v_promo ledger.promo_codes; r record;
begin
  select * into v_promo from ledger.promo_codes where code = upper(p_code) for update;
  if not found or not v_promo.active or v_promo.valid_from > now() or (v_promo.valid_to is not null and v_promo.valid_to <= now()) then
    raise exception 'AJ_PROMO_INVALID' using errcode = 'AJ006';
  end if;
  if v_promo.allowed_countries is not null and (p_country is null or not (p_country = any(v_promo.allowed_countries))) then
    raise exception 'AJ_PROMO_REGION' using errcode = 'AJ012';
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

create table ledger.currency_rates (
  currency    text primary key check (currency ~ '^[A-Z]{3}$'),
  per_star    numeric(18,6) not null check (per_star > 0),
  source      text not null default 'manual',
  approximate boolean not null default true,
  updated_at  timestamptz not null default now()
);

create view ledger.v_revenue_daily as
  select (created_at at time zone 'UTC')::date as day, kind, count(*) as payments, sum(stars) as stars
  from ledger.stars_payments where status = 'paid' group by 1, 2;
create view ledger.v_refunds_daily as
  select (refunded_at at time zone 'UTC')::date as day, kind, count(*) as refunds, sum(stars) as stars
  from ledger.stars_payments where status = 'refunded' and refunded_at is not null group by 1, 2;
create view ledger.v_subscriptions_monthly as
  select date_trunc('month', at)::date as month, kind, count(*) as events from ledger.subscription_events group by 1, 2;
create function ledger.export_revenue_csv(p_from date, p_to date) returns text language sql stable as $$
  select 'day,kind,payments,stars' || chr(10) || coalesce(string_agg(day || ',' || kind || ',' || payments || ',' || stars, chr(10) order by day, kind), '')
  from ledger.v_revenue_daily where day between p_from and p_to;
$$;
create function ledger.record_user_deletion(p_user bigint) returns void language sql as $$
  insert into ledger.audit_log(action, target_kind, target_id, details)
  values ('user.deleted', 'user', p_user::text, jsonb_build_object('note', 'financial records retained for legal/dispute purposes'));
$$;
create function ledger.export_user_data(p_user bigint) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'balance', (select balance from ledger.accounts where user_id = p_user),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('delta', e.delta, 'reason', e.reason, 'ref', e.ref, 'at', e.created_at) order by e.id) from ledger.entries e where e.user_id = p_user), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('stars', p.stars, 'kind', p.kind, 'status', p.status, 'at', p.created_at)) from ledger.stars_payments p where p.user_id = p_user), '[]'),
    'subscription', (select to_jsonb(s) - 'telegram_charge_id' from ledger.subscriptions s where s.user_id = p_user),
    'entitlements', coalesce((select jsonb_agg(jsonb_build_object('item', x.item_id, 'source', x.source, 'at', x.created_at)) from ledger.entitlements x where x.user_id = p_user), '[]'));
$$;
