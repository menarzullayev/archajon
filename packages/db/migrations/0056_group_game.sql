-- 0056: the group game "Kim yaxshi biladi" (owner decision 81, 2026-12-20). Additive only.
-- (1) a new ledger reason `group_game` (free points for the top three of a finished game) with its own earn limit;
-- (2) the bot's game state in Postgres (the bot restarts on every deploy): games, players, rounds, guesses, rewards.
-- The only writer of points stays the ledger: bot.group_game_rewards is the bot's claim ("this person earned N for this game"), the API books it under the key `groupgame:<game>:<user>`.

-- ===== 1. ledger reason =====
alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image','spend_ai_video',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement','spend_letter_unlock',
   'daily_gift','daily_task','spend_pro','marathon_invites','spend_look','group_game'));
-- one person earns at most 5 points a day from group games (one reward a day, at most 5 points: the first place); the bot's own tables enforce "one reward a day" first
insert into ledger.earn_limits(reason, per_user_per_day, max_per_event) values ('group_game', 5, 5);

-- ===== 2. game state =====
create table bot.group_games (
  id               uuid primary key default gen_random_uuid(),
  chat_id          bigint not null,
  lang             text not null check (lang in ('uz','ru','en','kk','tg','tr','ar')),
  state            text not null default 'lobby' check (state in ('lobby','playing','finished','ended')),
  starter_id       bigint not null,
  round            smallint not null default 0 check (round between 0 and 5),
  rounds_total     smallint not null default 5 check (rounds_total between 1 and 5),
  phase            text check (phase in ('mark','guess','result')),
  phase_deadline   timestamptz,
  message_id       bigint,                       -- the lobby message
  final_message_id bigint,                       -- the ranking (or the "game ended" note)
  version          integer not null default 0,   -- bumped by every change the chat must see; the sweeper re-renders while rendered < version
  rendered         integer not null default 0,
  last_activity_at timestamptz not null default now(),   -- the last press by a person: 10 minutes without one ends the game
  rewarded         boolean not null default false,       -- this game was the one rewarded game of its group on reward_day
  reward_day       date,
  created_at       timestamptz not null default now(),
  finished_at      timestamptz,
  updated_at       timestamptz not null default now(),
  check (rewarded = (reward_day is not null))
);
-- one open game per group
create unique index group_games_one_open on bot.group_games(chat_id) where state in ('lobby','playing');
-- one rewarded game per group per UTC day (the same day the ledger's earn limit counts)
create unique index group_games_one_rewarded_a_day on bot.group_games(chat_id, reward_day) where rewarded;
create index group_games_due_idx on bot.group_games(state, phase_deadline) where state in ('lobby','playing');
create index group_games_finished_idx on bot.group_games(finished_at) where finished_at is not null;

create table bot.group_game_players (
  game_id   uuid not null references bot.group_games(id) on delete cascade,
  user_id   bigint not null,
  name      text not null check (char_length(name) between 1 and 40),
  score     smallint not null default 0 check (score >= 0),
  joined_at timestamptz not null default now(),
  primary key (game_id, user_id)
);

create table bot.group_game_rounds (
  game_id    uuid not null references bot.group_games(id) on delete cascade,
  no         smallint not null check (no between 1 and 5),
  about_user bigint not null,
  question   jsonb not null check (jsonb_typeof(question) = 'object'),   -- { body, options[4] } copied at the start: the game never depends on the bank again
  correct    smallint check (correct between 0 and 3),                   -- the secret mark; null until the chosen person marks (and after a skipped round)
  skipped    boolean not null default false,
  message_id bigint,
  primary key (game_id, no)
);

create table bot.group_game_guesses (
  game_id uuid not null,
  no      smallint not null,
  user_id bigint not null,
  option  smallint not null check (option between 0 and 3),
  at      timestamptz not null default now(),
  primary key (game_id, no, user_id),
  foreign key (game_id, no) references bot.group_game_rounds(game_id, no) on delete cascade
);

create table bot.group_game_rewards (
  game_id    uuid not null references bot.group_games(id) on delete cascade,
  user_id    bigint not null,
  day        date not null,
  place      smallint not null check (place between 1 and 3),
  points     smallint not null check (points between 1 and 5),
  status     text not null default 'pending' check (status in ('pending','paid','refused')),
  has_account boolean,
  attempts   integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (game_id, user_id),
  unique (user_id, day)                           -- one reward per person per day, whatever the group
);
create index group_game_rewards_pending_idx on bot.group_game_rewards(updated_at) where status = 'pending';

grant select, insert, update, delete on bot.group_games, bot.group_game_players, bot.group_game_rounds, bot.group_game_guesses, bot.group_game_rewards to archajon_bot;

-- ===== 3. erasure: the same function as 0013 plus the person's name in group games (their guesses go; the reward rows are the ledger's evidence and carry no name) =====
create or replace function bot.anonymize_user(p_user bigint) returns void language plpgsql as $$
begin
  delete from bot.user_state where user_id = p_user;
  update bot.support_messages m set body = '[deleted]', body_enc = null, key_id = null from bot.support_tickets t where t.id = m.ticket_id and t.user_id = p_user;
  delete from bot.broadcast_deliveries where user_id = p_user and status = 'pending';
  update bot.group_game_players set name = '[deleted]' where user_id = p_user;
  delete from bot.group_game_guesses where user_id = p_user;
end $$;
