-- 0053: "my photo is not shown on other people's trees" (owner decision 54, 2026-12-20).
-- One additive privacy flag on the person's settings; off = the Telegram photo is the ball's face (decision 32 stays the default).
-- The API reads it for every guess of that person: the tree view then reports no photo and the avatar route answers 404.
-- Grants come from the default privileges of 0010 (select, insert, update, delete on core tables); no new table, no new function.

alter table core.user_settings add column hide_photo boolean not null default false;
