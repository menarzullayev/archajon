-- Decision 94: which AI kinds the worker can serve right now. The worker writes one row per kind at start-up, from its own provider keys
-- (services/worker/src/kind-availability.ts). A kind with no row is NOT available, so the API refuses it before anything is charged.
-- Adding a key later turns the kind on at the next worker start, with no code change.

create table jobs.kind_availability (
  kind        text primary key check (kind in ('poem', 'ai_image', 'ai_video', 'greeting_video')),
  available   boolean not null,
  reported_at timestamptz not null default now()
);

create function jobs.kinds_available()
returns table(kind text, available boolean)
language sql stable security definer set search_path = pg_catalog, jobs as $$
  select k.kind, k.available from jobs.kind_availability k
$$;

-- the worker (jobs role) writes its report; the API (core role) only reads it through the function, never the table
grant select, insert, update on jobs.kind_availability to archajon_jobs;
revoke all on function jobs.kinds_available() from public;
grant execute on function jobs.kinds_available() to archajon_core;
