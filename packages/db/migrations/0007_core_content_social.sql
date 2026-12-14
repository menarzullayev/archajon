-- ARCHA.18: content, social and engagement tables (core). Decisions 5-16, 37, 42-45, 49-52, 36, 60.

-- 45. seasons (referenced by trees and questions)
create table core.seasons (
  code       text primary key check (code ~ '^[a-z0-9_]{2,32}$'),
  name_uz    text not null,
  name_ru    text,
  name_en    text,
  theme      text not null default 'default',
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  active     boolean not null default true,
  check (ends_at > starts_at)
);
-- Dates other than newyear are approximate: confirm before use.
insert into core.seasons(code, name_uz, name_en, theme, starts_at, ends_at) values
 ('newyear','Yangi yil','New Year','teal_snow','2026-12-01+05','2027-01-31+05'),
 ('navruz','Navro''z','Navruz','spring_green','2027-03-10+05','2027-03-31+05'),
 ('independence','Mustaqillik kuni','Independence Day','blue_white','2027-08-25+05','2027-09-02+05');
alter table core.trees add column season_code text not null default 'newyear' references core.seasons(code);
alter table core.trees add column version integer not null default 1 check (version >= 1);

-- 5. design catalogue (ownership of paid designs lives in ledger.entitlements)
create table core.tree_designs (
  id            text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  kind          text not null check (kind in ('tree','card')),
  name_uz       text not null,
  name_ru       text,
  name_en       text,
  tier          text not null check (tier in ('free','points','pro')),
  price_points  integer not null default 0 check (price_points >= 0),
  is_3d         boolean not null default false,
  animated      boolean not null default false,
  active        boolean not null default true,
  sort          smallint not null default 100,
  check ((tier = 'points') = (price_points > 0))
);
insert into core.tree_designs(id, kind, name_uz, name_en, tier, price_points, is_3d, animated, sort) values
 ('classic','tree','Klassik archa','Classic tree','free',0,false,false,1),
 ('lights','tree','Chiroqlar archasi','Lights tree','free',0,false,true,2),
 ('snowy','tree','Qorli archa','Snowy tree','free',0,false,false,3),
 ('ikat','tree','Atlas archa','Ikat tree','points',2,false,false,10),
 ('registan','tree','Registon','Registan','points',2,false,false,11),
 ('crystal','tree','Billur archa','Crystal tree','points',2,false,true,12),
 ('glow3d','tree','Nurli 3D archa','Glow 3D tree','points',8,true,true,20),
 ('pro_gold','tree','Oltin Pro archa','Pro gold tree','pro',0,true,true,30),
 ('card_classic','card','Klassik karta','Classic card','free',0,false,false,1),
 ('card_night','card','Tungi karta','Night card','free',0,false,false,2),
 ('card_village','card','Tungi qishloq','Night village','points',2,false,false,10),
 ('card_festive','card','Bayram kartasi','Festive card','points',2,false,true,11);
alter table core.trees add constraint trees_design_fk foreign key (design_id) references core.tree_designs(id);

-- 6. question moderation and translations
alter table core.questions add column status text not null default 'approved'
  check (status in ('draft','pending','approved','rejected'));
alter table core.questions add column moderated_by bigint references core.users(id);
alter table core.questions add column moderated_at timestamptz;
alter table core.questions add column season_code text references core.seasons(code);
create table core.question_translations (
  question_id  integer not null references core.questions(id) on delete cascade,
  lang         text not null check (lang ~ '^[a-z]{2,3}$'),
  body         text not null check (char_length(body) between 5 and 200),
  options      jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  primary key (question_id, lang)
);

