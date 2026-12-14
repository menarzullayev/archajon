# services/ledger: ball va to'lovlar (AGENT BRIEF)

**Egalik (faqat shu fayllar):** `services/ledger/**`. Yozishga mumkin schema: `ledger`. Boshqa servis kodiga, `packages/db/migrations` ga tegmang (migratsiya o'zgarishi kerak bo'lsa so'rov yozing).
**Kirish:** `packages/shared` (`ApplyEntryRequest/Response`, `InvoicePayload`, `POINT_PACKS`, `PRO_SUBSCRIPTION`), `ARCHITECTURE.md`, `DATABASE_URL_LEDGER`.

## Qilinadi
HTTP (Hono, 127.0.0.1:8031, HMAC imzo majburiy):
- `POST /v1/entries` -> `ledger.apply_entry` (shartnoma: `ApplyEntryRequest`); `AJ001` -> 409 `INSUFFICIENT_POINTS`.
- `GET /v1/balance/:userId`.
- `POST /v1/stars/pre-checkout` (payload + narx katalogdan tekshiruv; noto'g'ri bo'lsa rad).
- `POST /v1/stars/paid` (bir tranzaksiya: `stars_payments` + ball/obuna/entitlement + outbox). Takroriy `telegram_charge_id` = muvaffaqiyatli no-op.
- `POST /v1/stars/refund` (Telegram `refundStarPayment`, ball qaytarish, holat `refunded`).
- Pro obuna: davr uzaytirish/expire. Referral anti-fraud: o'ziga-o'zi, bir foydalanuvchiga ikki marta, `banned` hisoblardan ball bermaslik.
- Outbox: `points.changed.v1`, `payment.paid.v1`.

## Qabul mezonlari (hammasi o'lchanadi)
1. Integratsiya testlari haqiqiy PG18 ga qarshi (`packages/db/scripts/run-sql-tests.sh` o'tadi + servis testlari).
2. Salbiy testlar: noto'g'ri imzo, noto'g'ri payload, narx mos kelmasligi, takroriy charge, ortiqcha sarf, banned referal.
3. Parallel 30 so'rov bir kalit = bitta yozuv.
4. `pnpm typecheck && pnpm test` yashil. Hech qanday sir logga chiqmaydi.
