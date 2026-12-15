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
| B19 | **Endi qurilgan (ARCHA.30 A2):** egasi buyruqlari (`/admin /refunds /flags /user /ban /unban /reports /appeals /support /stats /flags_on /flags_off /promo /broadcast /system`), tugmali qarorlar, pushlar, kunlik xulosa; faqat `OWNER_CHAT_ID`, shaxsiy chat; to'liq tavsif: `docs/admin/STATUS.md` | $ |
| B20 | Buyruqlar uchun umumiy tezlik chegarasi: **qurilgan** (ARCHA.32, pastda) | $ |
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
| 2 | ~~Til tanlovi xotirada~~ | yopildi | ARCHA.32: `bot.user_state.lang` (pastda) | |
| 3 | ~~Oddiy buyruqlar uchun umumiy tezlik chegarasi (B20)~~ | yopildi | ARCHA.32: 10 buyruq/daqiqa | |
| 4 | ~~Admin bot buyruqlari (B19)~~ | yopildi | ARCHA.30 A2 (veb-panel A3/A4 alohida) | |
| 5 | Namunalar (fixtures) hujjatdan qo'lda yozilgan, jonli botdan yozib olinmagan | egasi bilan | ochiq | `TESTING.md` "Haqiqiy namunalarni yozib olish"; shu bilan birga smoke test |
| 6 | Haqiqiy test botga smoke test **ishga tushirilmadi** (`SKIPPED`: env yo'q) | tashqi (token) | blokda | egasi `BOT_SMOKE=1` va test bot tokeni, o'z chat id'si bilan ishga tushiradi |
| 7 | Deploy muhiti: `SET_WEBHOOK_ON_START=1` (yoki qo'lda `setWebhook`), bot guruhlarda administrator bo'lishi (`chat_member` uchun) | deploy/muhit | ochiq | deploy bosqichida |
| 8 | API tomoni (`/internal/users/:id/tree`, `/internal/trees/:id`, `/internal/groups/:id/members`) shartnomasi bu PR'da faqat bot tomonidan tekshirilgan (port formati); haqiqiy API ilovasiga qarshi shartnoma testi `api-coverage` PR'idan keyin | kod | ochiq | API PR'i birlashgach `ledger-contract` kabi test |

## Cheklovlar (halol)
- Mutatsiya isboti shu qoidalarni qamraydi (48 ta); u har bir mumkin bo'lgan xatoni isbotlamaydi.
- Haqiqiy Telegram bilan hech narsa tekshirilmadi: hamma Telegram o'zaro ta'siri soxta port va qo'lda yozilgan namunalar bilan.
- Doimiy baza (hsm) ga tegilmadi; testlar vaqtinchalik embedded PostgreSQL'da, barcha migratsiyalar (0001-0021) bilan.

## ARCHA.32: birinchi /start tajribasi (B03, B20, B22-B25)
| Id | Imkoniyat | Pul/xavfsizlik |
|---|---|---|
| B20 | **Endi qurilgan:** buyruqlar uchun umumiy chegara, 10 buyruq/daqiqa/foydalanuvchi (`bot.hit_rate_limit`, kalit `cmd:<id>`), ortiqchasi jim; `is_bot` rad etiladi | $ |
| B22 | Birinchi xabar: 1-2 jumlali qiymat taklifi, katta primary "Archamni yasash" (web_app), "Qanday ishlaydi" (3 qadam), til tugmalari (uz, ru, en, kk, tg), `START_ANIMATION` bo'lsa `sendAnimation` (xato bo'lsa matn); `tree_<uuid>` salomlashuvi egasining ismi bilan va "Taxmin qilish"; takroriy /start bir xil | |
| B23 | `/stop` = hamma qiymatli bildirishnomani o'chiradi, bitta tugma bilan qayta yoqiladi; `/privacy` = siyosat + eksport/o'chirish tugmalari | $ |
| B24 | Ban: bitta qisqa neytral xabar + apellyatsiya tugmasi, faqat /privacy va /help; to'lov (pre_checkout, successful_payment) hech qachon to'sqinlik qilinmaydi | $ |
| B25 | Voronka hodisalari botdan: `start_pressed` (plain/deep_link/referral), `language_changed`, `notifications_opt_out` | |

**Til doimiyligi (B03):** til `bot.user_state.lang` ga yoziladi (yangi jadval kerak bo'lmadi, jadval 0009 da bor), `step` (to'lov yordami) tegilmaydi. Hamma foydalanuvchi avval **o'zbekcha** ko'radi (Telegram klient tili e'tiborga olinmaydi), tanlagandan keyin tanlangani. API ham xabardor qilinadi (`POST /internal/users/:id/language`), hisobi bor bo'lsa bildirishnomalar shu tilda keladi. Qayta ishga tushirishdan keyin ham saqlanadi (test: yangi bot nusxasi).

**/stop va bildirishnoma qoidalari:** bot o'zining kalitini `bot.user_state.data.notifyOff` da saqlaydi (hisobi yo'q odam uchun ham ishlaydi) va API ga ham yuboradi (`user_settings.notify_all`, hisob bo'lsa). Navbatdagi bildirishnoma yuborish vaqtida `isOff` tekshiriladi: faqat qiymatli turlar (`guess_received`, `gift_received`, `job_done`) `cancelled` bo'ladi; moderatsiya, eksport, refund xabarlari **har doim** keladi. Kuniga ko'pi bilan 3 ta va tinch soatlar 22:00-08:00 (mahalliy vaqt) migratsiya 0025 da bazada (`core.notifications_quiet`, 4-chisi ertangi kunga suriladi, tashlanmaydi); worker o'zgarishi kerak bo'lmadi.

**Animatsiya:** `START_ANIMATION` (Telegram file_id yoki https URL, standart yo'q). Yo'q bo'lsa yoki Telegram rad etsa matnli xabar yuboriladi. file_id ni avtomatik keshlash qurilmagan: egasining media oqimi tayyor file_id ni beradi.

**Voronka (B25):** bot hodisani API ga yuboradi, id ni anonim kalitga (`ANON_PEPPER`, API muhitida) aylantirish va yozish API da; bot Telegram id ni analitikaga hech qachon bermaydi. `ANON_PEPPER` yo'q bo'lsa hodisalar yozilmaydi.

### Ochiq ishlar (ARCHA.32)
| # | Ish | Turi | Nima kerak |
|---|---|---|---|
| 1 | Mini App onboarding ekranlari (rozilik katakchalari, yosh, davlat) | kod (Mini App) | API da kerakli endpoint **yo'q**: `POST /v1/me/consents` (`core.user_consents`, `source='miniapp'`, versiya), yosh oralig'i va davlatni saqlash (`PUT /v1/me` hozir faqat region va til); `consent_given` va `age_band` hodisalari (sxema tayyor: `packages/shared/src/funnel.ts`) shu endpointlardan yoziladi |
| 2 | `first_share` hodisasi | kod | ulashish tasdig'i yo'q: botda `chosen_inline_result` (`ALLOWED_UPDATES` ga qo'shish) yoki Mini App `shareMessage` natijasi kerak |
| 3 | `ref_<id>` start parametri | egasi qarori | faqat `source=referral` deb sanaladi; haqiqiy referal hozir daraxt havolasi orqali (`referrer_id`). `ref_` ni API ishlatishi kerakmi |
| 4 | Til Mini App ga o'tmaydi | kod | odam botda til tanlaydi, hisob esa keyin Telegram tili bilan ochiladi (`/v1/auth` faqat insertda yozadi). Yechim: Mini App birinchi ochilganda tilni botdan so'raydi yoki web_app URL ga `lang` qo'shiladi |
| 5 | Mini App sozlamalarida "bildirishnomalar" tugmasi | kod | u `user_settings.notify_all` ni yozadi, bot esa o'z kalitini ham o'qiydi: ikkalasini bitta joyga olish kerak (masalan Mini App botning ichki endpointini chaqiradi) |
| 6 | Funnel hodisalarining kunlik jamlanishi | worker | `analytics.rollup_day` hozir faqat `dau` ni sanaydi; har `<nom>.v1` bo'yicha hisob qo'shish worker sessiyasida (bu PR `services/worker` ga tegmadi) |

## ARCHA.30 A2: egasi buyruqlari (B19)
Bot admin kuchiga ega emas: u egasining id'sini API'ga aytadi, **rolni, matritsani, sababni, tasdiqni va limitni API hal qiladi** (`docs/admin/STATUS.md`). Bot tomonida: `src/admin.ts` (buyruqlar, tugmalar, push kuzatuvchisi), `src/admin-port.ts` (HMAC port), `src/admin-internal.ts` (API so'raydigan support marshrutlari). Egasi bo'lmagan odam yoki guruhdagi egasi uchun bu buyruqlar yo'q kabi (oddiy "noma'lum buyruq" yoki jimlik). `bot.on('callback_query')` dan oldin `adm:*` tugmalari ro'yxatdan o'tadi; token 64 baytdan oshmaydi. Testlar: `test/admin.test.ts` (31 ta); mutatsiyalar: `B19-*` (11 ta).
