# Ma'lumotlar bazasi diagrammalari (avtomatik)

Manba: `packages/db/migrations`. Qayta yaratish: `node packages/db/scripts/gen-erd.mjs`.
Schema'lar orasida FK yo'q (servis chegarasi); `user_id` bog'lanishlari mantiqiy.

| Schema | Jadvallar |
|---|---|
| `core` | 69 |
| `ledger` | 24 |
| `jobs` | 10 |
| `bot` | 7 |
| `analytics` | 2 |
| `public` | 1 |
| **jami** | **113** |

Fayllar: `erd-core.mmd`, `erd-ledger.mmd`, `erd-jobs.mmd`, `erd-bot.mmd`, `erd-analytics.mmd`, `erd-public.mmd` (PNG: `erd-<schema>.png`).
