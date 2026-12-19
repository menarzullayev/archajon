-- 0051: new tree topics (owner decision 25, 2026-12-19): followers, students, neighbours have question banks of their own
-- (packages/content); mixed takes questions from every built-in topic; own means the person writes the ten questions.
alter table core.trees drop constraint trees_topic_check;
alter table core.trees add constraint trees_topic_check
  check (topic in ('friends','sweetheart','family','colleagues','classmates','sport','followers','students','neighbours','mixed','own','team'));
