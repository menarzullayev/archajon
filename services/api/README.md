# services/api: Mini App backend (AGENT BRIEF)

**Egalik:** `services/api/**`, `apps/miniapp/**` (statik Mini App). Yozish: schema `core`. Ball/pulga faqat `ledger` HTTP orqali.
**Kirish:** `packages/shared`, `ARCHITECTURE.md`, `DATABASE_URL_CORE`, the feature list (X1-X20) and the 3D tree prototype.

## Qilinadi
Hono, 127.0.0.1:8030, Mini App statikasi shu servisdan.
- Auth: `initData` HMAC (`WebAppData`) + `auth_date` eskirishi; `initDataUnsafe` ga ishonmaslik. Sessiya qisqa muddatli token.
- Daraxt (yaratish, 10 savol, mavzu, daraja, dizayn), taxmin (UNIQUE), ornament, reyting (kunlik/viloyat/do'stlar), maktublar (1-yanvargacha faqat ishora), jamoa archasi, Santa xonalari, onboarding, til (uz/ru/en; kk/tg keyin).
- Referral havolasi `startapp=tree_<id>`; yangi foydalanuvchini aniqlab ledger'ga `referral` yuboradi.
- Outbox: `user.registered.v1`, `tree.created.v1`, `guess.submitted.v1`.

## Qabul mezonlari
1. Salbiy: noto'g'ri/eskirgan initData, o'z archasiga taxmin, ikkinchi taxmin, score>10, 500 belgidan uzun maktub, boshqa birovning daraxtini tahrirlash.
2. Maktub matni `opens_at` dan oldin hech qachon API javobida ko'rinmaydi (testlangan).
3. initData va tokenlar loglanmaydi. `pnpm typecheck && pnpm test` yashil.

## ARCHA.32 va ARCHA.30 sozlamalari
`ANON_PEPPER` (voronka hodisalari uchun anonim id; yo'q bo'lsa hodisalar yozilmaydi), `BOT_URL` (botning ichki support marshrutlari), `ADMIN_ADJUST_DAILY_LIMIT` (qo'lda ball kunlik jami, standart 2000). Admin amallari: `docs/admin/STATUS.md`.
