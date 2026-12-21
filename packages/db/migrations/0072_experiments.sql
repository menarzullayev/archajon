-- 0072 A/B experiments (B4 item 3): an experiment is active, has 2+ variants (core.experiments, 0007); each person gets one
-- variant, sticky, chosen by a hash of (key, person) so it needs no randomness and survives restarts.

-- the variant of a person in an active experiment (assigned once, then stored); null when the experiment is off or unknown
create function core.experiment_variant(p_key text, p_user bigint) returns text
language plpgsql as $$
declare v_variants jsonb; v_active boolean; v_variant text;
begin
  select variants, active into v_variants, v_active from core.experiments where key = p_key;
  if not found or not v_active then return null; end if;
  select variant into v_variant from core.experiment_assignments where user_id = p_user and experiment = p_key;
  if v_variant is not null then return v_variant; end if;
  v_variant := v_variants ->> (abs(hashtext(p_key || ':' || p_user::text)) % jsonb_array_length(v_variants));
  insert into core.experiment_assignments(user_id, experiment, variant) values (p_user, p_key, v_variant)
    on conflict (user_id, experiment) do nothing;
  -- a concurrent call may have stored another row first: read the stored one
  select variant into v_variant from core.experiment_assignments where user_id = p_user and experiment = p_key;
  return v_variant;
end $$;

-- the experiment this migration ships: which label the Mini App puts on the main share button (decision 2026-12-21, owner review tomorrow)
insert into core.experiments(key, variants, active, started_at)
values ('home_share_label', '["share", "short"]', true, now())
on conflict (key) do nothing;
