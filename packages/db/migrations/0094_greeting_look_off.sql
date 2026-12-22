-- ARCHA.64 look step: the greeting look step goes OFF again. 0093 turned greeting_look on before the look pictures were festive tree art;
-- the step comes back only after the owner has seen the new pictures (a later migration or an admin flag change).
update core.feature_flags set enabled = false where key = 'greeting_look';
