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
Kunlik/mintaqaviy reyting 0.5-1.1 s edi: endi `core.leaderboard_cache` (0015) har 5 daqiqada hisoblanadi (6 s), o'qish 0.2 ms; 15 daqiqadan eski yoki bo'sh kesh bo'lsa API jonli so'rovga qaytadi.

## Worker: schedule runner
`services/worker/src/cron.ts` (5 maydonli cron, IANA vaqt zonasi, DST), `scheduler.ts` (har 60 s `claim_schedule`, handler, `finish_schedule`). Boshqa schema funksiyalari o'sha schema roli bilan chaqiriladi: `DATABASE_URL_CORE`, `_ANALYTICS`, `_LEDGER`, `_BOT` (ixtiyoriy; yo'q bo'lsa o'sha vazifa "not configured" bilan yiqiladi va keyingi vaqtga o'tadi).

## Fayl skaneri (worker, `scan.ts`)
Selfi kirishi: hajm (10 MB), haqiqiy tur (magic bytes: jpeg/png/webp), skript belgilari, avval bloklangan hash. Bloklansa fayl o'chadi, ish `input rejected` bilan yiqiladi. **Bu antivirus emas**: `engine` hook bor (clamd ulash mumkin), hozir ulanmagan. `letter_media` (Telegram `file_id`): worker Bot API orqali yuklab oladi (`media.scan_letter_media`, har daqiqa): haqiqiy tur e'lon qilingan turga mos bo'lishi shart (voice=ogg, video=mp4/webm), hajm, hash, antivirus. Telegram yoki clamd ishlamasa fayl `pending` qoladi (fail closed). `CLAMD_HOST`/`CLAMD_PORT` bilan clamd INSTREAM ulanadi; **hsm'da clamd hozir ishga tushmaydi**: tizim ClamAV 1.4.6 bor, lekin uning `freshclam`/`clamd` binarlari `$HOME` ichida fayl o'qiy/yoza olmaydi (faqat sessiyaga xos `/tmp`), server cheklovi sifatida aylanib o'tilmadi.

## Shifrlab yozish
Bot: `/paysupport` -> keyingi xabar `bot.support_messages.body_enc` ga (kalit halqasi `FIELD_KEYS`, yo'q bo'lsa funksiya o'chiq). API: anonim sirlar `POST|GET /v1/groups/:chatId/secrets` (`FIELD_KEYS` + `ANON_PEPPER`, yo'q bo'lsa 404 FEATURE_OFF). Faqat bot tasdiqlagan a'zolar (`core.group_members`, 30 kun): guruhda `/sir` buyrug'i yoki `chat_member` yangilanishi (webhook `allowed_updates` ga `chat_member` qo'shilishi kerak). Bot ichki endpoint'lari (`/internal/...`, HMAC) ham shu bosqichda yozildi.

## API endpoint'lari
`DELETE|POST restore /v1/{trees,letters,guesses}/:id`, `POST /v1/reports`, `GET|POST|DELETE /v1/me/deletion`, `GET|POST /v1/me/export`, `GET /v1/me/moderation`, `POST /v1/moderation/:id/appeal`, `POST /v1/admin/moderation`, `GET /v1/admin/{reports,appeals}`, `POST /v1/admin/appeals/:id/decision`. Banlangan foydalanuvchi uchun ochiq: qarorni ko'rish, apellyatsiya, hisobni o'chirish va eksport. Eksport fayli: worker `exports.build` (har daqiqa) 4 schema'dan JSON yig'adi, qo'llab-quvvatlash xabarlarini deshifrlaydi, `MEDIA_DIR/exports/<id>.json` ga yozadi; `GET /v1/me/export/:id/download` faqat egasiga; 7 kundan keyin `exports.expire` o'chiradi.

