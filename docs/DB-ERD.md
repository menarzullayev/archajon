# Ma'lumotlar bazasi sxemasi

Diagrammalar migratsiyalardan **avtomatik** yaratiladi (`node packages/db/scripts/gen-erd.mjs`), shuning uchun kod bilan hech qachon farq qilmaydi.

- Yangilangan: 2026-12-21 (migratsiyalar `0001`–`0066`). Jami 147 jadval.
- Schema'lar bo'yicha ER-diagrammalar: [docs/db/README.md](db/README.md) (`erd-core` 92 jadval, `erd-ledger` 26, `erd-jobs` 13, `erd-bot` 13, `erd-analytics` 2, `erd-public` 1; `.mmd` manba va `.png`): [core](db/erd-core.mmd), [ledger](db/erd-ledger.mmd), [jobs](db/erd-jobs.mmd), [bot](db/erd-bot.mmd), [analytics](db/erd-analytics.mmd), [public](db/erd-public.mmd).
- Ledger oqimi diagrammasi: [docs/ledger/erd-ledger.png](ledger/erd-ledger.png) (`docs/db/erd-ledger.mmd` dan).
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
| `core.process_deletion` / `request_deletion` / `cancel_deletion` | akkauntni o'chirish: 14 kun kutish, anonimlashtirish, moliyaviy yozuvlar qoladi; `user.deleted.v1` hodisasi |
| `core.export_user_data`, `ledger/bot/jobs.export_user_data` | faqat foydalanuvchining O'Z ma'lumoti (boshqalarning ismi va maktub matni chiqmaydi) |
| `core.get_config` | `app_config`: region > til > global |
| `core.next_new_year`, `core.reschedule_letters`, `core.letter_is_open` | maktub egasining mahalliy yarim tunida ochiladi; pulli oldindan ochish |
| `core.next_allowed_send` | bildirishnoma tinch soatlari (mahalliy vaqt) |
| `core.age_ok`, `core.is_restricted`, `core.country_mode`, `core.current_document` | yosh, mamlakat cheklovlari, yuridik hujjat versiyasi |
| `*.purge_expired` | saqlash muddati (core/ledger/jobs/bot/analytics) |
| `bot.hit_rate_limit` | atomik davomiy tezlik cheklovi |
| `analytics.rollup_day` | kunlik agregatlar (DAU, hodisalar) |

## Migratsiya
`pnpm --filter @archajon/db migrate` (`DATABASE_URL_MIGRATE`): tartibli, har fayl bitta tranzaksiyada, `public.schema_migrations` da checksum bilan; qo'llangan fayl o'zgarsa rad etadi; bir vaqtda bir nechta ishga tushirish xavfsiz.
