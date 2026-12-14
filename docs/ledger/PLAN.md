# Ledger: "to'liq qamrangan" holatga olib borish rejasi

Holat: **qarorlar qabul qilingan (2026-12-15, 7-bo'lim), amalga oshirish boshlanmagan**. Sana: 2026-12-15. Manba: `migrations/0002, 0008, 0011, 0013-0016`, `services/ledger/src`, `packages/shared/src/{ledger,prices,events}.ts`, `docs/ARCHITECTURE.md`, `DECISIONS.md` (ARCHA.12, 12.1, 21). Diagramma: `flows.png` (yashil = tayyor+testlangan, sariq = qisman, qizil = yo'q).

## 1. "100% coverage" ledger uchun nimani anglatadi

DB sxemasida "100%" ni da'vo qilmaslikni o'rgandik. Ledger uchun o'lchanadigan ta'rif:

> **Imkoniyat** (capability) = foydalanuvchi yoki tizim bajaradigan bitta pul/ball amali (masalan "ball paketi sotib olish"). Har imkoniyat uchun **qatlamlar** bor: sxema, DB funksiyasi, servis endpoint'i, chaqiruvchi (API/bot/worker) porti, test (oddiy, poyga, yuk), mutatsiya isboti, hujjat, operatsion nazorat (jadval/ogohlantirish). Imkoniyat × qatlam katagi **qo'llaniladigan** bo'lsa, unda **dalil** (test nomi yoki buyruq natijasi) bo'lishi shart.

O'lchash: `docs/ledger/coverage.json` (imkoniyatlar ro'yxati, har katak uchun dalil) + `scripts/ledger-coverage.mjs` (har dalil haqiqatan mavjudligini tekshiradi: test nomi kodda bor, fayl bor, buyruq natijasi saqlangan; bo'sh qo'llaniladigan katak = xato). "100%" faqat skript hech qanday bo'sh katak topmaganda va mutatsiya sinovi pul-muhim qatorlarda hammasini ushlaganda aytiladi. Pul-muhim qatorlar: L01, L02, L05-L10, L13, L14, L18.

## 2. Hozirgi holat (imkoniyatlar bo'yicha)

Belgilar: ✅ tayyor+testlangan, 🟡 qisman, ❌ yo'q, – qo'llanilmaydi. Dalil: shu matn yozilgan paytdagi kod va testlar (ledger servisi 41 test, SQL: `ledger_test`, `v2/v3/v4/v6`, poyga testlari, pgbench).

