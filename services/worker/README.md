# services/worker: AI va video ishchisi (AGENT BRIEF)

**Egalik:** `services/worker/**`, `apps/video/**` (Remotion). Yozish: schema `jobs`. Ball yechishga huquq YO'Q: so'rovdan oldin ledger yechgan bo'ladi; muvaffaqiyatsizlikda `refund` so'raydi.
**Kirish:** `packages/shared`, `ARCHITECTURE.md`, AI API kalitlari serverda.

## Qilinadi
- `jobs.claim` bilan N ishni olish, `run_after` bilan qayta urinish (max_attempts), `cost_micro_usd` yozish (birlik iqtisodiyoti).
- Turlar: `poem` (ChatGPT/Gemini), `ai_image`, `ai_video`, `greeting_video` (Remotion + ffmpeg, 540x960 h264, ismli).
- Natija fayllari `~/apps/archajon/media/`, `result` JSON; `job.finished.v1` outbox.
- Yuz biometrikasi: selfi faqat ishga zarur muddatga saqlanadi, 24 soatdan keyin o'chiriladi.

## Qabul mezonlari
1. Ikki worker bir ishni olmaydi (DB testi bor); qulab tushgan worker ishi qayta olinadi.
2. Provayder xatosida qayta urinadi, oxirida `failed` + refund so'rovi; tannarx yoziladi.
3. Remotion render haqiqiy hsm'da o'lchanadi (kadr/s) va hisobotga yoziladi. `pnpm typecheck && pnpm test` yashil.

## Kengaytmalar (ARCHA.28, `docs/worker/STATUS.md`)
- **Job yaratish**: API `jobs.enqueue(...)` SQL funksiyasini chaqiradi (migratsiya 0022), jadvalga tegmaydi; `spend_key` jobda saqlanadi.
- **Avtomatik qaytarish**: `job.finished.v1` `ok=false` bo'lsa outbox iste'molchisi ledgerdan `POST /v1/spend/refund` (kalit = `spend_key`) so'raydi va foydalanuvchiga `job_failed_refunded` bildirishnomasini qo'shadi.
- **Egaga alert** (`OWNER_CHAT_ID` + `BOT_TOKEN`): har bir jadval xatosi va yiqilgan job, 6 soatda bir marta, faqat nom/son. Sozlanmasa jim qolmaydi (`last_error` / hodisa yiqiladi).
- **Marafon**: jadval `core.close_marathons` (har 10 daqiqada) kunni foydalanuvchi mahalliy vaqtida yopadi; mukofotni `ledger.pay_rewards` to'laydi.
- Tekshiruv: `pnpm worker:coverage --strict`, `node packages/db/scripts/mutate-worker.mjs`.
