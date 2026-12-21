-- 0100: playful questions (idea 24, owner decision 2026-12-21): a bank of third-person questions about the tree's owner ("{name} ..."),
-- one emoji per option. The API puts the owner's first name in place of {name}; the bank keeps the token.
alter table core.questions add column emojis jsonb
  check (emojis is null or (jsonb_typeof(emojis) = 'array' and jsonb_array_length(emojis) = 4));
comment on column core.questions.emojis is 'One emoji per option (playful bank), null for the other questions.';
alter table core.trees drop constraint trees_topic_check;
alter table core.trees add constraint trees_topic_check
  check (topic in ('friends','sweetheart','family','colleagues','classmates','sport','followers','students','neighbours','playful','mixed','own','team'));
