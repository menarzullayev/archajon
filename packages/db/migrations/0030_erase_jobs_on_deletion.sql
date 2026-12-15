-- 0030 FLOWS-3: an erased person's AI jobs. Before this, core.declare_age(under13) wiped core at once but the jobs share only followed through the outbox,
-- so the worker could still run the child's queued job in between (the provider got the prompt) and jobs.jobs.result kept the generated text.
--   jobs.erase_user_jobs(user, permanent)  stops queued/running jobs (state 'failed', error 'erased': no job.finished event, so nothing is refunded or announced),
--                                          nulls params + result of every job of the user; permanent=true also writes jobs.erased_users
--   jobs.claim                             never hands out a job of a user in jobs.erased_users (a job that appears after the erasure is never run either)
--   jobs.erase_user_files                  (the outbox step for every deletion) now also calls erase_user_jobs(user, false)
--   core.declare_age                       under13 calls erase_user_jobs(user, true) in the SAME transaction: no window between the wipe and the jobs
--   jobs.enqueue                           accepts the languages kk and tg (the API, worker and ledger lists were widened with it; the DB regexes already allowed 2-3 letters)
-- Only under-13 is permanent: an ordinary deletion lets the same Telegram id come back later, a child cannot.
create table jobs.erased_users (
  user_id  bigint primary key,
  erased_at timestamptz not null default now()
);

create function jobs.erase_user_jobs(p_user bigint, p_permanent boolean default false) returns integer language plpgsql as $$
declare n integer;
begin
  if p_permanent then insert into jobs.erased_users(user_id) values (p_user) on conflict do nothing; end if;
  update jobs.jobs set state = 'failed', error = 'erased', locked_by = null, locked_at = null, finished_at = coalesce(finished_at, now())
   where user_id = p_user and state in ('queued', 'running');
  get diagnostics n = row_count;
  update jobs.jobs set params = '{}'::jsonb, result = null where user_id = p_user and (params <> '{}'::jsonb or result is not null);
  return n;
end $$;
revoke all on function jobs.erase_user_jobs(bigint, boolean) from public;
grant execute on function jobs.erase_user_jobs(bigint, boolean) to archajon_jobs;

create or replace function jobs.claim(p_worker text, p_n integer, p_lock_seconds integer default 600)
returns setof jobs.jobs language sql as $$
  with c as (
    select id from jobs.jobs j0
    where ((state = 'queued' and run_after <= now())
        or (state = 'running' and locked_at < now() - make_interval(secs => p_lock_seconds)))
      and not exists (select 1 from jobs.erased_users e where e.user_id = j0.user_id)
    order by run_after
    limit p_n
    for update skip locked
  )
  update jobs.jobs j
     set state = 'running', attempts = j.attempts + 1, locked_by = p_worker, locked_at = now()
    from c where j.id = c.id
  returning j.*;
$$;

create or replace function jobs.erase_user_files(p_user bigint) returns integer language plpgsql as $$
declare n integer;
begin
  update jobs.job_assets a set expires_at = now() from jobs.jobs j where j.id = a.job_id and j.user_id = p_user and a.deleted_at is null;
  get diagnostics n = row_count;
  update jobs.job_inputs i set expires_at = least(i.expires_at, now()) from jobs.jobs j where j.id = i.job_id and j.user_id = p_user and i.deleted_at is null;
  perform jobs.erase_user_jobs(p_user, false);
  return n;
end $$;

create or replace function core.declare_age(p_user bigint, p_band text) returns text
language plpgsql security definer set search_path = pg_catalog, core as $$
declare v_band text; v_deleted timestamptz;
begin
  if p_band not in ('under13','13_15','16_17','18plus') then raise exception 'AJ_BAD_KIND' using errcode = 'AJ011'; end if;
  select age_band, deleted_at into v_band, v_deleted from core.users where id = p_user for update;
  if not found or (v_deleted is not null and v_band is null) then raise exception 'AJ_NOT_FOUND' using errcode = 'AJ011'; end if;
  if v_band is not null then return case when v_band = p_band then 'same' else 'locked' end; end if;
  if p_band <> 'under13' then
    update core.users set age_band = p_band, age_confirmed_at = now() where id = p_user;
    insert into core.audit_log(actor_id, action, target_kind, target_id) values (p_user, 'age.declared', 'user', p_user::text);
    return 'ok';
  end if;
  if not exists (select 1 from core.deletion_requests where user_id = p_user and status in ('grace','processing')) then
    perform core.request_deletion(p_user);
  end if;
  perform core.process_deletion(p_user, true);                 -- trees, letters, settings, names, region... (same path as account deletion)
  perform jobs.erase_user_jobs(p_user, true);                  -- FLOWS-3: queued/running AI jobs stop now, their prompt and result are gone, the worker never claims this id again
  delete from core.user_consents where user_id = p_user;       -- append-only for the API role; this definer function is the one exception
  update core.users set age_band = 'under13', age_confirmed_at = now(), language_code = 'uz', sessions_revoked_at = now() where id = p_user;
  insert into core.audit_log(actor_id, action, target_kind, target_id) values (null, 'age.blocked_under13', 'user', p_user::text);
  return 'blocked';
end $$;

