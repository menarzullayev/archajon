# Ledger: sinov turlari va qanday ishga tushiriladi

| Nima | Buyruq | Natija |
|---|---|---|
| Hamma servis va paket testlari | `pnpm check` | ledger 112+, worker 149+, api 113+, bot, shared, content, db |
| SQL to'plami (hsm PG18: poygalar, yangilash testlari, V7 ledger) | `bash packages/db/scripts/run-sql-tests.sh` | `V7 ... PASS` bildirishnomalari |
| Hajm + yuklama (1M foydalanuvchi, 28 reja tekshiruvi, pgbench) | `LOAD=1 bash packages/db/scripts/run-volume-test.sh` | `VOLUME CHECK PASS`, `LOAD CHECK PASS` |
| Servis poyga/chaos ssenariylari 1-6 (PLAN 5-bo'lim) | `pnpm --filter @archajon/ledger exec vitest run test/load-race.test.ts` | oddiy testlar bilan birga ishlaydi |
| Servis kechikishi, 1M hisob + 3M yozuv (ssenariy 7) | `LEDGER_LATENCY=1 pnpm --filter @archajon/ledger exec vitest run test/latency.test.ts` | pastdagi jadval; odatiy ishda o'tkazib yuboriladi (SKIPPED) |
| Mutatsiya isboti | `node packages/db/scripts/mutate-ledger.mjs` (`--only <id yoki L12>`, `--list`) | `docs/ledger/mutation-report.json` |
| 100% o'lchovi | `pnpm ledger:coverage --strict` | `LEDGER COVERAGE COMPLETE` |

## Poyga/chaos ssenariylari (`services/ledger/test/load-race.test.ts`)
1. Bir foydalanuvchiga 50 parallel sarf: aniq balans yetgancha o'tadi, qolgani `INSUFFICIENT_POINTS`, balans 0, yozuvlar yig'indisi = balans; bir kalit 50 marta = bitta sarf.
2. Bir to'lovga parallel `paid` + `refund` (8 aylanish): yakunda doim "qaytarilgan", balans 0, Telegram bir marta chaqirilgan.
3. Bir invoice uchun 20 parallel pre-checkout/paid: bitta kredit; 20 parallel invoice so'rovi: bitta invoice va bitta Telegram havolasi.
4. Obuna: parallel yangilash + refund: refund qilingan to'lov hech narsani moliyalamaydi; Pro faqat to'langan davr borida; Telegram refund bir marta.
5. Telegram: 502 (hech narsa o'zgarmaydi, qayta urinish mumkin), invoice havolasi yiqilsa foydalanuvchi bloklanmaydi, sekin Telegram (300 ms) paytida ikkinchi refund o'tmaydi.
6. Reconciliation parallel to'lov/sarf/o'tkazma/refund paytida soxta signal bermaydi; haqiqiy buzilish keyin topiladi.

## Kechikish (ssenariy 7): 1 000 000 hisob, 3 000 000 yozuv, 16 parallel, ishlab chiqarish uskunasi emas
Embedded PostgreSQL, dasturchi kompyuteri. Maqsad: so'rovlar skan qilmayotganini ko'rsatish (reja buzilsa kattalik tartibida sakraydi). Chegara: p99 < 250 ms, xato 0, oxirida har hisob balansi = yozuvlar yig'indisi.

| Endpoint | so'rov | p50 ms | p95 ms | p99 ms | max ms | xato |
|---|---|---|---|---|---|---|
| GET /v1/balance/:id | 3000 | 1 | 3.3 | 33.4 | 176.7 | 0 |
| GET /v1/entitlements/:id | 2000 | 1.2 | 1.7 | 2 | 5 | 0 |
| GET /v1/prices | 1000 | 0.9 | 1.6 | 3.4 | 4.3 | 0 |
| POST /v1/entries | 2000 | 2.7 | 4.4 | 7.1 | 17.1 | 0 |
| POST /v1/spend | 2000 | 3.7 | 4.9 | 7.1 | 9 | 0 |
| POST /v1/stars/paid | 1500 | 3.4 | 4.7 | 7.8 | 9.7 | 0 |

(Birinchi so'rovlar sovuq kesh tufayli sekinroq: `balance` p99/max shu sababli.)

## Mutatsiya isboti
`docs/ledger/mutations.json` — har bir yozuv bitta qoidani buzadi (fayl, almashtiriladigan matn, qaysi testlar yiqilishi kerak). `mutate-ledger.mjs` avval buzilmagan kod testlari o'tishini tekshiradi, keyin har mutatsiyani qo'llaydi, testlarni ishga tushiradi va **yiqilishini** talab qiladi; fayl har doim tiklanadi (sha256 bilan tekshiriladi). Omon qolgan mutatsiya = testlar o'sha qoidani himoya qilmaydi. Natija `mutation-report.json`; `ledger-coverage` faqat shu hisobotda `caught: true` bo'lgan mutatsiyalarni dalil sifatida qabul qiladi (`mutation:<id>`).
SQL mutatsiyalari migratsiya fayllarini o'zgartiradi (servis testlari bazani shu fayllardan yaratadi). hsm'dagi eski qo'lda isbotlar (`mutate-0016.sh` va h.k.) alohida qoladi.
