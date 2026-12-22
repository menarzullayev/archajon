-- ARCHA.64 look step: ON again, now that the owner has approved the festive look pictures (services/bot/assets/greeting-looks).
-- 0114 set it OFF while they were reviewed.
update core.feature_flags set enabled = true where key = 'greeting_look';
