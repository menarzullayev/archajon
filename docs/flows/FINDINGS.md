# Cross-service flow findings

Found by `tests/flows` (real ledger + API + worker on one embedded Postgres). Service code was NOT changed by that package.
Each finding has a test in `tests/flows/test/flow7-known-findings.test.ts`: a fixed one is an ordinary test, an open one is skipped by default (`FLOWS_KNOWN=1 pnpm --filter @archajon/flows test` runs it and it fails until fixed).

| id | severity | summary | status |
|---|---|---|---|
| FLOWS-1 | medium (product) | No code ever awards an achievement, so `core.user_achievements` stays empty and the worker's `ledger.pay_rewards` pays nothing. A friend's guess earns the owner no points either: the only way points are earned is the referral (+1 per new friend who arrives through the shared tree link). | **fixed** (`feat/achievements-source-tracking`, migration 0031, owner option A): achievements are granted by name from the outbox events by the worker, paid through `ledger.pay_rewards`; definitions in docs/api/STATUS.md (point 3); `streak_7` and `midnight_open` stay ungranted; test in flow7 is an ordinary test now |
| FLOWS-2 | medium (compliance) | Consent (terms + privacy) and the age gate are not enforced by the API: a freshly signed-up user with no consent and no age can create a tree, guess, buy and spend. The gate exists only in the Mini App. | **fixed** (`feat/api-compliance-rewards`): `/v1/*` middleware answers `CONSENT_REQUIRED` / `AGE_REQUIRED` / `AGE_RESTRICTED`; test in flow7 is an ordinary test now |
| FLOWS-3 | medium (privacy) | Under-13 wipe vs. queued jobs: `core.declare_age` wipes core at once but the jobs/bot/ledger share goes through the outbox, so the worker can still run the child's queued job in between. The provider receives the prompt and `jobs.jobs.result` keeps the generated text; `jobs.erase_user_files` blanks `params` but not `result`. | **fixed** (migration 0030): `core.declare_age(under13)` stops the child's jobs in the same transaction, empties `params` and `result`, `jobs.claim` skips erased users |

## FLOWS-1 detail
- `grep user_achievements` in `services/` finds nothing that inserts; only the seed in migration 0007 and the test SQL do.
- The payout path itself (`core.pending_rewards` -> `/v1/entries` -> `core.mark_reward_paid`) works and is proved exactly-once in `flow1-signup-guess.test.ts` by inserting an achievement row by hand.
- Fixed as the worker's outbox handler for `tree.created.v1` / `guess.submitted.v1` calling `core.grant_achievements` (idempotent, once per user and code, at most 7 points in a lifetime).

## FLOWS-2 detail
- `POST /v1/trees` answers 201 for a user whose `GET /v1/me/consents` says `accepted:false, age.allowed:false`.
- One obvious place to fix: the `/v1/*` middleware in `services/api/src/app.ts` (not a one-line change, and other sessions edit `services/api`, so it is NOT done here). Needs the owner to say which routes stay open (consent, age, deletion, export, moderation appeal).

## FLOWS-3 detail
- Order observed: `PUT /v1/me/age under13` -> `worker.runJobs()` -> job `done` with the prompt's text in `result`; then the outbox -> `jobs.erase_user_files` -> `params = {}` but `result` unchanged.
- Fix options: the job claim skips users whose `core` row is deleted (needs a jobs-side marker), and `jobs.erase_user_files` clears `result`.

## Observations that are NOT bugs (checked, behave as designed)
- A poem job is free (no spend); only `ai_image`, `ai_video`, `greeting_video` charge.
- Points bought stay in the ledger after an under-13 wipe (the privacy note says financial records are retained).
- A retried job request with the same key but different params returns the first job (idempotency is by key).
