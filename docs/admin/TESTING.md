# Admin vositalari: sinov turlari va qanday ishga tushiriladi

| Nima | Buyruq | Natija |
|---|---|---|
| Hamma testlar | `pnpm check` | typecheck + barcha paket va servis testlari (embedded PostgreSQL) |
| Faqat admin API testlari | `pnpm --filter @archajon/api exec vitest run test/admin-matrix.test.ts test/admin-actions.test.ts test/admin-flow.test.ts test/admin-privacy-limits.test.ts test/admin-domain.test.ts` | |
| Faqat bot admin testlari | `pnpm --filter @archajon/bot exec vitest run test/admin.test.ts` | |
| Ledger admin marshrutlari | `pnpm --filter @archajon/ledger exec vitest run test/admin-endpoints.test.ts` | |
| 0026 SQL (embedded) | `pnpm --filter @archajon/db exec vitest run test/admin-sql.test.ts` | |
| 0026 SQL (hsm'dagi vaqtinchalik baza) | `bash packages/db/scripts/run-sql-tests.sh` | `tests/v10_admin_test.sql` ham ishlaydi; doimiy bazaga tegmaydi |
| 100% o'lchovi | `pnpm admin:coverage --strict` | `ADMIN COVERAGE COMPLETE` |
| Mutatsiya isboti | `pnpm admin:mutate` (`--only <id yoki AD04>`, `--list`) | `docs/admin/mutation-report.json`; bot tomoni: `node packages/db/scripts/mutate-bot.mjs --only B19` |
| OpenAPI qayta yaratish | `pnpm --filter @archajon/api openapi` | `docs/api/openapi.json` |
| ER diagrammalar | `node packages/db/scripts/gen-erd.mjs` | `docs/db/*.mmd` (PNG uchun `mermaid-cli` kerak) |

## Test fayllari
- `services/api/test/admin-matrix.test.ts`: **rol x amal matritsasi qo'lda yozilgan** (har amal: xavf va ruxsat etilgan rollar). Kod bilan bir xilligi, so'ng har rol har amalga qarshi, ikki eshik orqali: ruxsat etilgan rol tekshiruvga (400 `INVALID_BODY`) yetadi, taqiqlangan rol undan oldin 403 oladi (shu usul ta'sirni ishga tushirmasdan darvozani tekshiradi). Bot eshigi: faqat owner, qolgan hamma rol hamma amal uchun 403; HMAC.
- `admin-actions.test.ts`: **har amal bir marta boshidan oxirigacha** (57 ta ssenariy; ro'yxatdan amal chiqib ketsa yoki yangi amal ssenariysiz qolsa test yiqiladi): ta'sir, audit qatori (kim, qaysi amal, via, xavf, sabab, tasdiqlangan), ko'rish jurnali faqat "ko'rsatish" amallarida, hamma yozilgan narsada shaxsiy ma'lumot yo'qligi.
- `admin-flow.test.ts`: sabab, ikki bosqichli tasdiq (bir marta, shaxsga bog'liq, muddat, o'zgarmas parametr, rolni qayta tekshirish, bir vaqtdagi 6 ta chiqarish = 1), ledger xatolari, 503, trace, tezlik, sessiyani bekor qilish.
- `admin-privacy-limits.test.ts`: maskalash, "ko'rsatish" jurnali, jurnal faqat qo'shiladi, 2 yillik saqlash, faqat owner o'qiydi, support matni, yopiq maktub/media (faqat shikoyatda, faqat moderator/owner), limitlar (50/soat, ommaviy ban, kunlik jami, kuniga 1 ommaviy xabar) va owner'ga ogohlantirish.
- `admin-domain.test.ts`: ta'sirlar va chegaralar (ban muddati, qidiruv, so'rovlar, savolni yashirish, taqiqlangan so'zlar, huquqiy versiyalar, appeal, flag, config oq ro'yxati, narx versiyasi, rollar va oxirgi owner, kirish qutisi).
- `services/bot/test/admin.test.ts`: faqat owner va shaxsiy chat, har buyruq to'g'ri amal va kirish bilan, `prepare` + tugma, qaror tugmalari, API xatolari, HMAC port, pushlar va kunlik xulosa, support ichki marshrutlari (shifrlangan), bildirishnoma turlari.
- `packages/db/tests/v10_admin_test.sql`: rol, tasdiq tokeni (bir marta, boshqa odam, muddat, bekor), ko'rish jurnali (sabab, tur, saqlash, huquqlar), ommaviy xabar auditoriyasi, jobs/analytics oynalari va huquqlari.

## Yangi amal qo'shish
1. `services/api/src/admin/actions/<guruh>.ts` ga `defineAction({ name, risk, roles, input, target, reveals?, run })` (strict `input`; shaxsiy ma'lumot ko'rsatsa `reveals` va `await c.viewLog(...)` natijadan oldin; limit kerak bo'lsa `c.limit(...)`).
2. `admin-matrix.test.ts` dagi `MATRIX` ga qator (xavf va rollar), aks holda test yiqiladi.
3. `admin-actions.test.ts` dagi `S` ga ssenariy, aks holda test yiqiladi.
4. Marshrut kerak bo'lsa `src/openapi.ts`, so'ng `pnpm --filter @archajon/api openapi`; xato kodi bo'lsa `packages/shared/src/errors.ts`.
5. `docs/admin/coverage.json` va kerak bo'lsa `docs/admin/mutations.json`, so'ng `pnpm admin:mutate`.
