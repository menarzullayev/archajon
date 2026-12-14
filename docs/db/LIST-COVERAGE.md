# 147 bandli backend ro'yxati va baza qamrovi (ARCHA.20)

Manba: `list.md` (147 band). Maqsad: "baza 100% yopilganmi?" savoliga halol javob. Javob: **bazaga tegishli bandlar yopilgan, qolganlari baza emas yoki ochiq**.
Holat belgilari: **OK** = jadval/ustun/funksiya + test bor; **0013** = shu migratsiyada qo'shildi; **N/A** = Telegram initData autentifikatsiyasi sabab kerak emas; **KOD** = baza emas, servis kodi yoki infratuzilma; **OCHIQ** = baza bilan bog'liq, hali qilinmagan.

| Holat | Bandlar | Izoh |
|---|---|---|
| OK | 2, 5, 6, 7, 9, 10, 11, 12, 13, 19, 20, 26, 28, 30, 34, 35, 37, 39, 41, 42, 55, 60, 61, 62, 66, 67, 68, 72, 73, 95, 101, 104, 105, 115, 116, 117, 118, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 143 | `bot.hit_rate_limit`, CHECK'lar, AJ xato kodlari, 12 migratsiya + migrator, backup, idempotentlik, jobs/outbox, `user_sessions`, rollar (`archajon_*`), 10 poyga testi, `feature_flags`, timezone/UTF8, `legal_documents` + `user_consents`, o'chirish/eksport (0011), `provider_budgets`, `text_blocklist` + `fraud_flags`, `refund_requests`, `payment_events` |
| 0013 | 38, 40, 43, 51, 100, 101, 110, 138, 139, 141, 142 | soft delete (`deleted_at`), fayl hajmi/mime/sha256/`scan_status`, `jobs.schedules`, `trace_id`, `key_id` + `body_enc` (AES-GCM, kalit almashtirish), oylik partitsiyalar + `app_config` retention, `moderation_actions` + `moderation_appeals` |
| N/A | 29, 89, 90 (parol qismi), 91, 92, 93, 94, 97, 98, 99, 106, 140 | Parol, 2FA, SSO, magic link, passkey, cookie, token yangilash yo'q: kirish Telegram `initData` orqali. Akkaunt bloklash = `user_bans` (OK) |
| KOD | 1, 3, 4 (saqlash), 8, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 27, 31, 32, 33, 36, 44, 46, 47, 48, 49, 50, 52, 53, 54, 56, 57, 58, 59, 64, 65, 69, 70, 71, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 102, 103, 107, 108, 111, 112, 113, 114, 119 (API), 121, 122, 123, 124, 125, 126, 144, 145, 146, 147 | Baza emas: infratuzilma, servis kodi, frontend, deploy |
| OCHIQ | 11 (real hajmda EXPLAIN), 45 (replika: hujjatlangan, hozir kerak emas), 63 (yuklama testi), 96 (RLS: ataylab ishlatilmaydi, `DESIGN-NOTES.md`), 109 (backup tekshiruvi: oyiga bir marta qo'lda), 120 (keyset-sahifalash: API hali `offset` ishlatadi) | qaror: ARCHA.20 |

Eslatma: bu jadval bandlarni **men** tasnifladim; har bandning "KOD" deb belgilanishi baza ichida tekshirilmadi.

## Yangilanish 2026-12-15 (ARCHA.21): "KOD" bandlari dalil bilan tekshirildi

| Band | Tekshiruv | Natija |
|---|---|---|
| 7, 39, 87, 121 | `grep`: so'rov tanalari `z.strictObject` | Hamma yozuv endpoint'lari qat'iy; faqat session/konfig/query sxemalari oddiy `z.object` |
| 30 | `grep .unsafe(` | Faqat 4 joy: migrator (fayl matni) va worker (`HANDLERS` ichidagi doimiy SQL); foydalanuvchi matni hech qachon SQL'ga qo'shilmaydi |
| 2, 89 | API'da cheklov yo'q edi | **Qo'shildi** (0016 `core.hit_rate_limit` + API middleware: 240/daq o'qish, 60/daq yozish, `/v1/auth` IP bo'yicha 30/daq), testlangan |
| 81 | API sarlavhalari yo'q edi | **Qo'shildi**: `nosniff`, `DENY`, CSP `default-src 'none'`, HSTS, `no-store` |
| 18 | Taym-autlar | **Qo'shildi**: har servis roliga `statement_timeout` (10-300 s), `lock_timeout 5s`, `idle_in_transaction 30s`; tashqi so'rovlarda `AbortSignal.timeout` bor |
| 33 | `pnpm audit --prod` | Zaif paket topilmadi (2026-12-15) |
| 113, 114 | `git ls-files` bo'yicha token/kalit izlash + GitHub secret scanning | Faqat testdagi soxta token; haqiqiy sir yo'q |
| 144 | `/internal/*` | HMAC bilan himoyalangan, imzo, vaqt oynasi va tana o'zgartirilishi testlangan |
| 145-147 | `engines`, lock | Node >=24, `pnpm-lock.yaml` bor; `.nvmrc` yo'q (kichik bo'shliq) |
| 122 | CORS | Sozlanmagan: Mini App va API bir origin'dan xizmat qilishi kerak; **deploy'da tekshiriladi** |
| 80, 82-86, 31-32, 74-76 | Mini App frontend | Frontend hali yo'q: tekshirib bo'lmaydi |
| 1, 14-17, 21-25, 27, 44, 46-50, 52-54, 56-59, 64-65, 70-71, 77-79, 102-103, 107-108, 111-112, 123-126 | Infratuzilma/jarayon | Bu bosqichda tekshirilmadi (deploy va monitoring bosqichi) |
