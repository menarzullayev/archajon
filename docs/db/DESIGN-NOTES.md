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
