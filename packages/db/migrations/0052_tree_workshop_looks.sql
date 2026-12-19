-- 0052: tree workshop looks (owner decisions 30, 31, 2026-12-20). People choose a look for their tree/app; some looks are paid.
-- The chosen selection is one jsonb column on the user (the API validates ownership and resolves fallbacks);
-- paid looks and the look_all bundle are rows of the ledger price catalogue (kind look: both points and Stars, like the task says);
-- points spends are booked under their own ledger reason spend_look.

alter table core.users add column look jsonb not null default '{}'::jsonb check (jsonb_typeof(look) = 'object');

alter table ledger.entries drop constraint entries_reason_check;
alter table ledger.entries add constraint entries_reason_check check (reason in
  ('referral','signup_bonus','purchase_pack','subscription_grant','spend_design','spend_video','spend_ai_image','spend_ai_video',
   'spend_retry','refund','admin_adjust','daily_marathon','promo_redeem','transfer_in','transfer_out','achievement','spend_letter_unlock',
   'daily_gift','daily_task','spend_pro','marathon_invites','spend_look'));

-- The kind list and the points/stars shapes grow (look has both); rebuild the constraints the way 0042 did.
do $$ declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'ledger.price_catalog'::regclass and contype = 'c' loop
    execute format('alter table ledger.price_catalog drop constraint %I', c);
  end loop;
end $$;
alter table ledger.price_catalog
  add constraint price_catalog_item_id_check check (item_id ~ '^[a-z0-9_]{2,40}$'),
  add constraint price_catalog_kind_check check (kind in ('points_pack','point_cost','subscription','design_unlock','letter_unlock','look')),
  add constraint price_catalog_points_check check (points > 0),
  add constraint price_catalog_stars_check check (stars > 0),
  add constraint price_catalog_valid_check check (valid_to is null or valid_to > valid_from),
  add constraint price_catalog_shape_check check ((kind in ('points_pack', 'look') and points is not null and stars is not null)
      or (kind = 'point_cost' and points is not null and stars is null)
      or (kind in ('subscription', 'design_unlock', 'letter_unlock') and points is null and stars is not null));

-- Mirrors packages/shared/src/prices.ts LOOK_PRICES: regular 25 Stars / 6 points, rare 50 Stars / 12 points, look_all 149 Stars / 36 points.
insert into ledger.price_catalog(item_id, kind, points, stars, valid_from) values
  ('look_theme_aurora','look',6,25,now()),
  ('look_theme_bento','look',6,25,now()),
  ('look_theme_clay','look',12,50,now()),
  ('look_theme_light','look',6,25,now()),
  ('look_sky_realistic','look',12,50,now()),
  ('look_sky_thin','look',6,25,now()),
  ('look_sky_backlight','look',6,25,now()),
  ('look_sky_none','look',6,25,now()),
  ('look_star_crystal','look',12,50,now()),
  ('look_star_beacon','look',6,25,now()),
  ('look_star_neon','look',12,50,now()),
  ('look_star_snowflake','look',6,25,now()),
  ('look_star_crescent','look',6,25,now()),
  ('look_icons_material','look',6,25,now()),
  ('look_icons_fluent','look',6,25,now()),
  ('look_icons_phosphor','look',6,25,now()),
  ('look_all','look',36,149,now());
