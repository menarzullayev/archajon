# Baza dizayni: qabul qilingan qarorlar va cheklovlar (ARCHA.20, migratsiya 0013)

## RLS ishlatilmaydi (qaror 2)
Himoya schema + servis roli darajasida (`archajon_core`, `_ledger`, `_jobs`, `_bot`, `_analytics`): servis boshqa schema jadvaliga tegmaydi, tarix jadvallari append-only. API bitta rol bilan ulanadi, shuning uchun RLS foydalanuvchini ajrata olmaydi (har so'rovda `set_config` kerak bo'lardi). IDOR himoyasi API qatlamidagi so'rovlarda (`owner_id = caller`) va API testlarida.

## Partitsiyalar
- `core.audit_log` va `analytics.events`: oyma-oy (`range(at)`), `*_default` partitsiya hech qachon qator rad etmaydi.
- `public.ensure_month_partitions` umumiy yordamchi; servis rollari unga to'g'ridan-to'g'ri kira olmaydi, faqat `core.ensure_audit_partitions` va `analytics.ensure_event_partitions` orqali.
- `core.audit_log` partitsiyalari ham append-only: har partitsiyada `UPDATE/DELETE` rolga yopiq (test bor).
- Eventlar: butun oy `drop_old_event_partitions` bilan o'chadi (90 kundan eski). Audit hech qachon o'chmaydi.
- Cheklov: `notifications` va `*_deliveries` partitsiyalanmagan (unique kalitlari vaqtni o'z ichiga olmaydi), ular qator o'chirish bilan tozalanadi.

## Retention `app_config` da (faqat core)
`retention.*_days`, `soft_delete.*_days`, `moderation.appeal_days`: noto'g'ri qiymat (0, matn) hech qachon ma'lumotni o'chirmaydi (`core.retention_days` kamida 1 kun). Cheklov: `jobs/bot/ledger/analytics.purge_expired` muddatlari hali kodda qattiq, chunki rollar `core.app_config` ni o'qiy olmaydi.

## Soft delete
`trees`, `letters`, `guesses`, `letter_media`: `deleted_at` + `removed_by_moderation`. Foydalanuvchi 30 kun ichida tiklaydi; moderator olib tashlagan narsani faqat xodim tiklaydi. Daraxt o'chirilsa uning maktub va taxminlari ham o'qilmaydi (`letter_is_open`, API filtrlari). API'ning **o'qish** yo'llari filtrlangan; o'chirish/tiklash **endpoint'lari hali yo'q** (funksiyalar tayyor).

## Fayllar
`scan_status`: `pending -> clean | blocked`, `clean -> blocked`; `blocked` oxirgi. Skanerning o'zi (ClamAV yoki magic-bytes) yozilmagan: baza faqat holatni va "pending/blocked o'qilmaydi" qoidasini ta'minlaydi.

## Shifrlash
`body_enc` = `nonce(12) | ciphertext | tag(16)`, `key_id` kalitni ko'rsatadi; kalit bazada emas (`packages/shared/src/crypto.ts`, AES-256-GCM, `aad` qatorga bog'laydi). Hozir **ustunlar va qoidalar bor**, API/bot hali shifrlab yozmaydi.

## Schedules
`jobs.claim_schedule` (`FOR UPDATE SKIP LOCKED` + lease) va `jobs.finish_schedule`. Cron ifodasini **worker** hisoblaydi (SQL'da parser yo'q, `pg_cron` hsm'da qurilmaydi). Worker tomoni (cron parser + handler'lar) **hali yozilmagan**; 10 ta texnik vazifa jadvalga yozilgan.

## Qo'lda (qaror 10)
Backup tekshiruvi (tiklash sinovi) oyiga bir marta qo'lda; avtomatik `ops.backup_runs` qilinmadi.

## Hajmli tekshiruv (0014, `scripts/run-volume-test.sh`)
1M foydalanuvchi, 1M daraxt, 3M taxmin, 500k maktub, 1.5M hisob yozuvi, 1M hodisa (2.4 GB) bilan 23 ta so'rov o'lchanadi; chegaradan sekin yoki indeks kerak joyda to'liq skan bo'lsa test yiqiladi (`REUSE=1 KEEP=1 EXTRA=<migratsiya>` bilan qayta yuritish tez).
Topildi va tuzatildi: `trees(owner_id)` indeksi yo'q edi (72 ms -> 0.0 ms), `jobs.claim` "running" shoxi (36 -> 4 ms), kunlik reyting uchun index-only skan (1249 -> ~1100 ms, hali sekin), va 0013'dagi `purge_expired` sozlamani har qatorda o'qirdi (13 s -> 0.3 s).
**Ochiq:** kunlik/mintaqaviy reyting 0.5-1.1 s (1M daraxtda butun jadval agregatsiyasi). Ularni so'rov paytida emas, jadval bo'yicha vazifa bilan hisoblab keshlash kerak.

## Worker: schedule runner
`services/worker/src/cron.ts` (5 maydonli cron, IANA vaqt zonasi, DST), `scheduler.ts` (har 60 s `claim_schedule`, handler, `finish_schedule`). Boshqa schema funksiyalari o'sha schema roli bilan chaqiriladi: `DATABASE_URL_CORE`, `_ANALYTICS`, `_LEDGER`, `_BOT` (ixtiyoriy; yo'q bo'lsa o'sha vazifa "not configured" bilan yiqiladi va keyingi vaqtga o'tadi).

## Fayl skaneri (worker, `scan.ts`)
Selfi kirishi: hajm (10 MB), haqiqiy tur (magic bytes: jpeg/png/webp), skript belgilari, avval bloklangan hash. Bloklansa fayl o'chadi, ish `input rejected` bilan yiqiladi. **Bu antivirus emas**: `engine` hook bor (clamd ulash mumkin), hozir ulanmagan. `letter_media` (Telegram `file_id`) skaneri yozilmagan: faylni yuklab olish uchun bot tokeni kerak, upload oqimi hali yo'q.

## Shifrlab yozish
Bot: `/paysupport` -> keyingi xabar `bot.support_messages.body_enc` ga (kalit halqasi `FIELD_KEYS`, yo'q bo'lsa funksiya o'chiq). API: `secrets.ts` (anonim sirlar, `FIELD_KEYS` + `ANON_PEPPER`), HTTP marshruti **yo'q**: guruh a'zoligi qoidasi kerak.

## API endpoint'lari
`DELETE|POST restore /v1/{trees,letters,guesses}/:id`, `POST /v1/reports`, `GET|POST|DELETE /v1/me/deletion`, `GET|POST /v1/me/export`, `GET /v1/me/moderation`, `POST /v1/moderation/:id/appeal`, `POST /v1/admin/moderation`, `GET /v1/admin/{reports,appeals}`, `POST /v1/admin/appeals/:id/decision`. Banlangan foydalanuvchi uchun ochiq: qarorni ko'rish, apellyatsiya, hisobni o'chirish va eksport. Eksport **faylini** qurish (worker) hali yozilmagan.
