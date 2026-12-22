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
| 1 | ~~`successful_payment` da ledger javob bermasa to'lov faqat logda qoladi~~ | yopildi | to'lov qayta urinish navbati (`bot.pending_payments`, migratsiya 0029): pastda "B26" |
| 2 | ~~Til tanlovi xotirada~~ | yopildi | ARCHA.32: `bot.user_state.lang` (pastda) | |
| 3 | ~~Oddiy buyruqlar uchun umumiy tezlik chegarasi (B20)~~ | yopildi | ARCHA.32: 10 buyruq/daqiqa | |
| 4 | ~~Admin bot buyruqlari (B19)~~ | yopildi | ARCHA.30 A2 (veb-panel A3/A4 alohida) | |
| 5 | Namunalar (fixtures) hujjatdan qo'lda yozilgan, jonli botdan yozib olinmagan | egasi bilan | ochiq | `TESTING.md` "Haqiqiy namunalarni yozib olish"; shu bilan birga smoke test |
| 6 | Haqiqiy test botga smoke **ishga tushirilmadi** (`SKIPPED`: env yo'q). Stsenariylar tayyor (B27, pastda), soxta Bot API serverga qarshi o'tdi | tashqi (token) | blokda | egasi `BOT_SMOKE=1`, test bot tokeni va o'z chat id'si bilan ishga tushiradi (`docs/bot/TESTING.md`) |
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
| B22 (ARCHA.56) | /start holatga mos: yangi odam = taklif + "Archamni yasash"; Mini App'ni ochgan, archasi yo'q = "Davom ettirish"; archa tayyor, javob yo'q = "Do'st taklif qilish" (primary, inline ulashish) + "Archamni ochish"; javoblar bor = soni + "Archamni ochish" + taklif. API 700 ms dan sekin yoki ishlamasa = oddiy taklif. 7 til tugmasi o'rniga bitta "🌐 Til: <joriy>" (ro'yxat o'sha xabarda, joriyda ✓, "Orqaga"); menyu tugmasi nomi foydalanuvchi tilida (setChatMenuButton). Bildirishnomalar botda tanlangan tilda (B08). | |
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

## To'lov qayta urinish navbati va smoke harness (B26, B27)
| Id | Imkoniyat | Pul/xavfsizlik |
|---|---|---|
| B26 | `successful_payment` ledgerga o'tmasa yo'qolmaydi: to'lov ledger chaqirilishidan **oldin** `bot.pending_payments` ga yoziladi (migratsiya 0029), keyin bot ichidagi ishchi (`createPayWorker`) qayta urinadi | $ |
| B27 | `BOT_SMOKE=1` haqiqiy bot smoke harness va uning soxta Bot API serverga qarshi nusxasi | |
| B28 | **Marketing manbasi**: `/start src_<kod>` va `ref_<id>` (manba `ref`) birinchi startda API'ga yuboriladi (`recordSource`), `start_pressed` hodisasi `src` ni olib yuradi; `tree_`/`sir_` havolalari o'zgarmadi, guruhda yozilmaydi, API yiqilsa javob to'xtamaydi | |

**Qanday ishlaydi (B26).** Telegram `successful_payment` ni qayta yubormaydi, shuning uchun bot avval qatorni yozadi (`paid:<telegram charge id>`, birlamchi kalit: bir to'lov bir qator), keyin ilgarigidek joyida 3 marta urinadi (0,5+2+5 s). Joyida bo'lmasa foydalanuvchiga "kechikdi" deyiladi va qator navbatda qoladi; ishchi har 5 s da navbatni ko'radi (yangi to'lovga 60 s imkon beriladi, joyidagi urinish tugashi uchun). Qayta urinish: 5 s, 10 s, 20 s ... eng ko'pi 1 soat; **12 urinishdan** keyin (taxminan 5 soat) qator `failed` bo'ladi va egasiga (`OWNER_CHAT_ID`) bitta xabar ketadi (user id va charge id; token va payload yo'q). Xabar yuborilmasa (Telegram uzilgan) keyingi o'tishda qayta uriniladi, `alerted_at` qo'yilgach hech qachon takrorlanmaydi. Ledger charge id bo'yicha idempotent, shuning uchun joyidagi urinish, ishchi, qayta ishga tushirish yoki takroriy yetkazish **ikki marta hisoblamaydi** (testlar haqiqiy ledger bilan balansni tekshiradi).

- **Qayta ishga tushish:** qator "sending" holatida 120 s ijara bilan olinadi; ishchi o'lsa ijara tugagach boshqa nusxa uni oladi. Urinish soni olishda sanaladi, shuning uchun ishchini har safar yiqitadigan qator ham 12 da to'xtaydi.
- **`pre_checkout_query`:** Telegram javobni 10 s ichida kutadi, keyinroq qayta urinish ma'nosiz. Ledger xato bersa bot xavfsiz rad etadi (avvalgidek) va faqat `expired` qatori yozadi (egasi ko'rishi uchun), hech qachon qayta yuborilmaydi.
- **`/health`:** navbat berilsa javobda `paymentQueue: { pending, failed, oldestPendingSeconds, expiredPreCheckout24h }` bor. `ok` hamon faqat bazaga bog'liq (navbat to'lib qolishi botni "o'lik" qilmaydi); `failed > 0` yoki `oldestPendingSeconds` katta bo'lsa egasi ko'rishi kerak.
- **`failed` qatorni qo'lda tiklash:** logda emas, jadvalda to'liq `payload` bor: `select payload from bot.pending_payments where key = 'paid:<charge id>'` natijasini `services/bot/scripts/replay-paid.ts` ga bering (idempotent). Tiklangach qatorni `status = 'done'` ga o'tkazing. Navbat ham ishlamasa (baza yo'q) eski yo'l: logdagi `replay with scripts/replay-paid.ts` qatori.
- **Cheklov:** `done`/`expired` qatorlar hozircha o'chirilmaydi (kichik, audit uchun). Retention (`bot.processed_updates` kabi) keyinroq kerak bo'lsa alohida migratsiya.
- **Tekshirilgan:** `pnpm check`, `services/bot/test/pay-queue.test.ts` (saqlash tartibi, kechikkan ledger, backoff va chegara, egaga xabar, buzuq payload, ishchi o'lishi (ikki holat), takroriy yetkazish, ishchi bilan poyga, ikki ishchi, pre_checkout, /health), SQL testlar (`packages/db/tests/v12_bot_payment_queue_test.sql`, embedded PG), mutatsiyalar `B26-*` (11 ta).
- **Tekshirilmagan:** hsm doimiy bazasiga migratsiya 0029 qo'llanmadi (deployda `migrate` bilan qo'llanadi); `main.ts` ulanishi (pgPayQueue + createPayWorker + egaga xabar) jonli muhitda ishga tushirilmadi, faqat tip tekshiruvi va testlar.