-- kk + tg: the same function as 0022, only the language list is wider (grants are kept by create or replace)
create or replace function jobs.enqueue(p_user bigint, p_kind text, p_params jsonb, p_idempotency_key text, p_spend_key text default null, p_id uuid default gen_random_uuid())
returns table(job_id uuid, created boolean)
language plpgsql security definer set search_path = pg_catalog, jobs as $$
declare
  v_allowed text[];
  v_key text;
  v_old jobs.jobs%rowtype;
  v_id uuid;
begin
  if p_user is null or p_user <= 0 then raise exception 'AJ_BAD_JOB: user' using errcode = 'AJ020'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception 'AJ_BAD_JOB: idempotency key' using errcode = 'AJ020'; end if;
  if p_params is null or jsonb_typeof(p_params) <> 'object' or octet_length(p_params::text) > 4096 then raise exception 'AJ_BAD_JOB: params' using errcode = 'AJ020'; end if;
  v_allowed := case p_kind
    when 'poem' then array['prompt','language']
    when 'ai_image' then array['prompt','inputPath']
    when 'ai_video' then array['prompt','inputPath']
    when 'greeting_video' then array['name','recipientKind','language']
    else null end;
  if v_allowed is null then raise exception 'AJ_BAD_JOB: kind' using errcode = 'AJ020'; end if;
  for v_key in select jsonb_object_keys(p_params) loop
    if not v_key = any(v_allowed) then raise exception 'AJ_BAD_JOB: unknown param %', v_key using errcode = 'AJ020'; end if;
  end loop;
  -- the worker parses the params again with zod before it runs the job (services/worker/src/params.ts); this is the gate at the door
  if p_kind in ('poem','ai_image','ai_video') and (coalesce(jsonb_typeof(p_params->'prompt'), '') <> 'string' or char_length(btrim(p_params->>'prompt')) not between 1 and 500) then raise exception 'AJ_BAD_JOB: prompt' using errcode = 'AJ020'; end if;
  if p_kind in ('poem','greeting_video') and (p_params->>'language' is null or p_params->>'language' not in ('uz','ru','en','kk','tg')) then raise exception 'AJ_BAD_JOB: language' using errcode = 'AJ020'; end if;
  if p_kind = 'greeting_video' and (coalesce(jsonb_typeof(p_params->'name'), '') <> 'string' or char_length(btrim(p_params->>'name')) not between 1 and 32
        or p_params->>'recipientKind' is null or p_params->>'recipientKind' not in ('friend','family','colleague','teacher')) then raise exception 'AJ_BAD_JOB: greeting' using errcode = 'AJ020'; end if;
  if p_params ? 'inputPath' and (coalesce(jsonb_typeof(p_params->'inputPath'), '') <> 'string' or char_length(p_params->>'inputPath') not between 1 and 260) then raise exception 'AJ_BAD_JOB: inputPath' using errcode = 'AJ020'; end if;

  insert into jobs.jobs(id, user_id, kind, params, idempotency_key, spend_key)
    values (coalesce(p_id, gen_random_uuid()), p_user, p_kind, p_params, p_idempotency_key, p_spend_key)
    on conflict (idempotency_key) do nothing returning id into v_id;
  if v_id is not null then
    return query select v_id, true;
    return;
  end if;
  -- the same key again: the same job, never a second one; another user or kind under the same key is a bug in the caller
  select * into v_old from jobs.jobs where idempotency_key = p_idempotency_key;
  if v_old.user_id <> p_user or v_old.kind <> p_kind then raise exception 'AJ_JOB_KEY_REUSED' using errcode = 'AJ020'; end if;
  return query select v_old.id, false;
end $$;

-- API-GAPS #16: the owner's job list and the file of a finished job. The API role still has no privilege on any jobs table: it sees only what these two
-- functions return, and a job of another person (or of an erased one) answers like a missing one.
create function jobs.job_file(p_user bigint, p_id uuid) returns table(path text)
language sql stable security definer set search_path = pg_catalog, jobs as $$
  select j.result->>'file' from jobs.jobs j
   where j.id = p_id and j.user_id = p_user and j.state = 'done' and j.result ? 'file'
     and not exists (select 1 from jobs.erased_users e where e.user_id = j.user_id);
$$;
revoke all on function jobs.job_file(bigint, uuid) from public;
grant execute on function jobs.job_file(bigint, uuid) to archajon_core;

-- newest first; p_after is the id of the last job of the previous page (keyset on (created_at, id): stable while new jobs arrive); one more row than asked tells the caller there is a next page
create function jobs.job_list(p_user bigint, p_limit integer, p_after uuid default null)
returns table(job_id uuid, kind text, state text, created_at timestamptz, finished_at timestamptz, has_file boolean, refunded boolean)
language sql stable security definer set search_path = pg_catalog, jobs as $$
  select j.id, j.kind, j.state, j.created_at, j.finished_at, (j.state = 'done' and j.result ? 'file'), (j.state = 'failed' and j.spend_key is not null and j.error is distinct from 'erased')
    from jobs.jobs j
   where j.user_id = p_user
     and (p_after is null or (j.created_at, j.id) < (select a.created_at, a.id from jobs.jobs a where a.id = p_after and a.user_id = p_user))
   order by j.created_at desc, j.id desc
   limit least(greatest(p_limit, 1), 51);
$$;
revoke all on function jobs.job_list(bigint, integer, uuid) from public;
grant execute on function jobs.job_list(bigint, integer, uuid) to archajon_core;
