-- ARCHA.64 look step: OFF again while the look pictures are reviewed (0113 turned it on). The owner turns it on again with a later migration once the pictures are approved.
update core.feature_flags set enabled = false where key = 'greeting_look';
