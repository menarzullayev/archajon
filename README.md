# Archajon

A New-Year social game for Telegram: players decorate a tree by answering ten questions about themselves, friends guess the answers and hang name baubles on the tree, and a points economy (Telegram Stars) unlocks designs, greetings and a Pro subscription.

> Uzbek: Yangi yil o'yini (Telegram Mini App). Do'stlar savollarga javob topib, daraxtga ismli shar osadi.

**Status:** early development. Database schema, shared contracts and the points ledger design are in place; services are being built.

## Architecture
TypeScript monorepo (pnpm). One process per service, one PostgreSQL cluster with a schema and a login role per service. Services never read each other's tables: they talk over signed internal HTTP and transactional outbox events.

| Path | Purpose |
|---|---|
| `packages/shared` | Price catalog, zod contracts, events, domain configuration |
| `packages/db` | SQL migrations and database tests (including concurrency tests) |
| `services/ledger` | Points ledger and Telegram Stars payments (sole writer of balances) |
| `services/api` | Mini App backend |
| `services/bot` | Telegram bot (grammY) |
| `services/worker` | AI jobs and video rendering |
| `docs/ARCHITECTURE.md` | Service map, ownership rules, payment and job flows (Uzbek) |

Design notes worth knowing:
- Points are changed only through `ledger.apply_entry(...)`: row lock, `balance >= 0` constraint, unique idempotency key, append-only history.
- The public domain comes from one setting, `PUBLIC_BASE_URL`; nothing else hardcodes a hostname.
- Digital goods are sold with Telegram Stars only.

## Development
Requires Node 24+ and pnpm 12.
```bash
pnpm install
pnpm check                                  # typecheck + unit tests
bash packages/db/scripts/run-sql-tests.sh   # migrations + SQL/concurrency tests (needs a reachable dev PostgreSQL host)
```
Copy `.env.example` to `.env` and fill in values. **Never commit `.env` or any token.**

## Continuous integration
Checks run locally before merge (`pnpm check` plus the SQL tests). There is no hosted CI workflow at the moment.

## Contributing and security
See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License
Copyright (c) 2026 Saidakbar Narzullayev. Licensed under any one of, at your option:
[MIT](LICENSE-MIT), [Apache-2.0](LICENSE-APACHE) or [AGPL-3.0](LICENSE-AGPL) (SPDX: `MIT OR Apache-2.0 OR AGPL-3.0-only`).