**Smoke harness (B27).** `services/bot/smoke/scenarios.ts`: 6 stsenariy (`/start`; `/start` animatsiya bilan; til almashtirish; `/privacy`; `/stop` va qayta yoqish; `tree_<uuid>` deep link). Ular haqiqiy bot kodi va haqiqiy `grammyTelegram` porti orqali ishlaydi; ledger/API soxta. Ikki joyda yuradi: (1) `test/smoke-harness.test.ts` ichida mahalliy soxta Bot API serverga qarshi (`pnpm check`, token kerak emas), (2) `BOT_SMOKE=1` bilan haqiqiy Telegram'ga qarshi (faqat egasi). Animatsiya stsenariysi `BOT_SMOKE_ANIMATION` bo'lmasa "NOT TESTED" deb chiqadi (o'tdi deb emas).
- **Tekshirilgan:** soxta serverga qarshi 6 stsenariy o'tdi; Telegram rad etsa (403, animatsiya 400) stsenariy **yiqiladi**; noto'g'ri token xato matniga tushmaydi; mutatsiyalar `B27-*` (3 ta).
- **Tekshirilmagan:** haqiqiy Telegram bilan hech narsa (token egasida). Haqiqiy serverda `sendAnimation` uchun file_id/URL qabul qilinishi, `web_app` tugma uslubi (`style`) va callback id lar ancha farq qilishi mumkin: shu uchun egasi ishga tushiradi.

## B29: tilaklar ochildi push'i (W2)
`render` yangi `letters_opened` kindini 7 tilda chizadi (`nLettersOpened` + `{n}` = ochilgan tilaklar soni, `btnOpenWishes` tugmasi -> `?startapp=letters`). `SILENT_KINDS` ovozsiz (`TelegramPort.sendMessage(..., { silent: true })` -> `disable_notification: true`), `STOP_KINDS` `/stop` dan keyin yuborishda ham tekshiriladi, `drain` to'liq paket qaytsa yana oladi (bir o'tishda 200 paketgacha) va ovozsiz xabarlar orasida 40-50 ms kutadi (~25 xabar/soniya). Navbat, qayta urinish va 403 = `blocked` mavjud mantiq. Navbatga yozish va jadval: `docs/worker/STATUS.md` W26.

