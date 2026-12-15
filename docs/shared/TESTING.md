# packages/shared: sinov turlari va qanday ishga tushiriladi

| Nima | Buyruq | Natija |
|---|---|---|
| Faqat shared | `pnpm --filter @archajon/shared test` | 75+ test |
| Hammasi | `pnpm check` | typecheck + barcha paket/servis testlari |
| 100% o'lchovi | `pnpm shared:coverage --strict` | `SHARED COVERAGE COMPLETE` |
| Mutatsiya isboti | `node packages/db/scripts/mutate-shared.mjs` | `docs/shared/mutation-report.json` |

## Fayllar (`packages/shared/test`)

- `events.test.ts`: topic nomi `<nom>.v<N>`; namunalar (`docs/shared/event-samples.json`: `valid` hamon o'tadi, `invalid` hamon rad); `docs/shared/events.schema.json` bilan kod bir xil; buzuvchi o'zgarish aniqlagichi (`breaking.ts`) va uning salbiy testlari; topic o'chirilmagan.
- `event-wiring.test.ts`: har topicning `services/*/src` yoki migratsiyada yozuvchisi va `services/*/src` da o'quvchisi bor; yo'q bo'lsa ruxsat ro'yxatida (`NO_PRODUCER`, `NO_CONSUMER`) sabab bilan turishi shart; ro'yxat eskirsa yiqiladi; koddagi yoki migratsiyadagi har topic `EventSchemas` da bor.
- `prices-contract.test.ts`: `PRICES_VERSION` va `docs/shared/prices.json`.
- `ledger-contract.test.ts`: `docs/shared/ledger.schema.json` (hamma zod sxema + sabablar + AJ kodlar), buzuvchi o'zgarish yo'q.
- `errors.test.ts`: ledger/API manbasidagi har kod va status `errors.ts` da; ro'yxatda eskirgan kod yo'q; har kodning i18n kaliti uz/ru/en da bor.
- `i18n.test.ts`: kalitlar to'liqligi, `{placeholders}` va `/buyruq`lar bir xilligi, ru/en tarjima, botda nusxa yo'q.
- `crypto.test.ts`, `crypto-extra.test.ts`, `outbox.test.ts`, `shared.test.ts`, `contracts.test.ts`: shifrlash/AAD/rotation/tamper, outbox iste'molchisi, narx/ledger/config/links/regions.

## Snapshotni yangilash (faqat ko'rib chiqilgan o'zgarishdan keyin)

Snapshot fayllari (`docs/shared/events.schema.json`, `prices.json`, `ledger.schema.json`) qo'lda tahrirlanmaydi. O'zgarishdan keyin:

```powershell
$env:SHARED_SNAPSHOT_UPDATE = '1'; pnpm --filter @archajon/shared test; Remove-Item Env:SHARED_SNAPSHOT_UPDATE
```

Yangilash rejimi ham qoidalarni buzdirmaydi:
- **Hodisa:** buzuvchi o'zgarish bo'lsa yangilashni rad etadi (`refusing to update the snapshot`). To'g'ri yo'l: yangi `<nom>.v<N+1>` topic qo'shing (eskisi qoladi, eski namunalar o'tishda davom etadi), unga namunalar yozing (`event-samples.json`), yozuvchi/o'quvchi qo'shing yoki `event-wiring.test.ts` ro'yxatiga sabab bilan kiriting.
- **Narx:** `PRICES_VERSION` ni **avval** oshiring (`packages/shared/src/prices.ts`), keyin yangilang; versiya bir xil bo'lsa-yu narx boshqacha bo'lsa test va yangilash ikkalasi ham yiqiladi. Keyin `packages/db/test/migrate.test.ts` dagi `PRICES_VERSION` qiymati va baza `price_catalog` seedi (yangi migratsiya) ham mos kelishi kerak.
- **Ledger:** olib tashlangan sabab, yangi majburiy maydon, torayigan tur, o'zgargan `AJ` kod rad etiladi.

## Yangi xato kodi qo'shilsa

Servisda yangi `error: 'X'` yoki `new ApiError(status, 'X')` yozsangiz, `packages/shared/src/errors.ts` ga `X` ni status va i18n kaliti bilan qo'shing (kalitni `i18n/uz.ts`, `ru.ts`, `en.ts` ga ham). Aks holda `errors.test.ts` yiqiladi. Bu boshqa sessiyalar qo'shgan yangi marshrutlarga ham tegishli (masalan `routes/reports.ts`).

## Yangi matn qo'shilsa (i18n)

Kalitni `uz.ts` ga qo'shing (tur `Key` shundan olinadi), keyin `ru.ts` va `en.ts` ga: kompilyator va `i18n.test.ts` to'liqlikni, `{placeholders}` va `/buyruq`lar bir xilligini talab qiladi.

## Mutatsiya

`docs/shared/mutations.json` har qoidani bitta o'zgartirish bilan buzadi (`find` kodda aniq 1 marta uchrashi shart), tegishli testlarni ishga tushiradi va **yiqilishini** talab qiladi. Yangi qoida = yangi mutatsiya + `docs/shared/coverage.json` dagi katak.
