# Ma'lumotlar bazasi diagrammalari (avtomatik)

Manba: `packages/db/migrations`. Qayta yaratish: `node packages/db/scripts/gen-erd.mjs`.
Schema'lar orasida FK yo'q (servis chegarasi); `user_id` bog'lanishlari mantiqiy.

| Schema | Jadvallar |
|---|---|
| `core` | 77 |
| `ledger` | 25 |
| `jobs` | 11 |
| `bot` | 7 |
| `analytics` | 2 |
| `public` | 1 |
| **jami** | **123** |

Fayllar: `erd-core.mmd`, `erd-ledger.mmd`, `erd-jobs.mmd`, `erd-bot.mmd`, `erd-analytics.mmd`, `erd-public.mmd` (PNG: `erd-<schema>.png`).
