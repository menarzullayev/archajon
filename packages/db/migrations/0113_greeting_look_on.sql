-- ARCHA.64 look step: ON again, now that the look pictures are the approved festive tree art (services/bot/assets/greeting-looks).
-- 0094 set it OFF; this is the owner's go-ahead after the pictures were reviewed.
update core.feature_flags set enabled = true where key = 'greeting_look';
