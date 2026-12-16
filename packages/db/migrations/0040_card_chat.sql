-- 0040 ARCHA.61: the greeting card made inside the bot chat.
-- (1) three job kinds (card_image, card_video, card_wish); (2) jobs.enqueue knows them (and checks their params at the door);
-- (3) jobs.job_status returns the text of a finished card_wish; (4) prices: a premium design costs Stars once, an AI wish and an animation cost points.

-- ===== 1. job kinds =====
alter table jobs.jobs drop constraint jobs_kind_check;
alter table jobs.jobs add constraint jobs_kind_check check (kind in ('ai_image','ai_video','greeting_video','poem','card_image','card_video','card_wish'));

-- ===== 2. jobs.enqueue: the same function as 0030 plus the three card kinds =====
create or replace function jobs.enqueue(p_user bigint, p_kind text, p_params jsonb, p_idempotency_key text, p_spend_key text default null, p_id uuid default gen_random_uuid())
returns table(job_id uuid, created boolean)
language plpgsql security definer set search_path = pg_catalog, jobs as $$
declare
  v_allowed text[];
  v_key text;
  v_old jobs.jobs%rowtype;
  v_id uuid;
  v_langs constant text[] := array['uz','ru','en','kk','tg','tr','ar'];
  v_kinds constant text[] := array['friend','mother','father','teacher','colleague','beloved','family'];
begin
  if p_user is null or p_user <= 0 then raise exception 'AJ_BAD_JOB: user' using errcode = 'AJ020'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception 'AJ_BAD_JOB: idempotency key' using errcode = 'AJ020'; end if;
  if p_params is null or jsonb_typeof(p_params) <> 'object' or octet_length(p_params::text) > 4096 then raise exception 'AJ_BAD_JOB: params' using errcode = 'AJ020'; end if;
  v_allowed := case p_kind
    when 'poem' then array['prompt','language']
    when 'ai_image' then array['prompt','inputPath']
    when 'ai_video' then array['prompt','inputPath']
    when 'greeting_video' then array['name','recipientKind','language']
    when 'card_image' then array['name','recipientKind','language','design','style','wish','mark']
    when 'card_video' then array['name','recipientKind','language','design','style','wish','mark']
    when 'card_wish' then array['recipientKind','language']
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
  if p_kind in ('card_image','card_video','card_wish') then
    if coalesce(jsonb_typeof(p_params->'language'), '') <> 'string' or not (p_params->>'language' = any (v_langs)) then raise exception 'AJ_BAD_JOB: language' using errcode = 'AJ020'; end if;
    if coalesce(jsonb_typeof(p_params->'recipientKind'), '') <> 'string' or not (p_params->>'recipientKind' = any (v_kinds)) then raise exception 'AJ_BAD_JOB: recipientKind' using errcode = 'AJ020'; end if;
  end if;
  if p_kind in ('card_image','card_video') then
    if coalesce(jsonb_typeof(p_params->'name'), '') <> 'string' or char_length(btrim(p_params->>'name')) not between 1 and 32 then raise exception 'AJ_BAD_JOB: name' using errcode = 'AJ020'; end if;
    if coalesce(jsonb_typeof(p_params->'design'), '') <> 'string' or p_params->>'design' not in ('classic','night','snowfall','lights','gifts','registan','gold','atlas') then raise exception 'AJ_BAD_JOB: design' using errcode = 'AJ020'; end if;
    if coalesce(jsonb_typeof(p_params->'style'), '') <> 'string' or p_params->>'style' not in ('classic','script','bold') then raise exception 'AJ_BAD_JOB: style' using errcode = 'AJ020'; end if;
    if coalesce(jsonb_typeof(p_params->'wish'), '') <> 'string' or char_length(btrim(p_params->>'wish')) not between 1 and 300 then raise exception 'AJ_BAD_JOB: wish' using errcode = 'AJ020'; end if;
    if coalesce(jsonb_typeof(p_params->'mark'), '') <> 'boolean' then raise exception 'AJ_BAD_JOB: mark' using errcode = 'AJ020'; end if;
  end if;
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

-- ===== 3. job_status: the text of a finished AI wish is shown like a poem's =====
create or replace function jobs.job_status(p_user bigint, p_id uuid)
returns table(job_id uuid, kind text, state text, created_at timestamptz, finished_at timestamptz, result_text text, has_file boolean, refunded boolean)
language sql stable security definer set search_path = pg_catalog, jobs as $$
  select j.id, j.kind, j.state, j.created_at, j.finished_at,
         case when j.kind in ('poem', 'card_wish') and j.state = 'done' then j.result->>'text' end,
         (j.state = 'done' and j.result ? 'file'),
         (j.state = 'failed' and j.spend_key is not null)
  from jobs.jobs j where j.id = p_id and j.user_id = p_user;
$$;

-- ===== 4. prices (mirror packages/shared/src/prices.ts; PRICES_VERSION 2026-12-16.2) =====
alter table ledger.price_catalog drop constraint price_catalog_kind_check;
alter table ledger.price_catalog drop constraint price_catalog_check1;   -- the shape rule (price_catalog_check is the valid_to rule: kept)
alter table ledger.price_catalog add constraint price_catalog_kind_check check (kind in ('points_pack','point_cost','subscription','design_unlock'));
alter table ledger.price_catalog add constraint price_catalog_shape check (
     (kind = 'points_pack' and points is not null and stars is not null)
  or (kind = 'point_cost' and points is not null and stars is null)
  or (kind in ('subscription', 'design_unlock') and points is null and stars is not null));
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values
  ('card_ai_wish', 'point_cost', 1, null, '2026-12-16+05'),
  ('card_video', 'point_cost', 2, null, '2026-12-16+05'),
  ('card_design_gold', 'design_unlock', null, 15, '2026-12-16+05'),
  ('card_design_atlas', 'design_unlock', null, 15, '2026-12-16+05');
