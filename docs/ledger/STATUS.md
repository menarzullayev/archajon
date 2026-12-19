# Holat: DB sxemasi va ledger (feat/ledger-full, 2026-12-15)

**Xulosa: kod va testlar tomoni tugagan (ledger coverage 196/196 katak, 59/59 mutatsiya ushlangan). Tugamagan, N=9 ta ish qolgan: 3 tasi doimiy bazaga/ega qaroriga, 3 tasi boshqa funksiyalar (frontend, dizayn/AI chaqiruvchilari, admin vositasi), 3 tasi tashqi (advokat, hsm cheklovi, marafon hisoblash logikasi).**

## Nima tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm ledger:coverage --strict` | `LEDGER COVERAGE COMPLETE`, 196/196 qo'llaniladigan katak dalilli |
| `node packages/db/scripts/mutate-ledger.mjs` | 59/59 mutatsiya ushlandi (har biri ishga tushirilgan; hisobot `mutation-report.json`) |
| `pnpm check` | shared 22, content 77, db 16, bot 74, ledger 127 (+1 ataylab o'tkazilgan: kechikish testi), worker 149, api 114: hammasi o'tdi |
| `bash packages/db/scripts/run-sql-tests.sh` (hsm PG18) | V7 LEDGER/SPEND/SUBSCRIPTION/RECONCILIATION/FRAUD/REWARDS PASS, xato yo'q |
| `LEDGER_LATENCY=1 vitest run test/latency.test.ts` | 1M hisob + 3M yozuvda p99 < 35 ms, xato 0 (jadval: `TESTING.md`) |
| Hajm + yuklama (`run-volume-test.sh`, LOAD=1) | oldingi sessiyada PASS (28 reja tekshiruvi; apply_entry 747-1636 tps). Migratsiya 0017-0021 dan keyin qayta **ishga tushirilmadi** |

## Fazalar (PLAN.md)
| Faza | Holat | Dalil |
|---|---|---|
| F0 o'lchov | tugagan | `ledger-coverage*.mjs`, `coverage.json` |
| F1 invoice | tugagan | 0017, `invoices.test.ts` |
| F2 sarf | tugagan | 0018, `spend.test.ts` |
| F3 Pro hayoti | tugagan | 0019, `subscriptions.test.ts` |
| F4 yaxlitlik | tugagan | 0020, `ledger-integrity.test.ts`, `integrity.test.ts` |
| F5 refund so'rovi | tugagan | `refund-requests.test.ts` (poygalar bilan) |
| F6 iqtisod (promo, transfer, mukofot, o'qish) | tugagan | 0021, `economy.test.ts`, `rewards.test.ts` |
| F7 yuk/poyga/mutatsiya | tugagan | `load-race.test.ts`, `latency.test.ts`, `mutations.json` |
| F8 yopish | qisman | hujjat/diagramma/ARCHA.23 tayyor; PR ochilmagan, doimiy bazaga qo'llanmagan |

## Qarorlar D1-D8 (ARCHA.22)
Hammasi amalga oshgan: D1 invoice ledger yaratadi, D2 debet-birinchi + kompensatsiya, D3 Pro = standart dizaynlar + reklamasiz + navbat (AI chiqarilgan), D4 firibgarlik = bayroq + qattiq limit, D5 egaga bot xabari + kunlik Telegram solishtirish, D6 transfer V1 da (kuniga 50), D7 refund = ishlatilmagan ball, 7 kun, admin tasdig'i, D8 ledger yagona yozuvchi.

## Ochiq ishlar (barchasi, turi bo'yicha)
| # | Ish | Turi | Holat | Nima kerak |
|---|---|---|---|---|
| 1 | Migratsiya 0017-0021 doimiy hsm bazasiga (hozir 0001-0016 qo'llangan; bu sessiyada qayta tekshirilmadi) | doimiy bazaga qo'llash | ochiq | egasining aniq "ha"si, avval `pg_dump`, ssh-tunnel orqali migrator |
| 2 | PR ochish va birlashtirish | egasi hal qiladi | ochiq | PR ochaman; birlashtirishni siz aytasiz |
| 3 | Hajm/yuklama testini 0017-0021 bilan qayta yurgizish | tekshiruv | ochiq | `LOAD=1 run-volume-test.sh` (hsm, ~15 daqiqa) |
| 4 | Admin vositasi: refund tasdiqlash, fraud-bayroq ko'rish, `admin_adjust` | admin paneli | ochiq | qaror: bot buyruqlari yoki veb-panel. Hozir faqat HMAC bilan himoyalangan ichki endpointlar |
| 5 | Dizayn tanlash va AI buyurtma chaqiruvchilari (`/v1/spend`), AI xatosida `refundSpend` | boshqa funksiya | ochiq | funksiyalar qurilganda; ledger tomoni tayyor va testlangan |
| 6 | Marafon natijalarini hisoblash va `closed` ga o'tkazish (rank/score) | o'yin logikasi | ochiq | ball hisoblash qoidasi qarori; to'lov (worker) tayyor |
| 7 | Huquqiy ko'rib chiqish (maxfiylik siyosati, refund bandi) | advokat | ochiq | `legal/REVIEW-PACKET.md` advokatga |
| 8 | ClamAV hsm'da ishlamaydi (server cheklovi) | tashqi | blokda | aylanib o'tilmaydi; boshqa host yoki cheklov o'zgarishi |
| 9 | Ish muhiti: worker/ledger/api/bot uchun env (`OWNER_CHAT_ID`, `INTERNAL_HMAC_KEY`, `LEDGER_URL`, `BOT_TOKEN`, sxema DB URL'lari), webhook `allowed_updates` ga `chat_member` | deploy | ochiq | deploy bosqichida; `OWNER_CHAT_ID` yo'q bo'lsa ogohlantirish jadvallari ataylab yiqiladi |

Butun baza bo'yicha (LIST-COVERAGE.md): baza bandlari yopilgan; OCHIQ qolganlar: 11 va 63 (hozir yuqoridagi 3-band bilan yopiladi), 45 replika (hujjatlangan, kerak emas), 96 RLS (ataylab ishlatilmaydi), 109 backup tekshiruvi (haftalik avtomat ishlaydi), 120 keyset-sahifalash (API hali `offset` ishlatadi, kod ishi).

## Tavsiya etilgan tartib
1. PR (men). 2. Migratsiya 0017-0021 doimiy bazaga + hajm testi (sizning "ha"ingizdan keyin, men). 3. Qaror: admin vositasi turi (4) va marafon qoidasi (6). 4. Funksiyalar (5) qurilganda ledger shartnomasini ishlatish. 5. Advokat (7) ni parallel boshlash, u kod ishiga bog'liq emas.

## Cheklovlar (halol)
- Mutatsiya isboti shu qoidalarni qamraydi (59 ta); u har bir mumkin bo'lgan xatoni isbotlamaydi.
- Kechikish natijalari dasturchi kompyuteridagi embedded PostgreSQL uchun, ishlab chiqarish va'dasi emas.
- Doimiy bazadagi migratsiyalar holati yozuvlardan olingan, bu sessiyada tekshirilmadi.

## ARCHA.30: ledger admin tomoni (L28)
Yangi HMAC marshrutlar: `GET /v1/reports/subscriptions`, `GET|POST /v1/promo-codes`, `POST /v1/promo-codes/:code/deactivate`, `POST /v1/prices/sync`. Har o'zgarish `ledger.audit_log` ga yoziladi (`promo_create`, `promo_deactivate`, `prices_sync`). `prices/sync` katalogni faqat ledger **chiqarilgan** `PRICES_VERSION` ga tenglashtiradi (boshqa versiya = `PRICES_VERSION_MISMATCH`), eski qatorni yopib yangisini ochadi (tarix saqlanadi, ustma-ust tushmaydi). Qo'lda ball uchun yangi marshrut kerak bo'lmadi: mavjud `POST /v1/entries` (`admin_adjust`, auditlanadi). Testlar: `test/admin-endpoints.test.ts` (9 ta); mutatsiyalar `AD16-*` (`docs/admin/mutations.json`).

## L31: bepul kunlik berishlar (W7, ARCHA.51c, migratsiya 0037)
`daily_gift` va `daily_task` sabablari: faqat kredit, `POST /v1/entries` orqali, zaxira `earn_limits` (30/12 va 12/2). Ledgerda bitta balans; bepul/pullik farqi sabab bo'yicha (qarang `docs/ledger/RETENTION-DESIGN.md`, 4-bo'lim). `GET /v1/referrals/:userId`: taklif kreditlari soni va balli.

## L32: tabrik kartasi pullari (ARCHA.61)
Migratsiya 0039: `card_ai_wish` 1 ball, `card_video` 2 ball (1-chisi bepul, `card_video_free_used` belgisi greeting videosiniki bilan aralashmaydi), `card_design_gold` va `card_design_atlas` ⭐15 (`design_unlock` turi). `POST /v1/invoices` premium dizayn uchun hisob-faktura ochadi (bepul/noma'lum dizayn 404), to'lov `entitlements` ga `stars` manbasi bilan yoziladi va javobda `design` qaytadi, qaytarilsa dizayn olib qo'yiladi.
Tekshirilgan: `services/ledger/test/card.test.ts` (11 test), mutatsiyalar `L32-*`.
## L34: maktubni muddatdan oldin ochish (ARCHA.63 M9, migratsiya 0042)
Narxlar `ledger.price_catalog` da (`packages/shared/src/prices.ts` bilan bir xil, `PRICES_VERSION` 2026-12-16.1): `letter_unlock` 3 ball (bor edi), `letters_unlock_all` 10 ball, Stars: `letter_unlock_stars` ⭐15 va `letters_unlock_all_stars` ⭐39 (yangi `kind = 'letter_unlock'`, faqat `stars`). `POST /v1/spend` `letters_unlock_all` (sabab `spend_letter_unlock`, `ref` shart). `POST /v1/invoices` `letter_unlock_stars {ownerId, letterId}` / `letters_unlock_all_stars {ownerId}`: narx katalogdan, invoys `meta` da egasi va maktub; bir xil ochiq invoys qayta beriladi, boshqa maktub boshqa invoys. To'lov (`/v1/stars/paid`) `stars_payments.kind = 'item'` va **bitta** outbox hodisasi `letter.unlock_paid.v1` yozadi (takroriy yetkazish yangisini yozmaydi); maktubni worker ochadi (W29). Qaytarish (`/v1/stars/refund`) Stars'ni Telegram orqali qaytaradi va `payment.refunded.v1` yozadi; gift buyurtmasiga tegmaydi; **ochilgan maktub qayta yopilmaydi** (o'qilgan matnni qaytarib bo'lmaydi): bunday qaytarishni egasi qo'lda hal qiladi.
- **Tekshirilgan:** `services/ledger/test/letters.test.ts` (13 ta), mutatsiyalar `L34-*` (4 ta).


## L35: premium dizaynlar bitta to'lov bilan (ARCHA.64 K4)
Migratsiya 0043: `card_design_all` (⭐12, `design_unlock`), yakka `card_design_gold/atlas` qatorlari yopildi (`valid_to`); ochiq hisob-faktura eski narxda to'lanadi, egalik saqlanadi. Ball yo'li: ledger `all_card_designs` (3 ball, o'zi egalik beradi, Pro'da bor). Hisob-faktura nomi 7 tilda (`CARD_TEXT64.packTitle`). `jobs.enqueue` imzo, 12 dizayn va `card_fonts` ni biladi.
Tekshirilgan: `services/ledger/test/card.test.ts`, `services/worker/test/enqueue.test.ts`, mutatsiyalar `L35-*`.

## L36: animatsiya uchun kichik Stars paketi (ARCHA.64 K3)
Migratsiya 0044: katalogda `card_video_pack` (points_pack, 2 ball, ⭐8); hisob-faktura va to'lov mavjud points_pack yo'lidan o'tadi (kod o'zgarmadi), `prices/sync` `ACTION_PACKS` ni ham yuritadi. Tekshirilgan: `services/ledger/test/card.test.ts`, mutatsiyalar `L36-*`.

## L37: AI portret uchun kichik Stars paketi (ARCHA.64 K7)
Migratsiya 0045: `ai_portrait_pack` (points_pack, 6 ball, ⭐25) va `card_portrait` job turi (`jobs.enqueue` selfisiz portretni rad etadi). Tekshirilgan: `services/ledger/test/card.test.ts`, `services/worker/test/enqueue.test.ts`, mutatsiyalar `L37-*`.

## L38: Tree workshop ko'rinishlari (egasi qarorlari 30, 31, 2026-12-20, migratsiya 0052)
Migratsiya 0052: `core.users.look jsonb default '{}'` (tanlangan ko'rinish), `entries_reason_check` ga `spend_look`, `price_catalog` da yangi `kind = 'look'` (ball va Stars ikkalasi ham bor; `points_pack` kabi shakl) va 17 qator: 16 pullik ko'rinish (`look_<category>_<id>`) + `look_all` (regular 6 ball / ⭐25, rare 12 / ⭐50, `look_all` 36 / ⭐149). Bepul ko'rinishlar katalogda yo'q va sotilmaydi. **Stars:** `POST /v1/invoices` `look_*` uchun `createLookInvoice` — egasi yoki `look_all` bo'lsa 409 `ALREADY_OWNED`, bepul/noma'lum 400 `LOOK_NOT_FOR_SALE`, narx katalogdan, sarlavha/tavsif 7 tilda (oddiy/rare/bundle), bir xil ochiq hisob-faktura qayta beriladi; to'lov (`/v1/stars/paid`) `entitlements` ga `stars` manbasi bilan yozadi, javobda `look`, takroriy to'lov idempotent; qaytarish (`/v1/stars/refund`) shu `stars` egaligini olib qo'yadi (boshqa ko'rinishlarga tegmaydi). **Ball:** `POST /v1/spend` `look_*` / `look_all` (sabab `spend_look`, `own: 'self'`; `look_all` yakka ko'rinishni qoplaydi) — bepul/noma'lum 400 `LOOK_NOT_FOR_SALE`, takroriy 409 `ALREADY_OWNED`, spend qaytarilsa egalik olinadi. `prices/sync` `LOOK_PAID_ITEM_IDS` ni ham yuritadi. Tekshirilgan: `services/ledger/test/looks.test.ts` (13 test, poyga bilan), mutatsiyalar `L38-*` (14 ta).
