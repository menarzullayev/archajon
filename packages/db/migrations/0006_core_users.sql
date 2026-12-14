-- ARCHA.18: users, safety and platform tables (core, owned by services/api). Decisions 1-4, 17-19, 47, 48, 53, 56.

-- 4. regions (+ districts, 41)
create table core.regions (
  code     text primary key,
  name_uz  text not null,
  name_ru  text not null,
  name_en  text not null,
  sort     smallint not null unique
);
insert into core.regions(code, name_uz, name_ru, name_en, sort) values
 ('toshkent_sh','Toshkent shahri','Ташкент (город)','Tashkent city',1),
 ('toshkent_v','Toshkent viloyati','Ташкентская область','Tashkent region',2),
 ('samarqand','Samarqand','Самарканд','Samarkand',3),
 ('buxoro','Buxoro','Бухара','Bukhara',4),
 ('xorazm','Xorazm','Хорезм','Khorezm',5),
 ('navoiy','Navoiy','Навои','Navoiy',6),
 ('qashqadaryo','Qashqadaryo','Кашкадарья','Qashqadarya',7),
 ('surxondaryo','Surxondaryo','Сурхандарья','Surxondarya',8),
 ('jizzax','Jizzax','Джизак','Jizzakh',9),
 ('sirdaryo','Sirdaryo','Сырдарья','Syrdarya',10),
 ('fargona','Farg''ona','Фергана','Fergana',11),
 ('andijon','Andijon','Андижан','Andijan',12),
 ('namangan','Namangan','Наманган','Namangan',13),
 ('qoraqalpogiston','Qoraqalpog''iston','Каракалпакстан','Karakalpakstan',14);
alter table core.users add constraint users_region_fk foreign key (region) references core.regions(code);

create table core.districts (
  code         text primary key,
  region_code  text not null references core.regions(code),
  name_uz      text not null,
  name_ru      text,
  name_en      text
);
create index districts_region_idx on core.districts(region_code);
-- SEED IS PARTIAL AND UNVERIFIED: Tashkent city districts and regional centres only. Complete from an official list before launch.
insert into core.districts(code, region_code, name_uz, name_en) values
 ('tsh_bektemir','toshkent_sh','Bektemir','Bektemir'),('tsh_chilonzor','toshkent_sh','Chilonzor','Chilanzar'),
 ('tsh_yakkasaroy','toshkent_sh','Yakkasaroy','Yakkasaray'),('tsh_yashnobod','toshkent_sh','Yashnobod','Yashnabad'),
 ('tsh_mirobod','toshkent_sh','Mirobod','Mirabad'),('tsh_ulugbek','toshkent_sh','Mirzo Ulug''bek','Mirzo Ulugbek'),
 ('tsh_olmazor','toshkent_sh','Olmazor','Almazar'),('tsh_sergeli','toshkent_sh','Sergeli','Sergeli'),
 ('tsh_shayxontohur','toshkent_sh','Shayxontohur','Shaykhantakhur'),('tsh_uchtepa','toshkent_sh','Uchtepa','Uchtepa'),
 ('tsh_yunusobod','toshkent_sh','Yunusobod','Yunusabad'),('tsh_yangihayot','toshkent_sh','Yangihayot','Yangihayot'),
 ('smq_city','samarqand','Samarqand shahri','Samarkand city'),('bux_city','buxoro','Buxoro shahri','Bukhara city'),
 ('xrz_urganch','xorazm','Urganch shahri','Urgench city'),('nav_city','navoiy','Navoiy shahri','Navoiy city'),
 ('qsh_qarshi','qashqadaryo','Qarshi shahri','Karshi city'),('srx_termiz','surxondaryo','Termiz shahri','Termez city'),
 ('jiz_city','jizzax','Jizzax shahri','Jizzakh city'),('sir_guliston','sirdaryo','Guliston shahri','Gulistan city'),
 ('frg_city','fargona','Farg''ona shahri','Fergana city'),('and_city','andijon','Andijon shahri','Andijan city'),
 ('nmg_city','namangan','Namangan shahri','Namangan city'),('qqp_nukus','qoraqalpogiston','Nukus shahri','Nukus city');
alter table core.users add column district_id text references core.districts(code);

-- 1. user settings
create table core.user_settings (
  user_id              bigint primary key references core.users(id) on delete cascade,
  language             text not null default 'uz' check (language ~ '^[a-z]{2,3}$'),
  notify_guess         boolean not null default true,
  notify_letters       boolean not null default true,
  notify_marketing     boolean not null default false,
  show_name_publicly   boolean not null default true,
  theme                text not null default 'auto' check (theme in ('auto','day','night')),
  updated_at           timestamptz not null default now()
);

