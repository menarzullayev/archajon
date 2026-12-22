-- Idea 34: a friend's second attempt on a tree unlocks after they invite RETRY_INVITES people who really played (answered a
-- guess or made a tree). The second attempt does not add a row: it updates the person's one guess (the better score is kept) and
-- sets this flag, so the flag allows exactly one retry per tree. Additive: one column with a default.

alter table core.guesses add column if not exists retried boolean not null default false;
