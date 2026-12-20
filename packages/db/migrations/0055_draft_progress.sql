-- 0055: how far a person got with the tree they are creating (owner decision 56, 2026-12-20). Additive.
-- The draft itself lives only in the Mini App (localStorage); the bot's /start must say "yana k ta savol qoldi", so the Mini App reports ONE number:
-- how many of the 10 questions are answered (PUT /v1/me/draft-progress, debounced). Nothing else about the draft (topic, questions, answers) leaves the phone.
-- NULL = nothing reported. The API clears it when the tree is created, and the bot only trusts it while it is fresh (30 days).
-- Grants come from the default privileges of 0010 (select, insert, update, delete on core tables); no new table, no new function.

alter table core.users
  add column draft_answered    smallint check (draft_answered between 0 and 10),
  add column draft_answered_at timestamptz;