-- 7. tree activity feed
create table core.tree_events (
  id          bigserial primary key,
  tree_id     uuid not null references core.trees(id) on delete cascade,
  kind        text not null check (kind in ('guess','level_up','letter','joined','ornament')),
  actor_id    bigint references core.users(id),
  payload     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index tree_events_tree_idx on core.tree_events(tree_id, id desc);

-- 8. user reports
create table core.user_reports (
  id           bigserial primary key,
  reporter_id  bigint not null references core.users(id),
  target_kind  text not null check (target_kind in ('user','tree','letter','question','secret')),
  target_id    text not null check (char_length(target_id) between 1 and 64),
  reason       text not null check (reason in ('spam','abuse','sexual','other')),
  details      text check (char_length(details) <= 500),
  status       text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  resolved_by  bigint references core.users(id),
  resolved_at  timestamptz,
  created_at   timestamptz not null default now(),
  check ((status in ('resolved','dismissed')) = (resolved_at is not null))
);
create unique index user_reports_one_open on core.user_reports(reporter_id, target_kind, target_id)
  where status in ('open','reviewing');

-- 9. achievements
create table core.achievements (
  code           text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name_uz        text not null,
  name_ru        text,
  name_en        text,
  reward_points  integer not null default 0 check (reward_points between 0 and 100),
  icon_emoji     text
);
insert into core.achievements(code, name_uz, name_en, reward_points) values
 ('first_tree','Birinchi archa','First tree',1),('first_guess','Birinchi taxmin','First guess',0),
 ('five_friends','5 do''st','Five friends',2),('silver_tree','Kumush archa','Silver tree',1),
 ('gold_tree','Oltin archa','Gold tree',3),('streak_7','7 kun ketma-ket','7-day streak',2),
 ('midnight_open','Yarim tunda ochdi','Opened at midnight',0);
create table core.user_achievements (
  user_id    bigint not null references core.users(id) on delete cascade,
  code       text not null references core.achievements(code),
  earned_at  timestamptz not null default now(),
  primary key (user_id, code)
);

-- 10. daily activity and streak
create table core.daily_activity (
  user_id  bigint not null references core.users(id) on delete cascade,
  day      date not null,
  actions  integer not null default 1 check (actions > 0),
  primary key (user_id, day)
);
-- consecutive days ending today or yesterday (Asia/Tashkent day boundaries are the caller's job: pass local dates)
create function core.current_streak(p_user bigint, p_today date) returns integer language sql stable as $$
  with days as (select day from core.daily_activity where user_id = p_user and day <= p_today),
       anchor as (select max(day) as d from days where day >= p_today - 1),
       grp as (select day, day - (row_number() over (order by day))::int as g from days)
  select coalesce((select count(*)::int from grp
                   where g = (select g from grp where day = (select d from anchor))), 0);
$$;

-- 11. marathon
create table core.marathons (
  id          bigserial primary key,
  day         date not null unique,
  status      text not null default 'open' check (status in ('open','closed','paid')),
  created_at  timestamptz not null default now()
);
create table core.marathon_results (
  marathon_id    bigint not null references core.marathons(id) on delete cascade,
  user_id        bigint not null references core.users(id),
  rank           integer not null check (rank >= 1),
  score          integer not null check (score >= 0),
  reward_points  integer not null default 0 check (reward_points >= 0),
  paid_at        timestamptz,
  primary key (marathon_id, user_id),
  unique (marathon_id, rank)
);

-- 12. invite links
create table core.invite_links (
  code        text primary key check (code ~ '^[A-Za-z0-9]{6,16}$'),
  owner_id    bigint not null references core.users(id) on delete cascade,
  source      text not null check (source in ('story','link','qr','channel','group','other')),
  tree_id     uuid references core.trees(id) on delete cascade,
  clicks      integer not null default 0 check (clicks >= 0),
  joins       integer not null default 0 check (joins >= 0),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz
);
create index invite_links_owner_idx on core.invite_links(owner_id);

-- 13. team roles and invites
alter table core.team_members add column role text not null default 'member' check (role in ('owner','admin','member'));
create table core.team_invites (
  code        text primary key check (code ~ '^[A-Za-z0-9]{6,16}$'),
  tree_id     uuid not null references core.trees(id) on delete cascade,
  created_by  bigint not null references core.users(id),
  expires_at  timestamptz not null,
  max_uses    integer not null default 50 check (max_uses > 0),
  used        integer not null default 0,
  check (used >= 0 and used <= max_uses)
);

-- 14. Secret Santa extras
alter table core.santa_members add column draw_round integer;
create table core.santa_wishes (
  room_id  uuid not null references core.santa_rooms(id) on delete cascade,
  user_id  bigint not null references core.users(id),
  wish     text not null check (char_length(wish) between 1 and 300),
  primary key (room_id, user_id)
);
create table core.santa_exclusions (
  room_id  uuid not null references core.santa_rooms(id) on delete cascade,
  a        bigint not null references core.users(id),
  b        bigint not null references core.users(id),
  primary key (room_id, a, b),
  check (a <> b)
);
create table core.santa_draws (
  id          bigserial primary key,
  room_id     uuid not null references core.santa_rooms(id) on delete cascade,
  round       integer not null check (round >= 1),
  seed_hash   text not null,
  drawn_at    timestamptz not null default now(),
  unique (room_id, round)
);

-- 15. group games
create table core.group_games (
  id           uuid primary key default gen_random_uuid(),
  chat_id      bigint not null references core.groups(chat_id),
  kind         text not null check (kind in ('qorbobo','compat','secrets')),
  state        text not null default 'lobby' check (state in ('lobby','playing','finished','cancelled')),
  created_by   bigint not null references core.users(id),
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index group_games_chat_idx on core.group_games(chat_id, created_at desc);
create unique index group_games_one_active on core.group_games(chat_id, kind) where state in ('lobby','playing');
create table core.group_game_rounds (
  game_id      uuid not null references core.group_games(id) on delete cascade,
  round        integer not null check (round >= 1),
  question_id  integer references core.questions(id),
  state        text not null default 'open' check (state in ('open','closed')),
  primary key (game_id, round)
);
create table core.group_game_answers (
  game_id     uuid not null,
  round       integer not null,
  user_id     bigint not null references core.users(id),
  answer      smallint not null check (answer between 0 and 3),
  created_at  timestamptz not null default now(),
  primary key (game_id, round, user_id),
  foreign key (game_id, round) references core.group_game_rounds(game_id, round) on delete cascade
);

-- 16. notification queue
create table core.notifications (
  id           bigserial primary key,
  user_id      bigint not null references core.users(id) on delete cascade,
  kind         text not null check (char_length(kind) between 2 and 40),
  payload      jsonb not null default '{}',
  dedupe_key   text not null check (char_length(dedupe_key) between 4 and 120),
  status       text not null default 'pending' check (status in ('pending','sending','sent','failed','blocked','cancelled')),
  send_after   timestamptz not null default now(),
  sent_at      timestamptz,
  attempts     integer not null default 0 check (attempts >= 0),
  error        text,
  created_at   timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_due_idx on core.notifications(send_after) where status = 'pending';

-- 52. text blocklist
create table core.text_blocklist (
  id        serial primary key,
  pattern   text not null check (char_length(pattern) between 1 and 200),
  kind      text not null check (kind in ('word','regex','url')),
  lang      text check (lang ~ '^[a-z]{2,3}$'),
  severity  text not null default 'block' check (severity in ('block','review')),
  active    boolean not null default true,
  unique (kind, pattern, lang)
);
-- true when the text matches an active block rule (word = whole word, case-insensitive; url = substring; regex = ~*)
create function core.text_blocked(p_text text, p_lang text default null) returns text language sql stable as $$
  select b.severity from core.text_blocklist b
  where b.active and (b.lang is null or b.lang = p_lang) and (
        (b.kind = 'word'  and p_text ~* ('(^|\W)' || regexp_replace(b.pattern, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '(\W|$)'))
     or (b.kind = 'url'   and position(lower(b.pattern) in lower(p_text)) > 0)
     or (b.kind = 'regex' and p_text ~* b.pattern))
  order by (b.severity = 'block') desc limit 1;
$$;

-- 51. question statistics
create table core.question_stats (
  question_id  integer primary key references core.questions(id) on delete cascade,
  shown        bigint not null default 0 check (shown >= 0),
  correct      bigint not null default 0 check (correct >= 0),
  skipped      bigint not null default 0 check (skipped >= 0),
  check (correct <= shown and skipped <= shown)
);

-- 49. persistent ornament placement
create table core.tree_ornaments (
  id        bigserial primary key,
  tree_id   uuid not null references core.trees(id) on delete cascade,
  guess_id  bigint not null unique references core.guesses(id) on delete cascade,
  slot      smallint not null check (slot between 0 and 199),
  branch    smallint not null check (branch between 0 and 11),
  color     text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  unique (tree_id, slot)
);

-- 50. tree counters
create table core.tree_stats (
  tree_id        uuid primary key references core.trees(id) on delete cascade,
  views          bigint not null default 0 check (views >= 0),
  shares         bigint not null default 0 check (shares >= 0),
  guesses_count  integer not null default 0 check (guesses_count >= 0),
  updated_at     timestamptz not null default now()
);

-- 42. letter media (voice/video wishes); only the Telegram file_id is stored
create table core.letter_media (
  id            bigserial primary key,
  letter_id     bigint not null unique references core.letters(id) on delete cascade,
  kind          text not null check (kind in ('voice','video')),
  tg_file_id    text not null check (char_length(tg_file_id) between 10 and 300),
  duration_sec  integer not null check (duration_sec between 1 and 120),
  bytes         integer not null check (bytes between 1 and 20000000)
);

-- 43. compatibility test
create table core.compat_tests (
  id           uuid primary key default gen_random_uuid(),
  user_a       bigint not null references core.users(id),
  user_b       bigint not null references core.users(id),
  state        text not null default 'invited' check (state in ('invited','answering','done','expired')),
  score        smallint check (score between 0 and 100),
  created_at   timestamptz not null default now(),
  finished_at  timestamptz,
  check (user_a <> user_b),
  check ((state = 'done') = (score is not null))
);
create table core.compat_answers (
  test_id   uuid not null references core.compat_tests(id) on delete cascade,
  user_id   bigint not null references core.users(id),
  position  smallint not null check (position between 1 and 10),
  answer    smallint not null check (answer between 0 and 3),
  primary key (test_id, user_id, position)
);

-- 44. anonymous secrets in groups (author is NEVER stored, only a salted hash)
create table core.anon_secrets (
  id           uuid primary key default gen_random_uuid(),
  chat_id      bigint not null references core.groups(chat_id),
  author_hash  text not null check (char_length(author_hash) = 64),
  body         text not null check (char_length(body) between 3 and 300),
  state        text not null default 'open' check (state in ('open','hidden','removed')),
  created_at   timestamptz not null default now()
);
create index anon_secrets_chat_idx on core.anon_secrets(chat_id, created_at desc);
create table core.anon_secret_guesses (
  secret_id        uuid not null references core.anon_secrets(id) on delete cascade,
  guesser_id       bigint not null references core.users(id),
  guessed_user_id  bigint not null references core.users(id),
  created_at       timestamptz not null default now(),
  primary key (secret_id, guesser_id)
);

-- 37. feature flags
create table core.feature_flags (
  key              text primary key check (key ~ '^[a-z0-9_]{2,48}$'),
  enabled          boolean not null default false,
  rollout_percent  smallint not null default 100 check (rollout_percent between 0 and 100),
  allow_user_ids   bigint[] not null default '{}',
  updated_at       timestamptz not null default now(),
  updated_by       bigint references core.users(id)
);
insert into core.feature_flags(key, enabled) values
 ('guest_mode',false),('private_topics',false),('streaming',false),('rich_messages',false),('ephemeral',false);
create function core.flag_on(p_key text, p_user bigint) returns boolean language sql stable as $$
  select coalesce((select f.enabled and (p_user = any(f.allow_user_ids)
                    or (abs(hashtext(f.key || ':' || p_user::text)) % 100) < f.rollout_percent)
                   from core.feature_flags f where f.key = p_key), false);
$$;

-- 36. A/B experiments
create table core.experiments (
  key         text primary key check (key ~ '^[a-z0-9_]{2,48}$'),
  variants    jsonb not null check (jsonb_typeof(variants) = 'array' and jsonb_array_length(variants) >= 2),
  active      boolean not null default false,
  started_at  timestamptz
);
create table core.experiment_assignments (
  user_id       bigint not null references core.users(id) on delete cascade,
  experiment    text not null references core.experiments(key) on delete cascade,
  variant       text not null,
  assigned_at   timestamptz not null default now(),
  primary key (user_id, experiment)
);

-- 60. share card cache
create table core.share_cards (
  id            bigserial primary key,
  tree_id       uuid not null references core.trees(id) on delete cascade,
  kind          text not null check (kind in ('story','og','qr')),
  lang          text not null check (lang ~ '^[a-z]{2,3}$'),
  asset_path    text not null check (asset_path !~ '(^/|\.\.)'),
  tree_version  integer not null check (tree_version >= 1),
  created_at    timestamptz not null default now(),
  unique (tree_id, kind, lang, tree_version)
);
