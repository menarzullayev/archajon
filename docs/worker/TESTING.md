# Worker: sinov turlari va qanday ishga tushiriladi

| Nima | Buyruq | Natija |
|---|---|---|
| Hamma servis va paket testlari | `pnpm check` | worker __WORKER_TESTS__ test (embedded PostgreSQL, har sxema o'z roli bilan), boshqalari ham |
| Faqat worker | `pnpm --filter @archajon/worker test` | |
| 100% o'lchovi | `pnpm worker:coverage --strict` | `WORKER COVERAGE COMPLETE` |
| Mutatsiya isboti | `node packages/db/scripts/mutate-worker.mjs` (`--only <id yoki W07>`, `--list`) | `docs/worker/mutation-report.json` |
| SQL testlar (0022-0023 ham) | `bash packages/db/scripts/run-sql-tests.sh` | hsm'dagi vaqtinchalik bazada; `V8 ... PASS` qatorlari |

## Testlar nimani qamraydi (`services/worker/test`)
- `real-roles.test.ts`: **hamma** 24 jadval (schedule) haqiqiy bazada, har biri o'z sxemasining roli bilan bir tickda ishlaydi (hech biri yiqilmasa, hech bir handler o'z roli ruxsat bermagan SQL yubormaydi); noto'g'ri rolga yuborilgan so'rov bazada rad etiladi (`42501`); outbox reaksiyalari (guess/job/payment/refund/gift) haqiqiy `core` ga yoziladi va payload haqiqiy JSON **obyekt** ekani tekshiriladi.
- `real-flows.test.ts`: oxirigacha oqimlar: eksport (4 sxema), maktub media skani, fayl tozalash, akkaunt o'chirish kaskadi, Stars reconciliation.
- `enqueue.test.ts`: `jobs.enqueue` (API roli faqat shuni chaqira oladi; boshqa rollar rad etiladi); har bir to'g'ri/noto'g'ri param shakli ham SQL, ham zod (`params.ts`) bilan taqqoslanadi; 30 parallel bir xil so'rov = 1 job.
- `job-refund.test.ts`: muvaffaqiyatsiz job -> `refundSpend` (kalit `job:<id>`) -> `job_failed_refunded` bildirishnomasi -> egaga alert; **haqiqiy `services/ledger` ilovasi** bilan (HMAC imzo, qaytarish bir marta, 40 parallel takror yetkazish).
- `alerts.test.ts`: har bir jadval xatosi egaga xabar (faqat nom), 6 soatlik throttle chegarasi, token xatolarga tushmaydi, sozlanmagan bo'lsa xato `last_error` da qoladi.
- `marathon.test.ts`, `closing-and-paying.test.ts`: marafonni yopish (mahalliy kun, boshqalarning taxmini, 1/2-3/4-10/11-100 mukofot, top 100, teng ball = eski daraxt), 12 parallel yopuvchi, `payRewards` haqiqiy ledger orqali (kunlik limit 50), ish to'xtab qolgandan keyingi "catch-up", ikki worker bir vaqtda to'lasa ham bir marta.
- `race.test.ts`: 40 parallel `jobs.claim`, lock muddati tugagan jobni 12 worker talashadi, bazaga yozish uzilganda (chaos) job `running` da qoladi va keyin bir marta tugaydi, sekin worker kech yozsa hech narsa o'zgarmaydi, 6 parallel outbox pass.
- Eskilar: `runner`, `scheduler`, `scan`, `media-scan`, `exports`, `rewards`, `maintenance`, `ledger-integrity`, `cron`, `clamd`, `params`, `render`; yangilar: `providers` (soxta fetch: so'rov shakli, kalit faqat sarlavhada), `config` (env xatosi faqat o'zgaruvchi nomini aytadi).
- `packages/db/tests/v8_worker_test.sql`: `core.marathon_reward`, `core.marathon_scores`, `core.close_marathons` (kun chegarasi, top 100, ikkinchi yurish hech narsani o'zgartirmaydi) va `jobs.enqueue` (rol, har bir tekshiruv uchun salbiy holat).

## Muhim eslatmalar
- **Testlar bir bazani bo'lishadi** (fayllar ketma-ket ishlaydi). Foydalanuvchi id'lari `uid()` bilan (yuklangan vaqtdan boshlab) ajratiladi; navbatdagi joblar `jobs.jobs` da qoldirilmaydi (boshqa fayl runner'i ularni olib qo'ymasligi uchun).
- **Haqiqiy tashqi xizmatlarga ulanmaydi**: Telegram, OpenAI/Gemini, valyuta lentalari soxta `fetch` bilan. Haqiqiy kalit/token kerak bo'lgan smoke yo'q: `STATUS.md` da "tashqi" qismida.
- **ClamAV** bloklangan (hsm'da yo'q): `clamd` mijozi soxta TCP server bilan tekshiriladi (yopiq-xavfsiz: xato = "toza" emas).

## Mutatsiya isboti
`docs/worker/mutations.json` har yozuvi bitta qoidani buzadi (fayl, almashtiriladigan bir qator, qaysi testlar yiqilishi kerak). Fayl SQL migratsiya ham bo'lishi mumkin (testlar migratsiyalarni diskdan har yurishda qo'llaydi). `mutate-worker.mjs` avval buzilmagan kodda testlar o'tishini tekshiradi, keyin har mutatsiyani qo'llaydi, testlarni ishga tushiradi va **yiqilishini** talab qiladi; fayl har doim tiklanadi (sha256 bilan tekshiriladi). Omon qolgan mutatsiya = testlar o'sha qoidani himoya qilmaydi. `--only` bilan yurish hisobotdagi faqat o'sha yozuvlarni yangilaydi. Mutatsiya paytida worker fayllarini **tahrirlamang** (vaqtincha o'zgartirilgan bo'ladi).
