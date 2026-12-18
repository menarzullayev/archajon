-- Onboarding v2 (owner decisions Q-M1, Q-M2, 2026-12-18): the bot and the Mini App share ONE language, kept on the account.
-- language_chosen = somebody made an explicit choice for this person (the person in the bot, in the Mini App, or the bot on their behalf);
-- false = still the default (uz), so the Mini App may use the Telegram language and the bot may offer what it knows.
alter table core.users add column language_chosen boolean not null default false;
-- every account that exists keeps its language exactly as it is now: it counts as chosen
update core.users set language_chosen = true;
