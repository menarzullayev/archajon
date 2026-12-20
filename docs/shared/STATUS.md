# packages/shared: holat (o'lchangan 100%)

`packages/shared` hamma servis uchun yagona shartnoma manbai: hodisalar (outbox), narxlar, ledger so'rov/javob turlari, xato kodlari, kalit halqasi (shifrlash), sozlama va havolalar, matnlar (i18n). 100% = **o'lchov** (capability x qatlam jadvali + tekshiruvchi + mutatsiya isboti), "hamma narsa bor" degan da'vo emas.

| Nima | Buyruq | Natija |
|---|---|---|
| Jadval va "100%" darvozasi | `pnpm shared:coverage --strict` | `SHARED COVERAGE COMPLETE` |
| Mutatsiya isboti (69 ta) | `node packages/db/scripts/mutate-shared.mjs` (`--only <id yoki EV05>`, `--list`) | `docs/shared/mutation-report.json`, hammasi `caught` |
| Testlar | `pnpm --filter @archajon/shared test` | |
| Yolg'on da'vo yo'qligi | `packages/db/test/shared-coverage.test.ts` | `pnpm check` ichida |

Qatlamlar: `schema` (shartnoma qayerda aniqlangan), `producer` (kim yozadi/ishlatadi), `consumer` (kim o'qiydi), `test`, `negative` (salbiy test), `mutation`, `docs`. `ok` katak haqiqiy dalilga (fayl, grep, test nomi, mutatsiya natijasi) ishora qilishi shart; `na` doim sabab bilan.

## Hodisalar (outbox topiclari): `<nom>.v<N>`

Har topicning nomida versiya bor. Sxema o'zgarsa `docs/shared/events.schema.json` (zod `z.toJSONSchema`) bilan solishtiriladi. Buzuvchi o'zgarish (maydon o'chirildi, yangi majburiy maydon, tur/enum torayishi, min oshdi, max tushdi) **yangi `.vN` topic** bo'lishi shart: eskisi ro'yxatda qoladi, eski namunalar (`docs/shared/event-samples.json`) hamon o'tishi shart.

| Topic | Kim yozadi | Kim o'qiydi |
|---|---|---|
| user.registered.v1 | api (`app.ts`) | yo'q: audit/analitika oqimi |
| tree.created.v1 | api (`routes/trees.ts`) | yo'q: audit/analitika oqimi |
| guess.submitted.v1 | api (`routes/trees.ts`) | worker (`outbox-consumer.ts`) |
| points.changed.v1 | ledger (`app.ts`) | yo'q: audit/analitika oqimi |
| payment.paid.v1 | ledger (`app.ts`) | yo'q: to'lov ledger tranzaksiyasida qo'llanadi |
| job.requested.v1 | **hech kim** | yo'q |
| user.deletion_requested.v1 | db (0011) | yo'q: o'chirish `core.process_due_deletions` jadvali bilan ishlaydi |
| user.deleted.v1 | db (0011) | worker |
| gift.paid.v1 | db (0016) | worker |
| payment.refunded.v1 | ledger (`app.ts`) | worker |
| refund.rejected.v1 | ledger (`app.ts`) | worker |
| gift.refunded.v1 | db (0017) | worker |
| gift_link.claimed.v1 | ledger (app.ts) | worker |
| gift_link.refunded.v1 | db (0065) | worker |
| letter.unlock_paid.v1 | ledger (`app.ts`, ARCHA.63) | worker (`core.unlock_letters_paid`) |
| job.finished.v1 | worker (`runner.ts`) | worker |

Ruxsat ro'yxatlari `packages/shared/test/event-wiring.test.ts` ichida (`NO_PRODUCER`, `NO_CONSUMER`): har yozuvda sabab bor va test ro'yxat eskirsa (topicga yozuvchi/o'quvchi paydo bo'lsa) yiqiladi.

## Topilgan kamchiliklar (shu ishda)

- **`job.requested.v1` e'lon qilingan, lekin hech qayerda yozilmaydi.** `services/worker/src/costs.ts` faqat payload turini ishlatadi; worker faqat `job.finished.v1` yozadi. Ish yaratish qaysi qatlamga tegishli ekanini egasi hal qilishi kerak (API yoki db funksiyasi). Hozircha `NO_PRODUCER` ro'yxatida, qoplamada `na` (sabab bilan).
- 4 ta hodisa (`user.registered`, `tree.created`, `points.changed`, `payment.paid`) hech bir servisda o'qilmaydi: ongli audit oqimi sifatida ro'yxatda.
- ledger `pre_checkout` xabarlari (`services/ledger/src/invoices.ts`) hali kod emas, tayyor o'zbekcha matn (`Narx o'zgargan...`). Ular `errors.ts` dagi kodlarga va i18n kalitiga ko'chirilmagan (xulq o'zgarmasligi uchun tegilmadi): ochiq masala.
- `services/ledger/src/app.ts` dagi `emit` payloadni ish vaqtida tekshirmaydi (`payload: unknown`), API'dagi `emit` esa `EventSchemas[topic].parse` qiladi. Bu paket doirasidan tashqari, tegilmadi.

## Outbox iste'molchisi (`consumeOutbox`)

Bir tranzaksiya = bir partiya: claim (SKIP LOCKED), handler, ack. Yetkazish kamida bir marta, shuning uchun handler idempotent bo'lishi shart. `maxAttempts` dan keyin hodisa dead-letterga o'tadi va oqim to'xtamaydi. Testlar: muvaffaqiyat, xato yozilishi, dead-letter chegarasi, bo'sh partiya; mutatsiyalar: chegara, ack, xato yozuvi, hisob.

## Narxlar

`PRICES_VERSION` + paketlar + xarajatlar + Pro obuna + limitlar `docs/shared/prices.json` ga yozilgan. Narx o'zgarsa **versiya oshishi shart** (bir xil versiya + boshqa narx = test yiqiladi); versiya orqaga qaytmaydi. `packages/db/test/migrate.test.ts` esa kod narxlarini bazadagi `price_catalog` bilan solishtiradi va `PRICES_VERSION` qiymatini qattiq yozib qo'ygan, shuning uchun versiya o'zgarsa u ham yangilanadi.

## Ledger shartnomasi

`docs/shared/ledger.schema.json`: `ledger.ts` dagi hamma zod sxema + `LEDGER_REASONS`, `ENTRY_REASONS`, `CREDIT_ONLY_ENTRY_REASONS`, `LEDGER_ERRORS`. Xuddi hodisalardagidek: buzuvchi o'zgarish (olib tashlangan sabab, yangi majburiy maydon, o'zgargan AJ kod) test bilan to'xtatiladi.

## Xato kodlari (`errors.ts`)

Bitta ro'yxat: ledger `error` satrlari, API `ApiError` kodlari, bazaning `AJ_<KOD>` so'zlari va botga xos matnlar. Har biriga HTTP status va i18n kaliti (`errBanned` kabi) bor. `packages/shared/test/errors.test.ts` ledger va API manba kodini skanerlaydi va har qaytariladigan kod ro'yxatda bo'lishini hamda statusi bir xil ekanini tekshiradi. Servis kodi ro'yxatdan import qilinmaydi (xulq o'zgarmasin): ro'yxat testlar va OpenAPI uchun yagona haqiqat manbai.

## i18n (`packages/shared/src/i18n/`)

uz (asosiy), ru, en to'liq; kk va tg uz ustiga qisman qoplama. Kalitlar turi `uz` dan olinadi, ru/en `Record<Key, string>` (tur darajasida to'liq). Test: har kalit hamma tilda bor va bo'sh emas, `{placeholder}` va `/buyruq` lar bir xil, ru/en uz nusxasi emas. `services/bot/src/i18n.ts` faqat re-export qiladi, matn nusxasi yo'q (test tekshiradi). `pickLang` noma'lum tilni uz ga tushiradi. Mini App keyin shu manbadan foydalanadi.

## Kalit halqasi va shifrlash (`crypto.ts`)

Kalit halqasi (key ring) `{"current":2,"keys":{"1":"<base64 32 bayt>"}}` shaklida; rotation: yangi id qo'shiladi va `current` qilinadi, eski idlar ochishda davom etadi. AAD (`core.anon_secrets:<id>`, `bot.support_messages:<id>`) qiymatni qatorga bog'laydi.

AES-256-GCM, har qiymatga yangi 12 bayt nonce, `nonce | shifrmatn | 16 bayt tag`. Test qamrovi: aylanish (round-trip), AAD (qiymat boshqa qatorga ko'chirilsa ochilmaydi), tag/nonce/shifrmatn buzilishi, kesilgan qiymat, kalit uzunligi 32, key id 1..32767, `current` halqada bo'lishi, rotation (yangi kalit bilan yoziladi, eskilari ochiladi, noma'lum id rad), kalit materiali xato matniga tushmasligi.

## Sozlama, havolalar, hududlar

`BaseConfig` (`PUBLIC_BASE_URL`: https, oxirida `/` yo'q), `publicUrl`, `links` (mini app, webhook, daraxt deep link), `REGIONS` (14 ta noyob id). Hammasi `contracts.test.ts`/`shared.test.ts` da ijobiy va salbiy testlar bilan.

## Qolgan ochiq masalalar (egasi hal qiladi)

1. `job.requested.v1` yozuvchisi (yuqorida).
2. `pre_checkout` matnlarini kod + i18n kalitga o'tkazish (ledger, bot).
3. ledger `emit` ish vaqtida payloadni tekshirsin (API'dagidek).
4. Servislar `ERRORS` ro'yxatini import qilib ishlatishi (hozir faqat testlarda manba): xulqqa tegmaslik uchun alohida, kichik PR.

## Funnel: manba kodi (FN02)
`start_pressed` va `tree_created` ixtiyoriy `src` oladi (`SOURCE_CODE = /^[a-z0-9_]{1,32}$/`, faqat kichik harf). Versiya `.v1` o'zgarmadi (ixtiyoriy prop qo'shish buzmaydigan o'zgarish; snapshot `SHARED_SNAPSHOT_UPDATE=1` bilan yangilandi), namunalar `docs/shared/funnel-samples.json` da.

## Funnel hodisalari (ARCHA.32, FN01)
`packages/shared/src/funnel.ts`: sakkiz hodisa (`start_pressed`, `language_changed`, `miniapp_opened`, `consent_given`, `age_band`, `tree_created`, `first_share`, `notifications_opt_out`), hammasi `z.strictObject` (shaxsiy ma'lumot sig'maydi), saqlanadigan nom `<nom>.v<N>` (`FUNNEL_VERSION`). Outbox topiclari qoidasi shu yerda ham: `docs/shared/funnel.schema.json` (snapshot), `docs/shared/funnel-samples.json` (eski namunalar hamon o'tishi shart), buzuvchi o'zgarish = yangi versiya; test: `packages/shared/test/funnel.test.ts`. Hozir yozuvchilar: bot (3 hodisa), API (2 hodisa); `consent_given`, `age_band`, `first_share` uchun yozuvchi yo'q (Mini App endpointlari kutilmoqda, `docs/bot/STATUS.md` ochiq ishlar 1-2).

## ARCHA.30: xato kodlari va matnlar
`errors.ts` ga admin kodlari qo'shildi (`UNKNOWN_ACTION`, `REASON_REQUIRED`, `CONFIRM_INVALID`, `LIMIT_REACHED`, `TARGET_IS_STAFF`, `NOT_REPORTED`, `LAST_OWNER`, `PRICES_VERSION_MISMATCH`, `PROMO_EXISTS`); `i18n` ga egasi buyruqlari matnlari (uz/ru/en, bir xil `{placeholder}` va `/buyruq` lar) va `supportReply`.

## CD01: tabrik kartasi ta'riflari (ARCHA.61)
`packages/shared/src/card.ts` (turlar, dizaynlar, uslublar, ism qoidasi, raqamlar), `card-wishes.ts` (7 tilda 7 turga 5 tadan qo'lda yozilgan tilak: 245 ta; egasi o'qib chiqadi), `card-i18n.ts` (oqim matnlari). Narxlar `prices.ts` da (`PRICES_VERSION` 2026-12-16.1).
Tekshirilgan: `packages/shared/test/card.test.ts`, mutatsiyalar `CD01-*`.

## CD02: karta ta'riflari (ARCHA.64)
12 dizayn, `ownedPremiumDesigns`, `cardSignName`, `cardOwnWish`, `cardWishHasLink`, `CARD_TEXT64`; `CARD_DESIGN_STARS` = 12 (PRICES_VERSION 2026-12-16.5, `docs/shared/prices.json`).
Tekshirilgan: `packages/shared/test/card.test.ts`, mutatsiyalar `CD02-*`.

## CD03: amal paketlari narxi (ARCHA.64 K3)
`ACTION_PACKS` (`card_video_pack`: 2 ball = ⭐8), PRICES_VERSION 2026-12-16.6. Tekshirilgan: `packages/shared/test/prices-contract.test.ts`, mutatsiyalar `CD03-*`.

## CD04: AI portret ta'riflari (ARCHA.64 K7)
`PORTRAIT_STYLES` (cartoon, anime, oil, festive), `portraitPrompt`, `selfieRef`, `SELFIE_REF`, `SELFIE_MAX_BYTES`; `ACTION_PACKS` ga `ai_portrait_pack`; PRICES_VERSION 2026-12-16.7. Tekshirilgan: `packages/shared/test/card.test.ts`, mutatsiyalar `CD04-*`.

## LW01: Tree workshop ko'rinishlari (egasi qarorlari 30, 31, 2026-12-20)
`packages/shared/src/looks.ts`: `LOOKS` (theme: night, glass, aurora, bento, clay, light; sky: aurora, moon, realistic, thin, backlight, none; star: particles, classic, crystal, beacon, neon, snowflake, crescent; icons: duotone, line, material, fluent, phosphor), har birida `tier` (`free` | `regular` | `rare`) va bitta bepul default; `LOOK_DEFAULTS` = night / aurora / particles / duotone. Rare: theme clay, sky realistic, star crystal, star neon; qolgan pulliklar regular. `LOOK_PRICES` (`packages/shared/src/prices.ts`, `PRICES_VERSION` 2026-12-20.1): regular 25 Stars / 6 ball, rare 50 Stars / 12 ball, `look_all` 149 Stars / 36 ball. Item id: `look_<category>_<id>` va `look_all`; `ownsLook(entitlements, pro, category, id)` (bepul, o'z itemi, `look_all`, yoki faol Pro), `resolveLook(saved, entitlements, pro)` (egaligi yo'q yoki noma'lum tanlov defaultga qaytadi, Pro tugasa ham). Bepul ko'rinishlar sotilmaydi (`lookProductPrice` null). Tekshirilgan: `packages/shared/test/looks.test.ts`, `packages/shared/test/prices-contract.test.ts`, mutatsiyalar `LW01-*` (7 ta).
