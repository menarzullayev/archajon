-- core: owned by services/api. Nobody else touches these tables.
create schema if not exists core;

create table core.users (
  id             bigint primary key,                      -- Telegram user id (up to 52 bits)
  username       text,
  first_name     text not null,
  last_name      text,
  language_code  text not null default 'uz' check (language_code ~ '^[a-z]{2,3}$'),
  is_premium     boolean not null default false,
  referrer_id    bigint references core.users(id),
  region         text,
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  banned_at      timestamptz,
  check (referrer_id is distinct from id)
);
create index users_referrer_idx on core.users(referrer_id) where referrer_id is not null;

create table core.trees (
  id          uuid primary key default gen_random_uuid(),
  owner_id    bigint not null references core.users(id),
  kind        text not null default 'personal' check (kind in ('personal','team')),
  title       text not null check (char_length(title) between 1 and 32),
  topic       text not null check (topic in ('friends','sweetheart','family','colleagues','classmates','sport','team')),
  level       text not null default 'plain' check (level in ('plain','silver','gold','diamond')),
  design_id   text not null default 'classic',
  created_at  timestamptz not null default now()
);
create unique index trees_one_personal_per_user on core.trees(owner_id) where kind = 'personal';

create table core.team_members (
  tree_id  uuid not null references core.trees(id) on delete cascade,
  user_id  bigint not null references core.users(id),
  joined_at timestamptz not null default now(),
  primary key (tree_id, user_id)
);

create table core.questions (
  id         serial primary key,
  topic      text not null,
  lang       text not null check (lang ~ '^[a-z]{2,3}$'),
  body       text not null check (char_length(body) between 5 and 200),
  options    jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  author_id  bigint references core.users(id),             -- null = built-in
  active     boolean not null default true
);
create index questions_topic_lang_idx on core.questions(topic, lang) where active;

create table core.tree_questions (
  tree_id         uuid not null references core.trees(id) on delete cascade,
  position        smallint not null check (position between 1 and 10),
  question_id     integer not null references core.questions(id),
  correct_option  smallint not null check (correct_option between 0 and 3),
  primary key (tree_id, position)
);

-- one guess per (tree, guesser); score drives the branch/ornament position (10/10 = right under the star)
create table core.guesses (
  id            bigserial primary key,
  tree_id       uuid not null references core.trees(id) on delete cascade,
  guesser_id    bigint not null references core.users(id),
  display_name  text not null check (char_length(display_name) between 1 and 32),
  score         smallint not null check (score between 0 and 10),
  answers       jsonb not null,
  created_at    timestamptz not null default now(),
  unique (tree_id, guesser_id)
);
create index guesses_tree_score_idx on core.guesses(tree_id, score desc, created_at);

-- Wishes box: opens at opens_at (default 2027-01-01 00:00 Asia/Tashkent). Before that only hints are exposed.
create table core.letters (
  id          bigserial primary key,
  tree_id     uuid not null references core.trees(id) on delete cascade,
  author_id   bigint not null references core.users(id),
  body        text not null check (char_length(body) between 1 and 500),
  hint_letter char(1),
  opens_at    timestamptz not null default timestamptz '2027-01-01 00:00:00+05',
  created_at  timestamptz not null default now()
);
create index letters_tree_idx on core.letters(tree_id, created_at);

create table core.groups (
  chat_id     bigint primary key,
  title       text,
  added_by    bigint references core.users(id),
  created_at  timestamptz not null default now()
);

-- Secret Santa (X10)
create table core.santa_rooms (
  id            uuid primary key default gen_random_uuid(),
  chat_id       bigint not null references core.groups(chat_id),
  organizer_id  bigint not null references core.users(id),
  budget_note   text,
  state         text not null default 'open' check (state in ('open','drawn','closed')),
  created_at    timestamptz not null default now()
);
create table core.santa_members (
  room_id    uuid not null references core.santa_rooms(id) on delete cascade,
  user_id    bigint not null references core.users(id),
  target_id  bigint references core.users(id),
  primary key (room_id, user_id),
  check (target_id is distinct from user_id)
);

create table core.outbox (
  id            bigserial primary key,
  topic         text not null,
  payload       jsonb not null,
  created_at    timestamptz not null default now(),
  processed_at  timestamptz
);
create index core_outbox_pending_idx on core.outbox(id) where processed_at is null;