| # | Imkoniyat | Sxema | DB funk. | Servis | Chaqiruvchi | Test | Hujjat | Izoh |
|---|---|---|---|---|---|---|---|---|
| L01 | Yozuv (kredit/sarf), idempotentlik, balans >= 0 | ✅ | ✅ `apply_entry` | ✅ `/v1/entries` | 🟡 faqat referral | ✅ poyga, yuk (pgbench 750-1600 tps) | ✅ | servis darajasidagi yuk testi yo'q |
| L02 | **Sabab siyosati va sarf narxini serverda tekshirish** | ✅ `price_catalog` | ❌ | ❌ | – | ❌ | ❌ | `/v1/entries` istalgan sababni (`purchase_pack`dan tashqari) va istalgan miqdorni qabul qiladi; narx katalogdan tekshirilmaydi |
| L03 | Balans o'qish | ✅ | ✅ | ✅ `/v1/balance/:id` | ❌ API'da "mening balansim" yo'q | ✅ | 🟡 | |
| L04 | Daromad limitlari (`earn_limits`) | ✅ | ✅ | 🟡 | 🟡 | ✅ referral | 🟡 | achievement/marathon/promo uchun endpoint yo'q |
| L05 | **Invoice yaratish** (`createInvoiceLink`, `ledger.invoices`) | ✅ | ❌ | ❌ | ❌ | 🟡 faqat sxema cheklovlari | ❌ | hozir hech kim sotib ololmaydi |
| L06 | Pre-checkout tekshiruvi | – | – | ✅ | ✅ bot | ✅ | ✅ | stateless (payload qayta tekshiriladi); `invoices` qatoriga bog'lanmagan |
| L07 | Ball paketi to'lovi (`successful_payment`) | ✅ | – | ✅ | ✅ bot | ✅ 30 parallel | ✅ | `payment_events` (xom webhook) yozilmaydi, audit yo'q |
| L08 | Pro obuna: boshlash, yangilash, muddat tugashi | ✅ | – | ✅ | ✅ bot | ✅ | ✅ | `subscription_events` tarixi yozilmaydi; bekor qilish hodisasi yo'q; `expire-due` jadvalda yo'q |
| L09 | Pro huquqi (`entitlements`) tekshiruvi | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | "foydalanuvchi Pro'mi" degan endpoint yo'q |
| L10 | Sovg'a sotib olish (virtual bezak, X13) | ✅ | ✅ `record_gift_order` | ❌ `item` turi | ❌ | ✅ DB | 🟡 | to'lov oqimi L05 ga bog'liq |
| L11 | Dizayn/AI sotib olish (`spend_*`, egalik) | ✅ | 🟡 | ❌ | ❌ | ❌ | ❌ | sarf endpoint'i va `entitlements` berish yo'q |
| L12 | Admin refund (claw-back, Telegram chaqiruvi) | ✅ | – | ✅ `/v1/stars/refund` | ❌ admin vositasi | ✅ | ✅ | |
| L13 | Foydalanuvchi refund so'rovi (`refund_requests`) va nizo | ✅ | ❌ | ❌ | ❌ | 🟡 faqat sxema cheklovlari | ❌ | ikki bosqichli: tasdiqlash -> Telegram |
| L14 | Referral | ✅ | ✅ | ✅ | ✅ API | ✅ poyga | ✅ | tayyor |
| L15 | Promo kod | ✅ | ✅ `redeem_promo` | ❌ | ❌ | ✅ DB poyga | 🟡 | endpoint yo'q |
| L16 | Ball o'tkazmasi | ✅ | ✅ `transfer_points` | ❌ | ❌ | ✅ DB poyga | 🟡 | endpoint yo'q; qaror kerak |
| L17 | Marathon / yutuq mukofoti | ✅ | ✅ (sabab+limit) | ❌ | ❌ | 🟡 | ❌ | core `marathons` natijasini kim ledger'ga yozadi? hal qilinmagan |
| L18 | Narxlar katalogi: versiya, shared bilan sinxron, o'qish | ✅ | – | 🟡 shared konstantadan | ❌ narx endpoint'i | ✅ sinxron testi | 🟡 | servis DB katalogini o'qimaydi |
| L19 | Valyuta kurslari (ko'rsatish) | ✅ | ✅ `set_rates` | – | ✅ worker | ✅ | ✅ | UI uchun o'qish endpoint'i yo'q |
| L20 | Reconciliation (balans = yozuvlar yig'indisi, to'lov = yozuv) | ✅ | ✅ `run_reconciliation` | ❌ | ❌ | 🟡 | ❌ | **jadvalga qo'yilmagan, ogohlantirish yo'q**, Telegram tomoni bilan solishtirish yo'q |
| L21 | Firibgarlik belgilari (`fraud_flags`) | ✅ | ❌ | ❌ | ❌ | 🟡 faqat sxema cheklovlari | ❌ | yozuvchi va ko'rib chiqish oqimi yo'q |
| L22 | Audit (`ledger.audit_log`) | ✅ | 🟡 | ❌ | – | 🟡 | ❌ | servis hech narsa yozmaydi (admin amallari izsiz bo'lardi) |
| L23 | Qo'lda tuzatish (`admin_adjust`) | ✅ sabab | ✅ | ❌ | ❌ | ❌ | ❌ | auditli yo'l kerak |
| L24 | Outbox iste'molchilari (`points.changed`, `payment.paid`, `gift.paid`) | ✅ | ✅ | – | 🟡 `gift.paid` worker'da | ✅ | 🟡 | refund/balans haqida foydalanuvchiga xabar yo'q |
| L25 | Hisobotlar (daromad ko'rinishi, CSV) | ✅ | ✅ | ❌ endpoint | – | ✅ DB | 🟡 | |
| L26 | Xavfsizlik: HMAC, rollar, append-only, sirlar | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | tayyor |
| L27 | Yuk/poyga/mutatsiya (servis qatlami) | – | ✅ DB | 🟡 | – | 🟡 | ❌ | servis kodida mutatsiya isboti o'tkazilmagan |

Xulosa: 27 imkoniyatdan to'liq tayyor: L06, L07, L12, L14, L26 (5). Qisman: L01, L03, L04, L08, L10, L18, L24, L25. Yo'q yoki faqat DB: qolganlari. **Eng muhim topilma:** servis faqat `accounts`, `entries`, `stars_payments`, `subscriptions`, `outbox`, `apply_entry` ni ishlatadi; sxemadagi boshqa 11 ta jadval servis kodida ishlatilmaydi.

## 3. Bo'shliqlar (ustuvorlik bo'yicha)

| P | Bo'shliq | Nega muhim | Hajm |
|---|---|---|---|
| 1 | L05 invoice yaratish + `item` turi | Foydalanuvchi hech narsa sotib ololmaydi: daromad yo'q | L |
| 1 | L02 sabab siyosati + serverda narx tekshirish (`/v1/spend`) | Hozir chaqiruvchi xatosi yoki buzilgan API istalgan miqdorni yechishi/qo'shishi mumkin | M |
| 1 | L20 reconciliation jadvali + ogohlantirish + Telegram bilan solishtirish | Pul yo'qolishi yoki ikki marta hisoblanishini erta sezish | M |
| 2 | L08/L09 obuna tarixi, bekor qilish, `expire-due` jadvali, Pro tekshiruvi | Obuna tugaganini hech kim sezmaydi; Pro imtiyozi berib bo'lmaydi | M |
| 2 | L07 `payment_events` va L22 audit | Nizo bo'lsa isbot yo'q | S |
| 2 | L10/L11 sovg'a va dizayn egaligi | Rejalangan daromad turlari | M |
| 2 | L13 refund so'rovi oqimi | Telegram/Stars qoidalari va ishonch | M |
| 3 | L15, L17 promo, marathon/yutuq endpoint'lari | O'sish vositalari | M |
| 3 | L21 fraud flag yozuvchilari | Referral/promo suiiste'moli | M |
| 3 | L16 transfer endpoint'i | Xavfli: faqat qaror bilan | S |
| 3 | L18/L19/L25 o'qish endpoint'lari (narx, kurs, hisobot) | UI va admin uchun | S |
| 4 | L27 servis darajasidagi yuk, poyga va mutatsiya isboti | Pul qatlamida "tekshirilgan" degan so'z uchun shart | M |

Vaqt: "M/L" nisbiy hajm; daqiqa/soat baholarini `time-estimator` agenti hisoblaydi (so'ralganda).

## 4. Fazalar va "tayyor" mezonlari

**F0. O'lchov (avval)**: `coverage.json` + `ledger-coverage.mjs`; hozirgi holat skript natijasi sifatida saqlanadi. Tayyor: skript ishlaydi, 27 qator bor, bo'sh qo'llaniladigan kataklar sanaladi.

**F1. Pul kirishi (L05, L06 bog'lanish, L07, L10)**: `POST /v1/invoices {userId, itemId}`: katalogdan narx, `ledger.invoices` qatori, Telegram `createInvoiceLink` (port), payload. `item` turi: sovg'a va dizayn. `payment_events` yoziladi. Tayyor: invoice -> pre-checkout -> paid zanjiri bitta testda; narx o'zgargan/eskirgan invoice rad etiladi; 30 parallel paid va parallel invoice testlari; mutatsiya: narx tekshiruvi, egalik tekshiruvi, idempotentlik olib tashlansa test yiqiladi.

**F2. Pul sarfi (L01, L02, L11, L23)**: `POST /v1/spend {userId, item, idempotencyKey, ref}`: narx DB katalogidan, sabab chaqiruvchiga (API/worker/admin) ruxsat jadvali bilan; kompensatsiya `refund` yozuvi ish id bilan idempotent. Qo'lda tuzatish auditli. Tayyor: kamchilik (`INSUFFICIENT_POINTS`), qayta urinish, bir vaqtda sarf+refund poygasi, "yuk tushsa ham balans manfiy bo'lmaydi" testi.

**F3. Obuna va huquqlar (L08, L09)**: `subscription_events` yozuvi, bekor qilish hodisasi, `expire-due` jadvali (worker schedule), `GET /v1/entitlements/:userId` (Pro va egalik). Tayyor: tarix to'liq, muddat o'tganda huquq yo'qoladi, refund Pro'ni tugatadi.

**F4. Yaxlitlik (L20, L21, L22, L24)**: `ledger.run_reconciliation` har soat (worker schedule), nosozlikda egasiga Telegram xabari (bot orqali), `getStarTransactions` bilan kunlik solishtirish, fraud flag yozuvchilari (referral halqa, velocity), audit yozuvlari, refund/balans xabarlari. Tayyor: ataylab buzilgan ma'lumotda ogohlantirish ishlaydi (sinov).

**F5. Refund so'rovi va nizo (L13)**: `refund_requests` oqimi: so'rov -> tasdiq (admin) -> Telegram -> yakun. Tayyor: ikki bosqichli holat mashinasi, takroriy tasdiq poygasi.

**F6. Iqtisodiy qo'shimchalar (L15-L17, L18, L19, L25)**: promo, marathon/yutuq endpoint'lari (qaror bo'yicha), narx/kurs/hisobot o'qish endpoint'lari. Transfer faqat qaror bilan.

**F7. Yuk, poyga, mutatsiya (L27)**: servis darajasida: (a) parallel to'lov+refund+sarf aralashmasi, (b) 1M hisob bilan servis endpoint'larida yuk (k6/autocannon yoki pgbench orqali HTTP emas, node skript), (c) idempotentlik: bir xil so'rovni 100 marta, (d) HMAC replay oynasi, (e) Telegram port nosozligi (502, timeout) va qayta urinishlar, (f) har pul-muhim qator uchun mutatsiya. Chegara: p95 kechikish va xatosiz; qiymatlar o'lchovdan keyin belgilanadi.

**F8. Yopish**: `ledger-coverage.mjs` natijasi yashil, ER va oqim diagrammalari yangilanadi, `DECISIONS.md` ga ARCHA.22.

Tartib: F0 -> F1 -> F2 -> F3 -> F4 -> F5 -> F6 -> F7 -> F8. F1 va F2 bir-biriga bog'liq emas, ketma-ket qilish xavfsizroq (bir xil fayllar: `services/ledger/src/app.ts`).

## 5. Ledger uchun yuk va poyga testlari (alohida bo'lim)

Mavjud: DB darajasida ledger poyga testlari (30 sessiyali idempotentlik, qarama-qarshi o'tkazmalar deadlock'siz, promo `max_uses`), pgbench (apply_entry 750-1600 tps, 0 xato, invariant saqlanadi), servisda 30 parallel `paid` va 2 parallel referral.
Qo'shiladi (F7 ga qarang), ssenariylar:
1. Bir foydalanuvchiga 50 parallel sarf (balans yetmaydi): aniq nechtasi o'tadi, qolganlari `INSUFFICIENT_POINTS`, balans >= 0.
2. Parallel `paid` + `refund` bir to'lov uchun: yakunda yoki to'liq to'langan yoki to'liq qaytarilgan, ikkalasi emas.
3. Bir invoice uchun 20 parallel `pre-checkout` va `paid`: bitta kredit.
4. Obuna: parallel yangilash + refund.
5. Telegram port 502/timeout/sekin javob: kredit ikki marta berilmaydi, holat qayta urinishda tiklanadi.
6. Reconciliation yuk ostida (parallel yozuvlar paytida) noto'g'ri nosozlik bermaydi.
7. 1M hisob va 3M yozuvda servis endpoint'lari kechikishi.
Har ssenariy: kutilgan invariant (pul va ball saqlanishi), buzilganda test yiqiladi; mutatsiya isboti.

## 6. Egasi hal qilishi kerak bo'lgan qarorlar (CTO tavsiyasi bilan)

| # | Qaror | Tavsiya | Sabab |
|---|---|---|---|
| D1 | Invoice'ni kim yaratadi | **Ledger servisi** (API `POST /v1/invoices` so'raydi, ledger narx va qatorni belgilaydi, Telegram portini ishlatadi) | narx haqiqati bitta joyda; kamchilik: ledger'ga bot tokeni kerak (sirlar bitta qo'shimcha joyda) |
| D2 | Sarf modeli | **Avval yechish + muvaffaqiyatsizlikda kompensatsiya (ish id bilan idempotent)** | `ARCHITECTURE.md` shunday; "ushlab turish/tasdiqlash" murakkabroq |
| D3 | Pro nimani beradi (entitlement ro'yxati) | Egasi aniqlaydi; AI rasm/video Pro'ga **kirmasin** (IQTISODIYOT-BIRLIK.md) | tannarx ortiqcha |
| D4 | Firibgarlikka javob | **Faqat belgi + qattiq limitlar**, avtomatik bloklash yo'q | noto'g'ri bloklash xavfi |
| D5 | Reconciliation ogohlantirishi | **Bot orqali egasiga Telegram xabari** + `jobs.v_backup_status` kabi holat ko'rinishi | tashqi monitoring hali yo'q |
| D6 | V1 da qaysi iqtisodiy imkoniyatlar | **Promo + referral + marathon V1, transfer V2** | transfer = firibgarlik yuzasi |
| D7 | Refund siyosati (foydalanuvchi so'rovi) | Egasi aniqlaydi: muddat, ishlatilgan ball, Pro | huquqiy va ishonch masalasi (yurist bilan) |
| D8 | Servis nomi/ko'lami | Ledger servisi pul va ball uchun yagona yozuvchi bo'lib qoladi; boshqa servislar to'g'ridan-to'g'ri yozmaydi | ARCHA.13 ga mos |

Cheklov: bu hujjat ARCHA.12 (Stars + ball + sovg'a), ARCHA.12.1 (narxlar), ARCHA.21 (virtual sovg'a, AI video 35 ball) qarorlariga zid emas; narxlar `packages/shared/src/prices.ts` da qoladi va DB katalogi bilan sinxron testi saqlanadi.

## 7. Qabul qilingan qarorlar (2026-12-15, ARCHA.22-ledger-plan)

| # | Qaror | Natija | Izoh |
|---|---|---|---|
| D1 | Invoice yaratuvchi | **Ledger servisi** | CTO tavsiyasi; ledger'ga bot tokeni beriladi (`.secrets`, 600) |
| D2 | Sarf modeli | **Avval yechish + xatoda kompensatsiya** (ish id bilan idempotent) | CTO tavsiyasi |
| D3 | Pro tarkibi | **Oddiy dizaynlar + reklamasiz + ustuvor navbat, AI kirmaydi** | CTO tavsiyasi; aniq ro'yxat F3 da kodlanadi |
| D4 | Firibgarlik | **Faqat belgi + qattiq limitlar**, avtomatik bloklash yo'q | CTO tavsiyasi |
| D5 | Reconciliation ogohlantirishi | **Bot orqali egasiga Telegram xabari** + kunlik `getStarTransactions` solishtirish | CTO tavsiyasi |
| D6 | V1 iqtisodiy imkoniyatlar | **Hammasi, transfer ham** (kunlik 50 ball limiti) | **CTO tavsiyasidan farq** (tavsiya: transfer V2). Chorasi: F6 da transfer endpoint'i `fraud_flags` yozuvchilari (F4) tayyor bo'lgandan keyin ochiladi; velocity belgisi yoqilgan holda; yuk va poyga testi shart |
| D7 | Refund so'rovi | **Faqat ishlatilmagan ball, 7 kun ichida, admin tasdig'i bilan** | yurist ko'rigi kerak (`legal/REVIEW-PACKET.md` ga qo'shiladi) |
| D8 | Yagona yozuvchi | **Ha**: boshqa servislar ledger jadvallariga yozmaydi | ARCHA.13 |

Fazalar tartibi o'zgarmadi (F0 -> F8); D6 sababli F6 transfer qismi F4 dan keyin. Hozircha hech narsa amalga oshirilmagan: keyingi qadam F0 (o'lchov skripti), egasi buyurgach.
