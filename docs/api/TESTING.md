# API: sinov turlari va qanday ishga tushiriladi

| Nima | Buyruq | Natija |
|---|---|---|
| Hamma API testlari | `pnpm --filter @archajon/api test` | 55 fayl, ~805 test (embedded PostgreSQL). Fayllar parallel: har vitest ishchisiga migratsiya qilingan bazaning nusxasi `archajon_w<N>` (`API_TEST_WORKERS`, standart 6; GitHub'da 4 va 3 bo'lak `--shard`). Lokal: 450 s -> ~104 s |
| 100% o'lchovi | `pnpm api:coverage --strict` | `API COVERAGE COMPLETE` |
| Mutatsiya isboti | `pnpm api:mutate` (`--only <id yoki AP06>`, `--list` qo'shsa bo'ladi) | `docs/api/mutation-report.json` |
| OpenAPI qayta yaratish | `pnpm --filter @archajon/api openapi` | `docs/api/openapi.json` |
| Kechikish, 1M foydalanuvchi | `API_LATENCY=1 pnpm --filter @archajon/api exec vitest run test/latency.test.ts` | pastdagi jadval; odatiy ishda o'tkazib yuboriladi |

## Test fayllari
- `auth.test.ts`, `security.test.ts`: initData, sessiya, ban, HMAC. `security.test.ts` OPS ro'yxatidagi **har bir** marshrutni aylanib chiqadi (tokensiz, soxta, muddati o'tgan, ban, xodim emas, imzo xatolari).
- `idor.test.ts`: ikkinchi foydalanuvchi birinchisining resursiga tegolmasligi; id bor har bir marshrut matritsada yoki "ochiq" ro'yxatda bo'lishi shart (yangi marshrut qo'shilsa test yiqiladi).
- `validation.test.ts`: har bir body uchun JSON emas / bo'sh / maydon yo'q / noto'g'ri tur / ortiqcha maydon; yo'l id'lari; query chegaralari.
- `errors.test.ts`: DB xato kodlari -> HTTP jadvali. `contract.test.ts`: har bir marshrutning haqiqiy javobi `src/openapi.ts` javob sxemasiga mos. `openapi.test.ts`: `docs/api/openapi.json` kod yaratganiga teng va app marshrutlari bilan bir xil.
- `load-race.test.ts`: parallel ssenariylar 1-11 (pastda). `latency.test.ts`: 1M (bayroq bilan).

## Poyga/yuk ssenariylari (`load-race.test.ts`)
1. Bitta yangi foydalanuvchining 30 parallel kirishi: bitta qator, bitta `user.registered`, bitta `isNew`; 60 turli foydalanuvchi.
2. Bitta daraxt havolasi orqali 25 parallel ro'yxatdan o'tish: har biri bitta referal krediti; bir foydalanuvchining 15 parallel kirishi: bitta kredit.
3. Bitta daraxtga 120 parallel taxminchi + 120 maktub + 180 parallel o'qish: 120 qator, daraj to'g'ri, slotlar 0..119 takrorsiz.
4. Bitta maktubni 20 parallel ochish: hammasi bitta idempotentlik kalitiga ega, bitta `letter_unlocks` qatori.
5. Tezlik chegarasi aniq: 200 parallel o'qishdan aynan 50 o'tadi; yozish 20/40; kirish IP bo'yicha 30/100.
6. Parallel o'chirish/tiklash: aynan bittasi `deleted:true`, bittasi `restored:true`, 500 yo'q.
7. 10 bir xil shikoyat: bitta 201, to'qqiz 409. 8. 10 parallel apellatsiya qarori: bitta qaror. 9. 10 parallel o'chirish so'rovi va eksport: bittadan.
10. 20 parallel o'tkazma, bir kalit: hammasi `tr:<jo'natuvchi>:<kalit>`. 11. 150 foydalanuvchi to'liq oqim: 600 taxmin, 150 takror = 409, darajalar to'g'ri.
Ledger soxta (`FakeLedger`): uning o'z poygalari `docs/ledger`da. Bu yerda isbotlangan: API bitta kalit yuboradi va o'zi ikkilanmaydi.

## Kechikish: 1 000 000 foydalanuvchi, 1 000 000 daraxt, 3 000 000 taxmin, 16 parallel
Embedded PostgreSQL, dasturchi kompyuteri, ishlab chiqarish uskunasi emas. Daraxtlarning birinchi 200 000 tasida 10 savoldan bor (viktorina/taxmin uchun), qolganlari faqat ko'rish uchun. Chegara: p99 < 250 ms, xato 0, oxirida daraja = taxmin soniga mos.

| Endpoint | so'rov | p50 ms | p95 ms | p99 ms | max ms | xato |
|---|---|---|---|---|---|---|
| GET /v1/me | 3000 | 4.6 | 7.5 | 14.5 | 76.4 | 0 |
| POST /v1/auth (existing user) | 2000 | 47.6 | 61.4 | 74.8 | 87.3 | 0 |
| GET /v1/trees/:id | 3000 | 3.4 | 5.1 | 6.6 | 13.4 | 0 |
| GET /v1/trees/me | 2000 | 2.9 | 3.9 | 4.6 | 5.2 | 0 |
| GET /v1/trees/:id/quiz | 2000 | 2.6 | 4 | 5.1 | 10.6 | 0 |
| POST /v1/trees/:id/guess | 3000 | 5.9 | 8.8 | 11.9 | 14.3 | 0 |
| GET /v1/trees/:id/ornaments | 3000 | 3.3 | 4.1 | 4.9 | 6.2 | 0 |
| GET /v1/leaderboard?scope=day (cache) | 1500 | 3.4 | 6.2 | 8.8 | 10.8 | 0 |
| GET /v1/leaderboard?scope=region (cache) | 1500 | 4 | 5.9 | 7.3 | 19.1 | 0 |
| GET /v1/leaderboard?scope=friends (live) | 1000 | 3.7 | 5.5 | 6.8 | 7.4 | 0 |
| POST /v1/trees/:id/letters | 2000 | 3.8 | 6.2 | 8.9 | 12.1 | 0 |
| GET /v1/trees/me/letters | 1000 | 3.3 | 6 | 7.5 | 8 | 0 |
| POST /v1/reports | 1000 | 4.5 | 6.7 | 12.2 | 12.9 | 0 |
| GET /v1/me/deletion | 1500 | 1.7 | 2.5 | 3.2 | 3.7 | 0 |

`POST /v1/auth` sekinroq (p50 ~48 ms): har so'rovda initData HMAC va bir tranzaksiya (upsert); chegaradan ancha past.

## Mutatsiya isboti
`docs/api/mutations.json` har bir yozuvi `services/api/src` ichida bitta qoidani buzadi; `mutate-ledger.mjs --dir docs/api` buzilmagan kod testlari o'tishini tekshiradi, mutatsiyani qo'llaydi, ko'rsatilgan testlar **yiqilishini** talab qiladi va faylni har doim tiklaydi (sha256). Natija `mutation-report.json`; `api-coverage` faqat `caught: true` bo'lganlarni dalil deb qabul qiladi.
Mutatsiya yig'ish davomida topilgan test bo'shliqlari: referal qayta yozilishi (`auth.test.ts` ikkinchi kirish holatini tekshirmagan edi, tuzatildi), eksport yo'li (haqiqiy fayl endi `private/key.json` da yaratiladi), yopiq maktub matni (SQL himoyasi ortiqcha qatlam: mutatsiya yo'nalish darajasiga ko'chirildi).
