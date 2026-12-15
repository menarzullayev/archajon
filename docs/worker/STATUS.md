# Holat: worker servisi (services/worker, claude/worker-coverage-099e1f, 2026-12-15)

**Xulosa: worker __PERCENT_NOTE__ o'lchovga yetdi (`pnpm worker:coverage --strict`: __OK__/__APPL__ qo'llaniladigan katak dalilli; shu matritsa `main` daraxtida __BASE_OK__/__APPL__ = __BASE_PCT__%), __MUT_CAUGHT__/__MUT_TOTAL__ mutatsiya ushlandi. ARCHA.28 qarorlari (1-4) amalga oshirildi; API yo'li (HTTP route) hali yo'q (pastda, kod).**

## Nima tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm worker:coverage --strict` | __COV_RESULT__ |
| `node packages/db/scripts/mutate-worker.mjs` | __MUT_RESULT__ |
| `pnpm check` | __CHECK_RESULT__ |
| `bash packages/db/scripts/run-sql-tests.sh` (hsm, vaqtinchalik baza) | __SQL_RESULT__ |
| Haqiqiy provayder/Telegram/ClamAV | **TEKSHIRILMADI** (kalit/token/xizmat yo'q; soxta `fetch`/TCP bilan) |

## Topilgan xatolar (tuzatildi)
1. **Bildirishnoma payload'i ikki marta JSON-kodlangan** (`outbox-consumer.ts`): `JSON.stringify(...)` satri `$3::jsonb` ga berilganda postgres.js uni yana kodlab, `core.notifications.payload` ni obyekt o'rniga `["{\"treeId\":...}", {"lang":"uz"}]` massiviga aylantirgan edi (guess/job/payment/refund xabarlari). Soxta port bilan yozilgan eski testlar buni ko'rmagan; `real-roles.test.ts` haqiqiy bazada ushlaydi. Tuzatish: `$3::text::jsonb`. Xuddi shu naqsh `rates.ts` (`ledger.set_rates`) va `reconcile-telegram.ts` (`record_reconciliation`) da ham bor edi va shu bilan tuzatildi (ularning yiqilishi alohida qayta ko'rsatilmadi).
2. **Hech kim marafon qatorini yaratmas edi**: `core.marathons` ga faqat testlar yozgan; shuning uchun marafon hech qachon yopilmasdi. Endi `core.close_marathons()` o'zi yaratadi va yopadi.
3. Jadval xatosi egaga hech qachon aytilmas edi (faqat `reconciliation`/`fraud` o'z alertini yuborardi): endi har bir jadval va har bir yiqilgan job (ARCHA.28 #3).

## Imkoniyatlar x qatlamlar (`docs/worker/coverage.json`)
Qatlamlar: handler, kirish tekshiruvi (input), rol/ruxsat (har bir jadval o'z sxemasi roli bilan), idempotentlik, qayta urinish/oxirgi yiqilish (retry), poyga/yuk (race), mutatsiya, operatsiya/alert (ops), hujjat. `$` = pul, xavfsizlik yoki maxfiylik qatori: mutatsiya isboti majburiy.

| Id | Imkoniyat | Pul/xavfsizlik |
|---|---|---|
| W01 | Job navbati: `jobs.claim`, lock muddati, worker qulashi | $ |
| W02 | `jobs.enqueue`: API job yaratadigan eshik (spend kaliti, tekshiruv) (**yangi**, migratsiya 0022) | $ |
| W03 | Job ishlovchisi: poem, ai_image, ai_video, greeting_video; natija, narx, selfi tozalash | |
| W04 | Job parametrlari va yo'l cheklovi (zod, `resolveInside`) | $ |
| W05 | Qayta urinish, backoff, oxirgi yiqilish; eskirgan worker yangisini bosib yozolmaydi | $ |
| W06 | Kirish skani: selfi tekshiruvi, bloklangan hash, `inputs.scan_pending`, clamd mijozi | $ |
| W07 | Yiqilgan AI jobda **avtomatik ball qaytarish** va `job_failed_refunded` xabari (**yangi**) | $ |
| W08 | Outbox reaksiyalari: akkaunt o'chirish kaskadi, taxmin/job/to'lov/sovg'a xabarlari | $ |
| W09 | **Umumiy egaga alert**: har bir jadval va yiqilgan job, 6 soatda bir, faqat nom (**yangi**) | $ |
| W10 | Jadval motori: `claim_schedule`/`finish_schedule`, cron va vaqt zonalari, lease | |
| W11 | Texnik SQL jadvallar: tozalash, partitsiyalar, rollup, obuna, o'chirish, reyting | |
| W12 | Saqlash muddatlari (`app_config`); noto'g'ri qiymat ma'lumotni o'chirib yubormaydi | $ |
| W13 | Ma'lumot eksporti (4 sxema, shifrdan ochilgan yordam xabarlari) va muddati | $ |
| W14 | Maktub media skani (Telegramdan yuklash, haqiqiy tur, antivirus) | $ |
| W15 | Fayl tozalash (`jobs.files_to_delete`) va janitor | |
| W16 | Valyuta kursi yangilash | |
| W17 | Mukofot to'lovi ledger orqali, imzolangan HMAC mijoz | $ |
| W18 | **Kunlik marafon yopuvchi** `core.close_marathons` (**yangi**, migratsiya 0023) | $ |
| W19 | Kunlik Telegram Stars va ledger solishtiruvi | $ |
| W20 | Ledger reconciliation va fraud scan alertlari | $ |
| W21 | Hayot sikli va sozlama: env tekshiruvi, `/health`, yumshoq to'xtatish | |
| W22 | Provayder mijozlari (OpenAI, Gemini) va Remotion render | |

## ARCHA.28 qarorlari: qanday amalga oshirildi
1. **Job yaratish yo'li** (migratsiya `0022_jobs_enqueue.sql`). `jobs.enqueue(user, kind, params, idempotency_key, spend_key, id)` (`security definer`): faqat `archajon_core` (API roli) chaqira oladi, `jobs.jobs` ga jadval huquqi yo'q; kalit takrorlansa o'sha job qaytadi (`created=false`), boshqa foydalanuvchi/tur bilan takrorlansa `AJ020`; har bir tur uchun parametrlar eshikda tekshiriladi (zod `params.ts` bilan bir xil natija, test jadvali ikkalasiga beriladi); `spend_key` jobda saqlanadi (qaytarish uchun). **API HTTP route'i `services/api` ga tegishli, shuning uchun yozilmadi: spetsifikatsiya pastda.**
2. **Avtomatik qaytarish**: `job.finished.v1` `ok=false` bo'lganda outbox iste'molchisi `jobs.jobs.spend_key` ni o'qiydi, ledgerga imzolangan `POST /v1/spend/refund` (`{userId, idempotencyKey: spend_key}`) yuboradi (ledger o'zi `refunded_at` bilan bir marta qaytaradi), foydalanuvchiga `job_failed_refunded` bildirishnomasi (`payload: {jobId, points}`, kalit `job:<id>`, tranzaksion) qo'shadi. `spend_key` yo'q (to'lanmagan) job: oddiy `job_done {ok:false}`. Ledger "yo'q" (404) desa: qayta urinmaydi, oddiy xabar + egaga alert. Ledger ishlamasa: xato tashlanadi, hodisa qayta uriniladi (5 marta, keyin dead-letter). **Bot matnlari (uz/ru/en) botning ishi: `job_failed_refunded` turi `payload {jobId, points}` bilan keladi.**
3. **Umumiy alert** (`alerts.ts`, `scheduler.ts`, `outbox-consumer.ts`): har bir jadval xatosi va har bir yiqilgan job egaga bot orqali; matn faqat jadval/job turi nomi va natija (xato matni, prompt, foydalanuvchi id yo'q), kalit bo'yicha 6 soatda bir marta. `OWNER_CHAT_ID`/`BOT_TOKEN` yo'q bo'lsa jim qolmaydi: jadval uchun `last_error` ga "alert yetkazilmadi" qo'shiladi, job uchun hodisa yiqiladi (qayta uriniladi). Telegram tokeni hech qachon xato matniga tushmaydi.
4. **Marafon** (migratsiya `0023_marathon_close.sql`, jadval `core.close_marathons`, har 10 daqiqada). Ball = foydalanuvchining **o'z mahalliy kunida** (`core.users.timezone`) shaxsiy daraxtiga kelgan, **boshqa** foydalanuvchilarning, o'chirilmagan taxminlari soni (bir taxminchi bir daraxtga bitta). Tartib: ball kamayish, keyin daraxt yoshi (eskisi oldin), keyin daraxt id. Top 100 mukofot oladi: 1-o'rin 50, 2-3: 30, 4-10: 15, 11-100: 5 (kunlik 50 limit ichida). Kun tugagan (`day+1` mahalliy yarim tun o'tgan) `open` marafonlar yopiladi; qator yo'q bo'lsa oxirgi 3 kun uchun (kimdir ball olgan bo'lsa) yaratiladi (ish to'xtab qolsa yetib oladi). Qatorlar `for update skip locked` bilan, ikkinchi yurish hech narsani o'zgartirmaydi. Mukofotni mavjud `payRewards` to'laydi va `paid` qiladi.

## API route spetsifikatsiyasi (ochiq ish, `services/api`; PR #9 birlashgandan keyin)
`POST /v1/jobs` `{kind, params}` (Telegram initData bilan autentifikatsiya):
1. `kind` va `params` ni zod bilan tekshirish (`ParamSchemas`: `services/worker/src/params.ts`; API uchun `packages/shared` ga ko'chirish kerak bo'ladi, hozir faqat nusxa-moslik testi bor).
2. Job id ni **API yaratadi** (`crypto.randomUUID()`), spend kaliti `job:<id>`.
3. Narx ledgerdan: `POST /v1/spend {userId, itemId, idempotencyKey: "job:<id>"}` (`itemId`: `ai_image`, `ai_video`, `video_greeting` (birinchisi bepul); `poem` uchun ledgerda narx yo'q, spend chaqirilmaydi va `spend_key = null`). `409 ALREADY_OWNED`, `404`, balans yetmasa `409/422` foydalanuvchiga qaytariladi, job yaratilmaydi.
4. `select * from jobs.enqueue($user, $kind, $params, 'job:<id>', $spendKeyOrNull, $id)` (API roli `archajon_core` bilan, jadvalga tegmasdan).
5. Enqueue yiqilsa: API darhol `POST /v1/spend/refund {userId, idempotencyKey: "job:<id>"}` chaqiradi (job yaratilmagan, worker bilmaydi).
6. Javob `{jobId, created}`; takror so'rov (xuddi shu id/kalit) bir xil `jobId` qaytaradi, ikkinchi marta pul olinmaydi (spend va enqueue ikkalasi kalit bo'yicha idempotent).
7. Foydalanuvchi uchun tezlik cheklovi (kuniga/soatiga) va selfi yuklash yo'li alohida.

## Ochiq ishlar
**Kod**
- API route (yuqorida) va `ParamSchemas` ni `packages/shared` ga ko'chirish.
- Alert throttle'i **jarayon xotirasida** (6 soat): worker qayta ishga tushsa yoki ikkita worker jarayoni bo'lsa takror xabar mumkin. Kerak bo'lsa bazaga ko'chirish (kichik jadval).
- Marafon uchun `fraud_flags` uslubidagi belgi **yo'q**: `core` da bunday mexanizm mavjud emas (`ledger.fraud_flags` ledger sxemasida, worker `core` dan ledger'ga yozmaydi). Shubhali holat (masalan, yangi ochilgan akkauntlardan to'plangan taxminlar) hozir faqat hujjatlashtirilgan; bir taxminchi bir daraxtga bittadan ortiq yubora olmaydi (unikal indeks), bu eng oddiy suiiste'molni yopadi.
- Marafon natijasi haqida foydalanuvchiga bildirishnoma yo'q (mukofot to'langanda ledger balansi o'zgaradi xolos).
- `core.close_marathons` har yurishda `distinct timezone` ni foydalanuvchilar jadvalidan oladi: millionlab qatorda hajm testi (`run-volume-test.sh`) hali marafon uchun yozilmagan.
- `job_failed_refunded` matnlari botda (uz/ru/en), `job_done` ok:false matni bilan birga.
**Egasi qarori**
- Juda kichik kogortada (masalan, bitta timezone'da bitta faol foydalanuvchi) 1-o'rin 50 ball oladi: minimal kogorta hajmi kerakmi?
- Bitta foydalanuvchi bir UTC kunda ikkita marafon mukofotini (to'xtab qolgandan keyin yetib olishda) olsa, ikkinchisi 50/kun limitiga uriladi va keyingi kunga qoladi (yo'qolmaydi). Shu xulq qabul qilinadimi?
- `poem` ledgerda narxsiz: bepul qoladimi yoki narx qo'shiladimi?
**Tashqi**
- ClamAV (hsm'da bloklangan): kirish skani hozir tur/hajm/belgi/hash tekshiruvi bilan, `CLAMD_HOST` berilgach avtomatik.
- Haqiqiy OpenAI/Gemini kalitlari: provayder mijozlari faqat soxta `fetch` bilan tekshirilgan; narxlar `costs.ts` da taxminiy.
- Chrome hsm'da yo'q (`CHROME_EXECUTABLE`): Remotion render testi mahalliy Chrome bo'lmasa o'tkazib yuboriladi.
- Haqiqiy Telegram bilan reconciliation smoke (egasi tokeni bilan) hali yurmagan.