## Ishga tushirishdan oldingi sozlamalar (env)
- **worker:** `DATABASE_URL_JOBS` (majburiy); `DATABASE_URL_CORE`, `_ANALYTICS`, `_LEDGER`, `_BOT` (har biri o'sha schema roli; yo'q bo'lsa tegishli jadval vazifalari "not configured" bilan yiqiladi); `BOT_TOKEN` (letter_media skaneri); `FIELD_KEYS` (eksportda xabarlarni deshifrlash); `CLAMD_HOST`/`CLAMD_PORT` (ixtiyoriy); `MEDIA_DIR`.
- **api:** `FIELD_KEYS`, `ANON_PEPPER` (sirlar), `MEDIA_DIR` (eksport yuklash).
- **bot:** `FIELD_KEYS` (to'lov yordami xabarlari shifrlanadi; yo'q bo'lsa funksiya o'chiq).
- `FIELD_KEYS` va `ANON_PEPPER` hsm'da `~/apps/archajon/.secrets/field_keys.json` va `anon_pepper` (600), zaxira nusxa egasining Saved Messages'ida. Bir xil `FIELD_KEYS` api, bot va worker'da bo'lishi shart.

## 0016 (ARCHA.21): hodisalar, retention, sovg'alar, zaxira
- **Bildirishnoma navbati:** `core.notifications` yagona navbat. SQL hodisalari (moderatsiya qarori, e'tiroz natijasi, eksport tayyor/muvaffaqiyatsiz, sovg'a) **trigger** bilan; servis hodisalari (taxmin, ish tugashi, to'lov sovg'asi) worker'ning outbox iste'molchisi orqali `core.enqueue_notification` ga tushadi. Bot faqat `core.notification_claim/finish` funksiyalari orqali o'qiydi/yuboradi (qayta urinish 5 martagacha, bloklangan bot = final). Til xabarda saqlanadi.
- **Hisob o'chirish zanjiri:** `core.process_due_deletions` (har 10 daqiqa, 14 kundan keyin) -> `user.deleted.v1` -> worker iste'molchisi bot/jobs/ledger tomonini tozalaydi; `jobs.sweep_expired_files` muddati o'tgan fayllarni (selfi, natija, o'chirilgan foydalanuvchi fayllari) diskdan o'chiradi. **Avval hech narsa bu fayllarni o'chirmasdi.**
- **Retention hamma schema uchun `app_config` da:** worker o'qiydi va tozalash funksiyalariga parametr sifatida beradi; noto'g'ri qiymat = default (>= 1 kun). `jobs.purge_expired` avval jobs roli bilan **ishlamas edi** (rolga `job_events` o'chirish taqiqlangan): endi oylik partitsiyalar definer funksiyasi bilan tashlanadi (rol testi buni ushlaydi).
- **Partitsiyalar:** `audit_log`, `analytics.events`, `tree_events`, `job_events` (oylik). `notifications` va `*_deliveries` partitsiyalanmagan (unique kalit vaqtni o'z ichiga olmaydi).
- **X13 sovg'a = virtual bezak** (egasi qarori): `ledger.gift_catalog` (6 ta: ⭐15-250, boshlang'ich narxlar), `ledger.record_gift_order` (haqiqiy, qaytarilmagan Stars to'lovi va narx tekshiriladi), `core.tree_gifts`. Hech kimga pul chiqarilmaydi. **Hali yo'q:** Stars invoice yaratish va ledger servisida `item` turini qayta ishlash (to'lov oqimi bilan birga).
- **AI video = 35 ball** (egasi qarori): `price_catalog`, `shared/prices.ts`, sabab `spend_ai_video`, worker taxminiy tannarxi $0.70.
- **Kurslar:** `ledger.set_rates`; worker kuniga bir marta `open.er-api.com` dan oladi (UZS/KZT bor), zaxira `frankfurter.app` (ECB, UZS yo'q). `stars.usd_per_star` = 0.013 (Telegram'ning rasmiy hujjatida qat'iy raqam yo'q, `stars_usd_sell_rate_x1000` sozlamasi bor: egasi tekshirib o'zgartiradi). Barcha qiymat `approximate=true`.
- **API cheklovi va taym-autlar:** yuqoridagi `LIST-COVERAGE.md` ga qarang. Cheklov hisoblagichlari bazada (`core.rate_limit_counters`); yuk oshganda Redis'ga ko'chirish mumkin.
- **Zaxira:** kunlik dump + har 7 kunda avtomatik tiklash sinovi (`verify-backup.sh`: scratch bazaga tiklash, jadval/migratsiya/ledger invarianti taqqoslash); natija `jobs.backup_runs`, holat `jobs.v_backup_status`. Skriptlar: `E:\telegram\archa-tahlil\ops\hsm\`.
- **Yuk testi** (`LOAD=1 scripts/run-volume-test.sh`, pgbench, 32 mijoz): 1M foydalanuvchi bazasida `apply_entry` ~1500 tps tasodifiy hisoblarda, ~1100 tps 100 ta "issiq" hisobda, aralash o'qish/yozish ~2700 tps, xato 0, ledger invarianti saqlanadi (hsm umumiy server: raqamlar taxminiy).

## 0111: pushlar uchun kunlik chegara (egasi qarori 2026-12-22; 0025 ning "kuniga 3 ta" qoidasini almashtiradi)
- **Do'st javobi (`guess_received`):** faqat kunlik CHEGARADAN ozod, shu sabab boshqa kunga surilmaydi.
  - Odamning o'z sozlamalari avvalgidek amal qiladi: tinch soatlar (22:00–08:00 yoki o'zi tanlagan oyna) uni oyna oxiriga suradi (`core.next_allowed_send`).
  - /stop (`notify_all`) va "do'st javoblari" kaliti (`notify_guess`) uni to'xtatadi (`core.enqueue_notification`, claim paytida `core.push_muted`).
- **Boshqa tranzaksion bo'lmagan pushlar:** mahalliy kunga 50 tagacha (oldin 3). 51-chisi ertangi kunga, tinch soatlardan keyinga suriladi, hech qachon tashlanmaydi. Do'st javoblari bu 50 tani band qilmaydi.
- **Navbatdagi qatorlar:** eski chegara keyingi kunlarga surgan qatorlarni migratsiya qaytaradi:
  - do'st javoblari hozirdan keyingi birinchi ruxsat etilgan vaqtga (tinch soat hisobga olinadi);
  - qolganlari 50 lik chegara bilan qayta joylanadi;
  - migratsiyani qayta yurgizish hech narsani o'zgartirmaydi.
- **Testlar:**
  - `packages/db/tests/v9_first_start_test.sql`: 51-chisi suriladi; do'st javobi to'la kunda surilmaydi, tinch soatda esa 08:00 ga suriladi.
  - `packages/db/test/push-cap-sql.test.ts`: eski qatorlar qaytadi, tinch soat saqlanadi, takroriy yurgizish xavfsiz, o'chirib qo'ygan odamga yuborilmaydi.
  - `services/bot/test/notifier.test.ts`: 50 tasi chiqqan kunda ham do'st javobi ketadi, tinch soatda kutadi, o'chirib qo'ygan odamga hech narsa.
