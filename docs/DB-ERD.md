# Ma'lumotlar bazasi sxemasi

Diagrammalar migratsiyalardan **avtomatik** yaratiladi (`node packages/db/scripts/gen-erd.mjs`), shuning uchun kod bilan hech qachon farq qilmaydi.

- Schema'lar bo'yicha ER-diagrammalar: [docs/db/README.md](db/README.md) (`erd-core`, `erd-ledger`, `erd-jobs`, `erd-bot`, `erd-analytics`; `.mmd` manba va `.png`).
- Servislar va oqimlar: [SERVICE-FLOW.md](SERVICE-FLOW.md) (Mermaid) va `service-flow.png`.

Egalik: har schema bitta servisga tegishli; schema'lar orasida FK yo'q (servis chegarasi), `user_id` bog'lanishlari mantiqiy. Servislararo hodisalar: producer schema'dagi `outbox`, iste'molchilar uni faqat `*.outbox_claim/ack/fail` (security definer) funksiyalari orqali o'qiydi.

## Muhim funksiyalar
| Funksiya | Vazifa |
|---|---|
| `ledger.apply_entry` | atomik, idempotent ball o'zgarishi; qator qulfi; `balance >= 0`; ball topish limitlari (`ledger.earn_limits`) |
| `ledger.transfer_points` | do'stga ball yuborish; kuniga 50; qarama-qarshi yo'nalishlarda deadlock yo'q |
| `ledger.redeem_promo` | promo kod; max_uses poygada ham to'g'ri |
| `ledger.run_reconciliation` | yaxlitlik tekshiruvi (balans = yozuvlar yig'indisi; to'langan paket yozuvi bor) |
| `jobs.claim`, `jobs.can_spend` | `SKIP LOCKED` navbat; provayder kunlik byudjet/kill switch |
| `core.outbox_claim/ack/fail`, `ledger.*`, `jobs.*` | bir necha iste'molchi, takroriy yetkazishsiz, 5 xatodan keyin dead-letter |
| `core.flag_on`, `core.text_blocked`, `core.current_streak`, `core.is_banned`, `core.befriend` | feature flag, matn filtri, streak, ban holati, do'stlik |
| `*.purge_expired` | saqlash muddati (core/ledger/jobs/bot/analytics) |
| `bot.hit_rate_limit` | atomik davomiy tezlik cheklovi |
| `analytics.rollup_day` | kunlik agregatlar (DAU, hodisalar) |

## Migratsiya
`pnpm --filter @archajon/db migrate` (`DATABASE_URL_MIGRATE`): tartibli, har fayl bitta tranzaksiyada, `public.schema_migrations` da checksum bilan; qo'llangan fayl o'zgarsa rad etadi; bir vaqtda bir nechta ishga tushirish xavfsiz.
