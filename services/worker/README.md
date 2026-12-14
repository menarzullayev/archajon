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
