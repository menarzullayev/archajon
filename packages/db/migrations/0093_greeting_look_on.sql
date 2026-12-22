-- ARCHA.64 look step (PR 2 of 2): the greeting look step and the opened greeting's picture go live. The switch was seeded OFF by 0092.
-- Switching it off again is an admin flag change (system.flag_set greeting_look enabled=false): the step disappears, greetings use the default look.
update core.feature_flags set enabled = true where key = 'greeting_look';
