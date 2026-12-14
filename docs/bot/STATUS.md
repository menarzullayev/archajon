# Holat: bot servisi (services/bot, claude/bot-coverage-10deb6, 2026-12-15)

**Xulosa: bot 100% o'lchovga yetdi (`pnpm bot:coverage --strict`: 142/142 qo'llaniladigan katak dalilli, boshlang'ich holat 72/142 = 50,7%), 48/48 mutatsiya ushlandi. Tugamagan ishlar: kod 2 ta, egasi qarori 3 ta, tashqi/muhit 3 ta (pastda).**

## Nima tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm bot:coverage --strict` | `BOT COVERAGE COMPLETE`, 142/142 qo'llaniladigan katak dalilli (boshlang'ich holat 72/142 = 50,7%) |
| `node packages/db/scripts/mutate-bot.mjs` | 48/48 mutatsiya ushlandi (birinchi yurishda 2 tasi omon qoldi: B05-support-too-long, B07-no-retry; sabab zaif testlar, tuzatildi) |
| `pnpm check` | shared 22, content 77, db 23, bot 175, ledger 127 (+1 ataylab o'tkazilgan), api 114, worker 149: hammasi o'tdi, typecheck yashil |
| `pnpm --filter @archajon/bot smoke` (env yo'q) | SKIPPED: haqiqiy test bot ishga tushirilmadi (token/chat id egasida) |

## Imkoniyatlar x qatlamlar (`docs/bot/coverage.json`)
Qatlamlar: handler, kirish tekshiruvi (input), ruxsat (auth), port shartnomasi (ledger/API/Telegram), til (i18n), test, poyga/yuk, mutatsiya, hujjat, operatsiya. `$` = pul yoki xavfsizlik/maxfiylik qatori: mutatsiya isboti majburiy.

| Id | Imkoniyat | Pul/xavfsizlik |
|---|---|---|
| B01 | `/start` va deep link: `tree_`, `sir_`, oddiy start | |
| B02 | Ochish tugmalari: `/archa /top /karta /video /maktub` (shaxsiyda web_app, guruhda url) | |
| B03 | Til tanlash: `/lang` va callback (har doim javob) | |
| B04 | `/help`, `/privacy`, noma'lum buyruq | |
| B05 | To'lov yordami: `/paysupport`, `/cancel`, shifrlangan qabul | $ |
| B06 | `pre_checkout_query`: narx va payload ledgerga (eski JSON va `inv:<uuid>`) | $ |
| B07 | `successful_payment`: ledgerga bir marta yetkazish, qayta urinish, tiklash | $ |
| B08 | Bildirishnoma jo'natuvchisi (notifier) | |
| B09 | Xabar matnlari: qaytarish (refund) xabari va boshqalar | $ |
| B10 | Inline query | |
| B11 | Guruh a'zoligi: `chat_member` va `/sir` | $ |
| B12 | Tezlik cheklovi: yordam xabari soatiga 5 ta | $ |
| B13 | HMAC `/internal/notify` va chiquvchi imzo `${timestamp}.${rawBody}` | $ |
| B14 | Webhook qabuli: maxfiy yo'l/sarlavha, `update_id` dedupe, hajm | $ |
| B15 | Webhook o'rnatish va `allowed_updates` (bitta ro'yxat) | |
| B16 | `/health`, sozlama tekshiruvi, tokenning loglarda yo'qligi | |
| B17 | `/qorbobo` | |
| B18 | Telegram porti adapteri (403, tugma uslubi) | |
| B19 | Admin bot buyruqlari (`/refunds`, `/flags`, `admin_adjust`): **butun qator `na`**, alohida keyingi PR | |
| B20 | Oddiy buyruqlar uchun umumiy tezlik chegarasi: **`na`**, qurilmagan, qaror ochiq (pastda) | |
| B21 | Custom emoji (`archajon_emoji`): matn entity, tugma icon, `CUSTOM_EMOJI=1` (standart o'chiq, egasida Premium kerak) | |

`na` kataklar sababi bilan manifestda yozilgan (masalan: sof funksiya, port yo'q, ichki endpoint matni chaqiruvchidan). Hech bir `ok` katak dalilsiz emas: dalil mavjudligini `packages/db/test/bot-coverage.test.ts` har `pnpm check` da tekshiradi.

## Topilgan va tuzatilgan xatolar
1. **Til**: pre-checkout rad etish matni va inline natija `/lang` bilan tanlangan tilni emas, faqat Telegram klienti tilini ishlatardi. Endi bir xil `langOfUser` (test: `validation.test.ts`).
2. **To'lovni tiklash**: ledger qayta urinishlardan keyin ham javob bermasa, logga faqat charge id yozilardi, u bilan to'lovni qayta yuborib bo'lmasdi (payload va summa kerak). Endi logda to'liq JSON bor va `services/bot/scripts/replay-paid.ts` bor (test: `payment-recovery.test.ts`).
3. **Webhook o'rnatish kodda yo'q edi** (`setWebhook` hech qayerda chaqirilmasdi, `allowed_updates` ro'yxati yo'q edi, `chat_member` qo'lda qo'shilishi kerak edi). Endi `ALLOWED_UPDATES` bitta joyda, `registerWebhook` va `SET_WEBHOOK_ON_START=1`.

## Fazalar
| Faza | Holat | Dalil |
|---|---|---|
| a) o'lchov: manifest + tekshiruvchi + boshlang'ich foiz | tugagan | `bot-coverage*.mjs`, `coverage.json`, boshlang'ich 72/142 = 50,7% |
| b) bo'shliqlarni yopish | tugagan | webhook, til, tiklash, i18n/config/validation/permissions testlari |
| c) fixture va port shartnomasi | tugagan | `fixtures.test.ts`, `ledger-contract.test.ts` |
| d) poyga | tugagan | `race.test.ts` |
| e) mutatsiya | tugagan | `mutations.json` (48 ta), `mutation-report.json` |
| f) hujjat, PR | tugagan | shu fayl, `TESTING.md` |