## B30: /feedback (W4)
`/feedback` (faqat shaxsiy chat, FIELD_KEYS bo'lsa) keyingi matnni support xabari kabi **shifrlab** saqlaydi, mavzu `other` (to'lov yordami `payment` bilan aralashmaydi). Soatiga 5 xabar, to'lov yordamidan alohida hisoblanadi. Egasi `/support` da ko'radi, `/reply <id> <matn>` bilan javob beradi (foydalanuvchi o'z tilida oladi). `/cancel` ikkalasini ham bekor qiladi. Matn 7 tilda (`feedbackAsk`, `feedbackOff`), `/help` da ko'rsatilgan. Egasiga alohida push yo'q: kunlik xulosada "Yordam xabarlari" soni ko'rinadi.
**B19 (kunlik hisobot):** `formatDailyReport` va watcher'ning bir martalik yuborilishi: mutatsiyalar B19-report-*.

## B31: /start to'liq menyu (ARCHA.57)

> **ARCHA.57 G3 (kun soni): SUPERSEDED** 2026-12-21 owner qarori bilan (pastdagi "Kun+soat+daqiqa+soniya" yozuvi). Matn tarix sifatida saqlanadi.
`/start` (shaxsiy chat) har holatda birinchi qatorda `Salom, {ism}!` deydi (Telegram `first_name`, boshqaruv belgilari va bo'shliqlar bitta bo'shliqqa, 32 belgigacha, oddiy matn: parse_mode ham, entity ham yo'q). Asosiy matndan keyin ixtiyoriy ikki qator: `👥` haqiqiy o'yinchilar soni (faqat > 1 000; manba `GET /internal/stats/players` = o'chirilmagan shaxsiy archalar soni; bot xotirasida 10 daqiqa keshlanadi, API yiqilsa oxirgi haqiqiy qiymat, qiymat bo'lmasa qator yo'q) va `⏳` Yangi yilgacha N kun (`status.timezone`, ARCHA.45; zona yo'q bo'lsa Asia/Tashkent; 31-dekabr 00:00 dan va 45 kundan uzoqda ko'rsatilmaydi). Menyu hammaga bir xil: holat tugmasi(lari) + 💌 Maktublar (`startapp=letters`) + 🎯 Ballarim (`startapp=wallet`) + 🎅 Guruhda o'ynash (`group` callback = /qorbobo javobi) + 📢 Yangiliklar (url, @archajon_news) + ❓ Qanday ishlaydi + 🌐 Til. Til ro'yxati va "Orqaga" butun klaviaturani qaytaradi. Mutatsiyalar B31-*.

## B32: til menyusi va "Qanday ishlaydi" o'sha xabarda (ARCHA.58, ARCHA.60)
Til tugmasi /start xabarini **tahrirlaydi** (matnli xabarda `editMessageText`, animatsiyada `editMessageCaption`; `TelegramPort.editMessage`): ro'yxat ochilganda matn "Tilni tanlang:" ga almashadi, "Orqaga" asl matn va to'liq klaviaturani `startView` dan qayta quradi, til tanlanganda o'sha xabar yangi tilda qayta yoziladi va chat menyu tugmasi yangilanadi. Telegram tahrirlashni rad etsa (400: juda eski/topilmadi) eski usul: yangi birinchi xabar + eskisidagi tugmalar olib tashlanadi; "not modified" muvaffaqiyat hisoblanadi, 403 = `BlockedError`. `/lang` o'sha selector (2 ustun, joriy ✓, arabcha alohida qator, "Yopish" = `deleteMessage`), tanlansa xabar "Til almashtirildi" ga aylanadi. "Qanday ishlaydi" (`how`) ham xabarni tahrirlaydi: 5 qadam, tugmalar [holat tugmasi: yaratish / davom ettirish / ulashish (inline) / natijalarni ko'rish] + "Orqaga"; takror bosish yangi xabar yaratmaydi. `/help` guruhlangan (O'yin / Sozlamalar / Yordam), shaxsiy chatda boshida "Qanday ishlaydi" tugmasi (`how:help` / `how:helpback`). Mutatsiyalar B32-*.

## B33: har tilga o'z buyruq nomi va bot profili (ARCHA.65)
Menyu nomlari va tavsiflari `packages/shared/src/commands.ts` (`COMMAND_MENU`: 7 til × 11 kanonik buyruq; shaxsiy 9: start, archa, karta, maktub, ballar, top, lang, help, paysupport; guruh 3: qorbobo, sir, top). `services/bot/src/commands.ts` `aliasCommands` middleware birinchi bo'lib ishlaydi: 0-pozitsiyadagi `bot_command` (`/yolka`, `/tree@bot`, `/AGAC` ...) kanonik nomga (`/archa`) almashadi, qolgan entity'lar siljiydi, shuning uchun mavjud handler'lar barcha tillarga xizmat qiladi; eski o'zbekcha nomlar hamma tilda ishlaydi. Profil (`packages/shared/src/bot-profile.ts`: nom, tavsif ≤ 512, qisqa tavsif ≤ 120, standart menyu tugmasi "Archam") `services/bot/scripts/apply-profile.ts` bilan o'rnatiladi: 7 til + fallback × (setMyName, setMyDescription, setMyShortDescription, setMyCommands all_private_chats va all_group_chats) + default scope, har qiymat getMy* bilan qayta o'qiladi, mos kelmasa exit 1; `--dry-run`, `--skip ballar` (handler hali yo'q bo'lsa). Token faqat env'dan, xato matnida yo'q. Mutatsiyalar B33-*.

## B34: tabrik kartasi bot chatida (ARCHA.61)
`/karta` (va `/start` menyusidagi "Tabrik kartasi" tugmasi, guruhdagi `?start=card` havolasi) shaxsiy chatda: ism (oddiy matn, 24 belgigacha, havola/@/raqam yo'q; yozilgan xabar o'chiriladi) -> kimga (do'st, ona, dada, ustoz, hamkasb, sevgilim, oila) -> dizayn (8 ta: 6 bepul, `gold` va `atlas` ⭐15 bir marta) -> yozuv uslubi (klassik, qo'lyozma, qalin) -> tayyor rasm (worker `card_image`). Hamma qadam bitta xabarda tahrirlanadi, rasm yangi xabar bo'ladi va keyin joyida almashtiriladi.
Tugmalar: 📤 Yuborish (inline `card`: bot yuborgan rasmning file_id'si), 🔄 Boshqa tilak (qo'lda yozilgan 5 tilak aylanadi), ✨ AI tilak, ✏️ Ismni o'zgartirish, 🎨 Dizayn, 🎬 Animatsiya, Pro uchun 🏷 Belgi (yoqiq/o'chiq).
- **Pul qoidalari bot'da emas, API'da** (`/internal/users/:id/card/*`, HMAC): rasm bepul; animatsiya = ledger `card_video` (1-chisi bepul, keyin 2 ball, Pro to'lamaydi); AI tilak = 3 bepul/kun (hisoblagich botning `bot.user_state.data.cardAi`, Toshkent kuni) keyin `card_ai_wish` 1 ball; premium dizayn = Stars hisob-faktura (`card_design_<id>`, ledger yozuvi `entitlements`), egasi bo'lmasa 403. Bot hech qachon o'zi to'lov yechmaydi.
- **Moderatsiya:** ism va tilak `core.text_blocked` dan o'tadi; AI tilak tugagach API yana tekshiradi, bloklangan bo'lsa ko'rsatilmaydi va ball qaytariladi (`rejected`).
- **Viral belgi:** rasmning burchagida `@archajon_game` va izohda `t.me/archajon_game?start=src_card`; standart yoqiq; faqat Pro o'chira oladi (Pro tugasa belgi qaytadi).
- **CARD_AI_WISH:** `✨ AI tilak` tugmasi faqat `CARD_AI_WISH=1` bo'lganda ko'rinadi. Worker'da `OPENAI_API_KEY`/`GEMINI_API_KEY` bo'lmaguncha `0` (hsm'da hozir kalit yo'q).
- **CARD_CHAT=0** karta oqimini o'chiradi (`/karta` yana faqat Mini App tugmasi).
- **Tekshirilgan:** `services/bot/test/card.test.ts` (68 test), `card-ports.test.ts` (14), mutatsiyalar `B34-*`.
- **Tekshirilmagan:** haqiqiy Telegram'da media tahrirlash (`editMessageMedia`), `style` tugmalari va inline cached photo: jonli sinovda.
## B35: ballar chatda (ARCHA.62 B1, B2, B7)
`/start` menyusidagi "🎯 Ballarim" endi Mini App emas, chatda ekran ochadi (`services/bot/src/points.ts`, `d.points` berilganda; berilmasa eski Mini App tugmasi qoladi). Har ekran bosilgan xabarni **tahrirlaydi** (animatsiyali birinchi xabarda sarlavha), "‹ Orqaga" va "Do'st taklif qilish" (inline) har ekranda; API sekin/yiqilgan bo'lsa o'sha xabar qisqa "qayta urinish" ekraniga aylanadi. Ekranlar: Bosh (balans, do'stlardan, Pro, 5 paket narxi), Sarflash (Pro 30 kun = 60 ball, hamma archa/karta dizaynlari shu yerning o'zida: tasdiq ekrani + har ekranga yangi kalit; qolgan 7 narsa kontekst talab qilgani uchun Mini App'da ochiladi, ball yechilmaydi), Ball sotib olish (5 paket -> ledger Stars invoice havolasi -> to'lov tugmasi; ball faqat tasdiqlangan to'lovdan keyin, mavjud `successful_payment` oqimi), Do'stga yuborish (miqdor tugmalari 1/5/10/25/50, Telegram `request_users` tanlagichi, `request_id` = miqdor, `users_shared` -> ledger transfer, kuniga 50), Marafon, Reyting (2 tab, 10 tadan sahifa, "mening o'rnim", to'liq reyting Mini App'da), Qoidalar. 54 yangi matn (`pts*`, `btnPts*`) 7 tilda. Istisno: do'st tanlagichi reply-klaviatura bo'lgani uchun alohida xabar (inline xabarga qo'yib bo'lmaydi); natija yangi xabar sifatida keladi.
Dalil: `services/bot/test/points.test.ts` (27 test), mutatsiya `B35-*` (22 ta). Cheklov: kk/tg/tr/ar matnlari ona tili ko'rigidan o'tmagan.
Qo'shimcha: `/ballar` buyrug'i (kanonik nom, ARCHA.65 til taxalluslarini shunga o'giradi) bosh ekranni alohida xabar sifatida ochadi; mutatsiya `B35-command`.
## B36: maktublar qutisi chatda (ARCHA.63)
`/maktub` (shaxsiy chat) va ARCHA.57 menyusidagi "💌 Maktublar" tugmasi endi Mini App'ni emas, **chat xabarini** ochadi (menyuda xabar joyida tahrirlanadi, "Orqaga" birinchi xabarni qaytaradi; guruhda /maktub eskicha Mini App havolasi). Kod: `src/letters.ts` (barcha ko'rinishlar), `src/drafts.ts` (qoralama), `bot.ts` faqat ulaydi. Ma'lumot API'dan: `POST /internal/users/:id/letters` (bir eshik, `op` bilan; qoidalar `/v1` bilan bir xil, `services/api/src/letters-core.ts`).
- **Holat xabari (M2):** maktublar soni, Yangi yilgacha kun+soat (muddat egasining vaqt mintaqasidagi 1-yanvar 00:00, sana ham yoziladi), oxirgi ishora (bosh harf + chiqqan so'zlar), qisqa yo'riqnoma, bugun qolgan limit; holatlar: bo'sh / bor (yopiq) / ochilish kuni (24 soat) / ochilgan; tugmalar [📬 Qutim] [✍️ Maktub yozish] [✉️ Yuborilganlar] [🔗 Havolamni ulashish] + Orqaga. Archasi yo'q odamga "avval archa yarating" + Mini App tugmasi.
- **Qutim (M1/M4/M9):** yangi tepada, raqam yozilgan tartibda (№1 = eng eskisi), sahifada 5 ta; yopiq maktubda faqat ishora va sana, ochiqda muallif va matn; har yopiq maktub uchun [🔓 №k] -> narx so'raladi (**so'rash hech narsa yechmaydi**): 3 ball yoki ⭐15 (invoys havolasi, url tugma); hammasi uchun [🔓 Hammasini ochish]: 10 ball yoki ⭐39. Har maktub uchun [🚫 №k] muallifni bloklaydi, yana bosish blokdan chiqaradi.
- **Yuborilganlar (M6):** kimga (yashirin ism = "Anonim", o'ziga = "o'zim"), sana, holat (🔒 muhrlangan, ochilish sanasi / 📩 ochilgan / 📩 egasi muddatdan oldin ochgan), matnning boshi; faqat muhrlangan va o'ziga bo'lmagan maktubda [🗑 №k] (tasdiq bilan).
- **Yozish (M1/M4/M5/M8):** [✍️ Maktub yozish] -> "Kimga yozamiz?" (siz bilan ikki tomonlama o'ynaganlar: siz taxmin qilgan archa egalari va sizning archangizga taxmin berganlar, eng ko'pi 8, bloklaganlar ko'rinmaydi) + [🙋 O'zimga] -> bot matn so'raydi (muallifga ishora qoidasi oldindan aytiladi: avval ism bosh harfi, keyin har 3 kunda bitta so'z, ko'pi 3) -> odam oddiy xabar yozadi (500 belgigacha; yana yozsa almashadi) -> ko'rib chiqish + [🔒 Muhrlash]. Qoralama `bot.user_state` da (`step = letter:<archa|self>`, matn `data.letterText`), 30 daqiqa yashaydi, /cancel yoki [✖️ Bekor qilish] o'chiradi; buyruq (/help ...) qoralamani yutmaydi. Limit tugasa yozishdan oldin aytiladi (qachon yangilanishi odamning vaqt mintaqasida), serverdagi rad (`LETTER_LIMIT_DAY/TREE`, `BLOCKED`) qoralamani o'chirib tushuntiradi, vaqtincha xato qoralamani saqlaydi.
- **Push (M3):** `letter_received` har maktubga bittadan: "Senga yangi maxfiy maktub keldi! Ishora: Z…" (yashirin ism bo'lsa ishorasiz) + [📬 Qutim]; matn va muallif **hech qachon** yo'q (payload'da faqat bosh harf). Navbatda oddiy (ovozli) bildirishnoma: /stop, `notify_all` va `notify_letters` sozlamasi hisobga olinadi (yuborish paytida ham), kuniga 3 ta limit va tinch soatlar amal qiladi; til `langOf`.
- **Tekshirilgan:** `services/bot/test/letters.test.ts` (40 ta) + `notifier.test.ts` (1 yangi); mutatsiyalar `B36-*` (20 ta); `pnpm bot:coverage --strict`.
- **Tekshirilmagan / cheklov:** invoys havolasi har "ochish" so'rovida olinadi (ledger bir soatga qayta ishlatadi); Stars to'lovidan keyin ro'yxatni o'zi yangilamaydi (odam Qutim'ni qayta ochadi); "Kimga yozamiz" faqat chatdagi odamlar, havolasi bor har kim Mini App yoki havola orqali yoza oladi.


## B37: karta qo'shimchalari (ARCHA.64 K1, K2, K4, K6)
- **Imzo (K1):** karta tagida "Hurmat bilan, {Telegram ismi}" (7 tilda; ism faqat harf/raqam/probel/tutuq, 24 belgi, harfdan boshlansa). ✏️ O'zgartirish -> 👤 Qabul qiluvchi ismi / ✍️ Imzo (boshqa ism, imzosiz, Telegramdagi ismim).
- **O'z tilagi (K2):** ✍️ O'z tilagim: bepul, 200 belgigacha, havola va @username rad (bot va API ikkalasida), `core.text_blocked` API'da; rad etilsa eski tilak qoladi. Yozilgan xabar chatdan o'chiriladi.
- **12 dizayn (K4):** 6 bepul + 6 premium (gold, atlas, diamond, neon, aurora, suzani). Bitta to'lov hammasini ochadi: 3 ball (`all_card_designs`, Pro'da bor) yoki ⭐12 (`card_design_all`). Eski gold/atlas egalari saqlanadi.
- **Shrift (K6):** 3 uslub (Klassik / Qo'lyozma / Oddiy); tanlashdan oldin tanlangan dizaynda qabul qiluvchi ismi bilan kollaj (`card_fonts` job, bepul); chiqmasa oddiy matnli savol. Tayyor kartada 🔤 Shrift.
- **Tekshirilgan:** `services/bot/test/card.test.ts`, mutatsiyalar `B37-*`. **Tekshirilmagan:** haqiqiy Telegram'da kollaj va ball bilan ochish: jonli sinovda.

## B38: animatsiya namunasi (ARCHA.64 K3)
🎬 Animatsiya: Pro va 1-chi (bepul) animatsiya to'g'ridan-to'g'ri to'liq video. Qolganlarga avval `card_preview` (3.5 s, 360x540, ovozsiz, suv belgisi "NAMUNA · ARCHAJON", past sifat) va ikki tugma: 🪙 2 ball (`c:vfull`: API 2 ball yechadi, namuna o'chadi, to'liq video keladi) va ⭐8 (hisob-faktura havolasi: `card_video_pack` 8 Stars -> 2 ball, to'lovdan keyin 🪙 ni bosing). Pul faqat API/ledger orqali, kalit har bosishga xos.
Tekshirilgan: `services/bot/test/card.test.ts`, mutatsiyalar `B38-*`. Tekshirilmagan: haqiqiy Telegram'da namunani ko'rish: jonli sinovda.

## B39: AI portret (ARCHA.64 K7)
`/karta` birinchi ekranida "🤖 AI portret" (faqat `CARD_AI_PORTRAIT=1`: worker'da `OPENAI_API_KEY`/`GEMINI_API_KEY` bo'lganda; hsm'da hozir kalit yo'q, shuning uchun `0` va tugma yashirin). Oqim: 4 uslub namunasi albomi (`services/bot/assets/portrait/*.jpg`) + "O'zim yozaman" (200 belgi, havola/@ rad) -> ROZILIK qatori (selfi faqat portret uchun, natija tayyor bo'lgach 24 soat ichida o'chadi) -> selfi so'raladi -> API saqlagandan KEYIN "selfi qabul qilindi" (foto kelmasa yoki saqlanmasa aytilmaydi; matn yozilsa "rasm yuboring") va [🪙 6 ball] / [⭐25 -> 6 ball] -> `card_portrait` job -> natija rasm. Selfi xabari chatdan o'chiriladi.
Tekshirilgan: `services/bot/test/card.test.ts`, `card-ports.test.ts`, mutatsiyalar `B39-*`. Tekshirilmagan: haqiqiy rasm provayderi va Telegram'da albom/selfi (kalit yo'q).

## B40: guruh o'yini "Kim yaxshi biladi" (egasi qarori 81, 2026-12-20)
Guruhda `/qorbobo` (yoki botni `?startgroup=qorbobo` bilan qo'shganda Telegram yuboradigan `/start qorbobo`) lobbini ochadi: [✋ Men ham] [▶️ Boshlash] (3+ kishi, boshlovchi yoki guruh admini). 5 raund, har biri boshqa odam haqida (5 kishidan kam bo'lsa aylanib qaytadi); tanlangan odam to'g'ri variantni o'sha 4 tugmadan yashirin belgilaydi (boshqalarga toast), keyin 30 soniya taxmin; natija o'sha xabarda tahrirlanadi, har raund yangi xabar. Savollar: odamning o'z archasi bo'lsa shundan, bo'lmasa bank (guruhni ochgan odamning tili). Holat Postgres'da (`bot.group_games*`, migratsiya 0056), 2 soniyalik sweeper muddatlar, 10 daqiqa harakatsizlik va qayta ishga tushishdan keyingi tiklashni bajaradi. Ball: 1/2/3-o'rin +5/+3/+1, ledger sababi `group_game`, kalit `groupgame:<o'yin>:<odam>`, kuniga bir guruhdan bitta ballik o'yin va bir odamga bitta mukofot (UTC kun), ledger'da 5/kun zaxira limit. Shaxsiy chatda "🎅 Guruhda o'ynash" raqamlangan qadamlar bilan tushuntiradi.
Spetsifikatsiyada yo'q, texnik qaror: tanlangan odam 120 soniyada belgilamasa raund o'tkazib yuboriladi (aks holda o'yin 10 daqiqa qotib qolardi); ball olmagan (hech narsa topmagan) odam mukofot olmaydi; o'yin tugamay 10 daqiqa harakatsiz qolsa ball yo'q; tugagan o'yinlar 30 kundan keyin o'chiriladi; hisobdan o'chirishda ism `[deleted]` bo'ladi.
Tekshirilgan: `services/bot/test/group-game.test.ts` (28 test: lobbi, raund, taymaut, tenglik, kunlik limitlar, idempotent to'lov, qayta urinish, qayta ishga tushish, poyga), `services/api/test/group-game-internal.test.ts`, `services/ledger/test/group-game.test.ts`, `packages/db/test/group-game-sql.test.ts`, `packages/shared/test/group-game.test.ts`. Tekshirilmagan: haqiqiy Telegram guruhida (egasi qoidasi: haqiqiy odamlarga yozilmaydi).

## Kun+soat+daqiqa+soniya sanog'i (2026-12-21 owner qarori, ARCHA.57 G3 ni almashtiradi)

G3 (kun soni, ARCHA.57) saqlanadi; ushbu qaror uni bekor qiladi: Yangi yilgacha qolgan vaqt **kun + soat + daqiqa + soniya** ko'rinishida, hamma joyda. Hisob 1 yanvar 00:00 ga, odamning o'z vaqt mintaqasida.

- Umumiy yordamchi: `packages/shared/src/countdown.ts` (`countdownParts`, `newYearMs`, `countdownText`); nol va manfiy qiymat yo'q.
- 7 tilda so'z shakllari (`PLURALS`, arab tilida to'liq shakllar).
- Bot: `/start` matni va maktub ro'yxati (`ltCountdown`) to'rt qismni yuboriladigan paytda aniq ko'rsatadi; taymer bilan xabar tahrirlanmaydi.
- Sinovlar: `packages/shared/test/countdown.test.ts` (zona chegarasi, 1 kundan kam, 1 daqiqadan kam, Yangi yildan keyin).
- Mini App jonli sanog'i: saqlangan zona bo'yicha, har soniyada yangilanadi (`apps/miniapp/src/screens/home/countdown.ts`; qaror 35 ning qurilma zonasi bekor).
- Muhrlangan tabrik (`grSealed`): sana o'rniga ochilishigacha qolgan to'rt qism; bot matni yuborilgan paytda aniq (bot xabari jonli yangilanmaydi). Banner: kun raqami yo'q, vaqt izohda.
