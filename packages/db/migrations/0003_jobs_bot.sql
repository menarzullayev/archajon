-- jobs: owned by services/worker (AI image/video, Remotion greetings, poems). PostgreSQL-backed queue (SKIP LOCKED).
create schema if not exists jobs;

create table jobs.jobs (
  id               uuid primary key default gen_random_uuid(),
  user_id          bigint not null,
  kind             text not null check (kind in ('ai_image','ai_video','greeting_video','poem')),
  params           jsonb not null,
  state            text not null default 'queued' check (state in ('queued','running','done','failed')),
  attempts         integer not null default 0,
  max_attempts     integer not null default 3,
  run_after        timestamptz not null default now(),
  locked_by        text,
  locked_at        timestamptz,
  result           jsonb,
  error            text,
  cost_micro_usd   bigint not null default 0,      -- unit economics: provider cost per job
  idempotency_key  text not null unique,
  created_at       timestamptz not null default now(),
  finished_at      timestamptz
);
create index jobs_claim_idx on jobs.jobs(run_after) where state = 'queued';

-- Claim up to p_n jobs; a crashed worker's lock expires after p_lock_seconds.
create or replace function jobs.claim(p_worker text, p_n integer, p_lock_seconds integer default 600)
returns setof jobs.jobs language sql as $$
  with c as (
    select id from jobs.jobs
    where (state = 'queued' and run_after <= now())
       or (state = 'running' and locked_at < now() - make_interval(secs => p_lock_seconds))
    order by run_after
    limit p_n
    for update skip locked
  )
  update jobs.jobs j
     set state = 'running', attempts = j.attempts + 1, locked_by = p_worker, locked_at = now()
    from c where j.id = c.id
  returning j.*;
$$;

create table jobs.outbox (
  id            bigserial primary key,
  topic         text not null,
  payload       jsonb not null,
  created_at    timestamptz not null default now(),
  processed_at  timestamptz
);
create index jobs_outbox_pending_idx on jobs.outbox(id) where processed_at is null;

-- bot: owned by services/bot. Telegram redelivers updates; dedupe by update_id.
create schema if not exists bot;
create table bot.processed_updates (
  update_id    bigint primary key,
  received_at  timestamptz not null default now()
);