## Ochiq ishlar (turi bo'yicha)
| # | Ish | Turi | Holat | Nima kerak |
|---|---|---|---|---|
| 1 | `successful_payment` da ledger uzoq vaqt javob bermasa to'lov faqat logda qoladi (qayta urinish xotirada: 0,5+2+5 s; bot qayta ishga tushsa yoki 7,5 s dan keyin yo'qoladi). `replay-paid` qo'lda tiklaydi, avtomatik emas | kod | ochiq | doimiy navbat: yangi migratsiya (`bot.pending_payments`) + qayta urinuvchi sikl; doimiy bazaga tegmaslik uchun alohida PR |
| 2 | Til tanlovi xotirada (`/lang`): bot qayta ishga tushsa unutiladi (sxemada foydalanuvchi jadvali yo'q) | kod | ochiq | `bot.user_state` ga yozish yoki API'dan o'qish |
| 3 | Oddiy buyruqlar uchun umumiy tezlik chegarasi yo'q (B20) | egasi qarori | ochiq | kerakmi yoki nginx/Telegram limiti yetarlimi |
| 4 | Admin bot buyruqlari (B19) | egasi qarori | ochiq | ledger STATUS 4-band bilan birga: bot buyruqlari yoki veb-panel |
| 5 | Namunalar (fixtures) hujjatdan qo'lda yozilgan, jonli botdan yozib olinmagan | egasi bilan | ochiq | `TESTING.md` "Haqiqiy namunalarni yozib olish"; shu bilan birga smoke test |
| 6 | Haqiqiy test botga smoke test **ishga tushirilmadi** (`SKIPPED`: env yo'q) | tashqi (token) | blokda | egasi `BOT_SMOKE=1` va test bot tokeni, o'z chat id'si bilan ishga tushiradi |
| 7 | Deploy muhiti: `SET_WEBHOOK_ON_START=1` (yoki qo'lda `setWebhook`), bot guruhlarda administrator bo'lishi (`chat_member` uchun) | deploy/muhit | ochiq | deploy bosqichida |
| 8 | API tomoni (`/internal/users/:id/tree`, `/internal/trees/:id`, `/internal/groups/:id/members`) shartnomasi bu PR'da faqat bot tomonidan tekshirilgan (port formati); haqiqiy API ilovasiga qarshi shartnoma testi `api-coverage` PR'idan keyin | kod | ochiq | API PR'i birlashgach `ledger-contract` kabi test |

## Cheklovlar (halol)
- Mutatsiya isboti shu qoidalarni qamraydi (48 ta); u har bir mumkin bo'lgan xatoni isbotlamaydi.
- Haqiqiy Telegram bilan hech narsa tekshirilmadi: hamma Telegram o'zaro ta'siri soxta port va qo'lda yozilgan namunalar bilan.
- Doimiy baza (hsm) ga tegilmadi; testlar vaqtinchalik embedded PostgreSQL'da, barcha migratsiyalar (0001-0021) bilan.
