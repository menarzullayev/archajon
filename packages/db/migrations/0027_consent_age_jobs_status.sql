-- 0027 ARCHA.32 (consent + age gate) and ARCHA.28 (job status for the owner): three functions, no new table.
-- core.user_consents (0006/0011) and core.users.age_band (0011) already exist; the API had no way to write or read them.

-- ===== consent: append-only log, one new row only when the decision CHANGES =====
-- p_kind terms|privacy|marketing; the row keeps the exact version the person saw and, when a legal document of that kind is published, its id.
-- Same (kind, version, granted) as the latest row = the same answer again: nothing is written (created=false). Revoking = granted=false.
create function core.record_consent(p_user bigint, p_kind text, p_version text, p_granted boolean, p_source text, p_lang text)
returns table(consent_id bigint, created boolean)
language plpgsql set search_path = pg_catalog, core as $$
declare v_old core.user_consents%rowtype; v_id bigint;
begin
  if p_kind not in ('terms','privacy','marketing') then raise exception 'AJ_BAD_KIND' using errcode = 'AJ011'; end if;
  perform pg_advisory_xact_lock(hashtext('consent:' || p_user::text || ':' || p_kind));   -- two parallel taps cannot both write
  select * into v_old from core.user_consents where user_id = p_user and kind = p_kind order by id desc limit 1;
  if found and v_old.version = p_version and v_old.granted = p_granted then
    return query select v_old.id, false;
    return;
  end if;
  insert into core.user_consents(user_id, kind, version, granted, source, document_id)
    values (p_user, p_kind, p_version, p_granted, p_source,
            case when p_kind in ('terms','privacy') then core.current_document(p_kind, p_lang) end)
    returning id into v_id;
  return query select v_id, true;
end $$;

-- ===== age gate =====
-- Returns 'ok' (band stored), 'same' (the same band again), 'locked' (a DIFFERENT band was declared earlier: only support may change it, so a
-- person cannot try bands until one passes) or 'blocked' (under13).
-- under13 stores nothing identifying: consents, tree, letters, settings, names go; the row keeps only the Telegram id with
-- age_band = 'under13' so the same person cannot come back through POST /v1/auth (the API refuses it) and sessions issued so far die.
-- referrer_id stays: it is immutable by trigger and is the INVITER's id, not data about the child.
-- Ledger rows stay (financial records, id only) and the other schemas anonymise through the user.deleted.v1 event, as for any deletion.
create function core.declare_age(p_user bigint, p_band text) returns text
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
  delete from core.user_consents where user_id = p_user;       -- append-only for the API role; this definer function is the one exception
  update core.users set age_band = 'under13', age_confirmed_at = now(), language_code = 'uz', sessions_revoked_at = now() where id = p_user;
  insert into core.audit_log(actor_id, action, target_kind, target_id) values (null, 'age.blocked_under13', 'user', p_user::text);
  return 'blocked';
end $$;
revoke all on function core.declare_age(bigint, text) from public;
grant execute on function core.declare_age(bigint, text) to archajon_core;

-- ===== the owner reads ONE of their own jobs =====
-- The API role has no privilege on jobs tables, so the ownership check lives in the function: another user's id answers like a missing one.
-- Only what the client may see is returned: no params, no file path, no error text, no cost.
create function jobs.job_status(p_user bigint, p_id uuid)
returns table(job_id uuid, kind text, state text, created_at timestamptz, finished_at timestamptz, result_text text, has_file boolean, refunded boolean)
language sql stable security definer set search_path = pg_catalog, jobs as $$
  select j.id, j.kind, j.state, j.created_at, j.finished_at,
         case when j.kind = 'poem' and j.state = 'done' then j.result->>'text' end,
         (j.state = 'done' and j.result ? 'file'),
         (j.state = 'failed' and j.spend_key is not null)
  from jobs.jobs j where j.id = p_id and j.user_id = p_user;
$$;
revoke all on function jobs.job_status(bigint, uuid) from public;
grant execute on function jobs.job_status(bigint, uuid) to archajon_core;
