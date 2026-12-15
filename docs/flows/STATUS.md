# Flow tests status

Package: `tests/flows` (`@archajon/flows`), part of the pnpm workspace and of the root `pnpm check`.
Run alone: `pnpm --filter @archajon/flows test` (about 15 s, one embedded Postgres, each service on its own DB role).

## What is real, what is faked
| real | faked |
|---|---|
| ledger Hono app + its SQL, API Hono app + its SQL, worker runner / outbox consumer / reward payer / alert client | Telegram Bot API, at its HTTP boundary only (`api.telegram.org` via `fetch`: createInvoiceLink, refundStarPayment, sendMessage) |
| HMAC between the services: signed by the real clients (`HttpLedgerClient`, `httpLedgerAdmin`, `httpLedgerRefund`, `httpLedgerCredit`), verified by the real ledger | AI providers (worker `Ports`: LLM, image, video) |
| migrations 0001-0027, roles `archajon_core/ledger/jobs/bot/analytics` | the bot service (its calls to the ledger are sent signed by the test); any other network call throws |

## Results
| flow | file | result |
|---|---|---|
| 1 signup -> consent+age -> tree -> friend guess -> points once -> leaderboard | flow1-signup-guess | PASSED (3 tests) |
| 2 Stars: invoice -> pre_checkout -> paid x N -> refund -> reversed, invariants | flow2-stars | PASSED (4 tests) |
| 3 AI job: spend -> enqueue -> worker -> owner-only result; failed job refunds | flow3-ai-job | PASSED (4 tests) |
| 4 concurrency: no overdraw, idempotent retries, parallel guesses, refund race | flow4-concurrency | PASSED (8 tests) |
| 5 admin: two-step points adjustment, audit rows = ledger entries | flow5-admin | PASSED (4 tests) |
| 6 under-13: account deleted, sessions revoked | flow6-under13 | PASSED (2 tests) |
| known bugs FLOWS-1..3 (all fixed, ordinary tests; FLOWS-1 has two: first_tree and the five-friends ladder) | flow7-known-findings | PASSED (4 tests) - see FINDINGS.md |
| harness smoke | smoke | PASSED (1) |

Ledger invariants checked after every money flow (`expectLedgerInvariants`): balance = sum of entries, no negative balance, no duplicate idempotency keys, each `balance_after` equals the running sum.
Sanity check of the tests themselves: with a wrong HMAC key in the API's ledger client 12 of 26 tests fail.