-- 2. consent log (append-only; enforced by privileges in 0010)
create table core.user_consents (
  id          bigserial primary key,
  user_id     bigint not null references core.users(id) on delete cascade,
  kind        text not null check (kind in ('terms','privacy','marketing')),
  version     text not null check (char_length(version) between 1 and 32),
  granted     boolean not null,
  source      text not null default 'miniapp' check (source in ('miniapp','bot','admin')),
  at          timestamptz not null default now()
);
create index user_consents_user_idx on core.user_consents(user_id, kind, id desc);
-- latest decision per (user, kind)
create view core.user_consents_current as
  select distinct on (user_id, kind) user_id, kind, version, granted, at
  from core.user_consents order by user_id, kind, id desc;

-- 3. session revocation list
create table core.user_sessions (
  jti         uuid primary key,
  user_id     bigint not null references core.users(id) on delete cascade,
  issued_at   timestamptz not null default now(),
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  check (expires_at > issued_at)
);
create index user_sessions_user_idx on core.user_sessions(user_id) where revoked_at is null;

-- 17. ban history; users.banned_at mirrors the earliest active ban
create table core.user_bans (
  id          bigserial primary key,
  user_id     bigint not null references core.users(id),
  reason      text not null check (char_length(reason) between 3 and 300),
  by_user_id  bigint references core.users(id),
  starts_at   timestamptz not null default now(),
  expires_at  timestamptz,
  lifted_at   timestamptz,
  check (expires_at is null or expires_at > starts_at)
);
create index user_bans_user_idx on core.user_bans(user_id);

create function core.is_banned(p_user bigint) returns boolean language sql stable as $$
  select exists (select 1 from core.user_bans b
                 where b.user_id = p_user and b.lifted_at is null and b.starts_at <= now()
                   and (b.expires_at is null or b.expires_at > now()));
$$;

create function core.sync_banned_at() returns trigger language plpgsql as $$
begin
  update core.users u set banned_at = (
    select min(b.starts_at) from core.user_bans b
    where b.user_id = new.user_id and b.lifted_at is null and (b.expires_at is null or b.expires_at > now())
  ) where u.id = new.user_id;
  return new;
end $$;
create trigger user_bans_sync after insert or update on core.user_bans
  for each row execute function core.sync_banned_at();

-- 19. admin users and roles
create table core.admin_users (
  user_id     bigint primary key references core.users(id),
  role        text not null check (role in ('owner','moderator','support','viewer')),
  granted_by  bigint references core.users(id),
  granted_at  timestamptz not null default now()
);

-- 18. audit log (core). Append-only (privileges in 0010).
create table core.audit_log (
  id           bigserial primary key,
  at           timestamptz not null default now(),
  actor_id     bigint,
  action       text not null check (char_length(action) between 2 and 64),
  target_kind  text,
  target_id    text,
  details      jsonb not null default '{}'
);
create index core_audit_target_idx on core.audit_log(target_kind, target_id, id desc);

-- 53. client info
create table core.user_clients (
  user_id      bigint primary key references core.users(id) on delete cascade,
  platform     text check (platform in ('ios','android','tdesktop','macos','web','other')),
  tg_version   text check (char_length(tg_version) <= 32),
  app_version  text check (char_length(app_version) <= 32),
  last_seen    timestamptz not null default now()
);

-- 56. client idempotency keys for POST endpoints
create table core.idempotency_keys (
  user_id       bigint not null references core.users(id) on delete cascade,
  key           text not null check (char_length(key) between 8 and 100),
  request_hash  text not null,
  status_code   integer,
  response      jsonb,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '24 hours',
  primary key (user_id, key)
);
create index idempotency_expires_idx on core.idempotency_keys(expires_at);

-- 47. friend graph: one row per unordered pair (a < b)
create table core.friendships (
  a      bigint not null references core.users(id) on delete cascade,
  b      bigint not null references core.users(id) on delete cascade,
  since  timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index friendships_b_idx on core.friendships(b);
create function core.befriend(x bigint, y bigint) returns boolean language plpgsql as $$
begin
  if x = y then return false; end if;
  insert into core.friendships(a, b) values (least(x, y), greatest(x, y)) on conflict do nothing;
  return found;
end $$;

-- 48. blocks
create table core.user_blocks (
  blocker  bigint not null references core.users(id) on delete cascade,
  blocked  bigint not null references core.users(id) on delete cascade,
  at       timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index user_blocks_blocked_idx on core.user_blocks(blocked);
