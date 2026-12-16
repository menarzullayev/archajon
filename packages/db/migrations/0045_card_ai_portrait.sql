-- 0045 ARCHA.64 K7: the AI portrait from a selfie in the card chat. Job kind card_portrait (same params as ai_image: prompt + inputPath; the card_ prefix keeps the "order ready" push away,
-- the bot answers in the chat) and the small Stars pack for it (25 Stars -> 6 points, the price of ai_image).

alter table jobs.jobs drop constraint jobs_kind_check;
alter table jobs.jobs add constraint jobs_kind_check check (kind in ('ai_image','ai_video','greeting_video','poem','card_image','card_video','card_wish','card_fonts','card_preview','card_portrait'));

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
    when 'card_image' then array['name','recipientKind','language','design','style','wish','mark','signature']
    when 'card_video' then array['name','recipientKind','language','design','style','wish','mark','signature']
    when 'card_portrait' then array['prompt','inputPath']
    when 'card_preview' then array['name','recipientKind','language','design','style','wish','mark','signature']
    when 'card_wish' then array['recipientKind','language']
    when 'card_fonts' then array['name','language','design']
    else null end;
  if v_allowed is null then raise exception 'AJ_BAD_JOB: kind' using errcode = 'AJ020'; end if;
  for v_key in select jsonb_object_keys(p_params) loop
    if not v_key = any(v_allowed) then raise exception 'AJ_BAD_JOB: unknown param %', v_key using errcode = 'AJ020'; end if;
  end loop;
  -- the worker parses the params again with zod before it runs the job (services/worker/src/params.ts); this is the gate at the door
  if p_kind in ('poem','ai_image','ai_video','card_portrait') and (coalesce(jsonb_typeof(p_params->'prompt'), '') <> 'string' or char_length(btrim(p_params->>'prompt')) not between 1 and 500) then raise exception 'AJ_BAD_JOB: prompt' using errcode = 'AJ020'; end if;
  if p_kind in ('poem','greeting_video') and (p_params->>'language' is null or p_params->>'language' not in ('uz','ru','en','kk','tg')) then raise exception 'AJ_BAD_JOB: language' using errcode = 'AJ020'; end if;
  if p_kind = 'greeting_video' and (coalesce(jsonb_typeof(p_params->'name'), '') <> 'string' or char_length(btrim(p_params->>'name')) not between 1 and 32
        or p_params->>'recipientKind' is null or p_params->>'recipientKind' not in ('friend','family','colleague','teacher')) then raise exception 'AJ_BAD_JOB: greeting' using errcode = 'AJ020'; end if;
  if p_kind in ('card_image','card_video','card_preview','card_wish','card_fonts') then
    if coalesce(jsonb_typeof(p_params->'language'), '') <> 'string' or not (p_params->>'language' = any (v_langs)) then raise exception 'AJ_BAD_JOB: language' using errcode = 'AJ020'; end if;
    if p_kind <> 'card_fonts' and (coalesce(jsonb_typeof(p_params->'recipientKind'), '') <> 'string' or not (p_params->>'recipientKind' = any (v_kinds))) then raise exception 'AJ_BAD_JOB: recipientKind' using errcode = 'AJ020'; end if;
  end if;
  if p_kind in ('card_image','card_video','card_preview','card_fonts') then
    if coalesce(jsonb_typeof(p_params->'name'), '') <> 'string' or char_length(btrim(p_params->>'name')) not between 1 and 32 then raise exception 'AJ_BAD_JOB: name' using errcode = 'AJ020'; end if;
    if coalesce(jsonb_typeof(p_params->'design'), '') <> 'string' or p_params->>'design' not in ('classic','night','snowfall','lights','gifts','registan','gold','atlas','diamond','neon','aurora','suzani') then raise exception 'AJ_BAD_JOB: design' using errcode = 'AJ020'; end if;
    if p_kind <> 'card_fonts' and (coalesce(jsonb_typeof(p_params->'style'), '') <> 'string' or p_params->>'style' not in ('classic','script','bold')) then raise exception 'AJ_BAD_JOB: style' using errcode = 'AJ020'; end if;
    if p_kind <> 'card_fonts' and (coalesce(jsonb_typeof(p_params->'wish'), '') <> 'string' or char_length(btrim(p_params->>'wish')) not between 1 and 300) then raise exception 'AJ_BAD_JOB: wish' using errcode = 'AJ020'; end if;
    if p_kind <> 'card_fonts' and coalesce(jsonb_typeof(p_params->'mark'), '') <> 'boolean' then raise exception 'AJ_BAD_JOB: mark' using errcode = 'AJ020'; end if;
    if p_params ? 'signature' and jsonb_typeof(p_params->'signature') <> 'null' and (jsonb_typeof(p_params->'signature') <> 'string' or char_length(btrim(p_params->>'signature')) not between 1 and 63) then raise exception 'AJ_BAD_JOB: signature' using errcode = 'AJ020'; end if;
  end if;
  if p_kind = 'card_portrait' and coalesce(jsonb_typeof(p_params->'inputPath'), '') <> 'string' then raise exception 'AJ_BAD_JOB: inputPath' using errcode = 'AJ020'; end if;   -- a portrait is made from a selfie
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

-- prices (mirror packages/shared/src/prices.ts ACTION_PACKS; PRICES_VERSION 2026-12-16.7)
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values ('ai_portrait_pack', 'points_pack', 6, 25, now());
