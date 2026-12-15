# Admin UI: API bo'shliqlari va shartnomalar (apps/admin)

`apps/admin` faqat `POST /v1/admin/actions` va `GET /v1/admin/actions` ga tayanadi. Pastdagilar UI qurishda topilgan bo'shliqlar; hech biri UI ichida "soxta" yopilmagan. `services/api` va `packages/shared` shu ishda o'zgartirilmadi (api-gaps sessiyasi egasi).

## 1. Veb-kirish: `POST /v1/auth/oidc` (YOPILDI: ARCHA.35, `docs/api/STATUS.md`; haqiqiy Telegram bilan hali sinalmagan, Client ID/Secret kerak)
Klient to'liq tayyor (`apps/admin/src/auth/oidc.ts`), `VITE_TG_OIDC_CLIENT_ID` bo'sh bo'lsa tugma o'chirilgan va sababi yozilgan.

**Klient nima qiladi:** `https://oauth.telegram.org/auth` ga `client_id`, `redirect_uri` (= admin sahifasining o'z manzili, query'siz), `response_type=code`, `scope=openid profile`, `state`, `nonce`, `code_challenge` (S256), `code_challenge_method=S256` bilan yo'naltiradi; `verifier/state/nonce` `sessionStorage` da (bir martalik, qaytganda o'chiriladi); qaytganda `state` mosligi tekshiriladi, kod manzil satridan olib tashlanadi.

**API nima qilishi kerak (so'rov):**
```
POST /v1/auth/oidc          (ommaviy, tezlik chegarasi bilan)
{ "code": string, "codeVerifier": string(43..128), "redirectUri": string(url), "nonce": string }
200 { "token": string, "expiresIn": number, "user": { id, firstName, languageCode, region, isNew } }   // /v1/auth bilan bir xil shakl
401 { "error": "UNAUTHORIZED" }   // har qanday tekshiruv xatosi, sababni tashqariga aytmasdan
```
1. `redirectUri` ruxsat etilgan ro'yxatda bo'lsin (BotFather "Allowed URLs" bilan bir xil, sozlamadan).
2. Kodni `https://oauth.telegram.org/token` da almashtiradi: `grant_type=authorization_code`, `code`, `redirect_uri`, `code_verifier`, Basic auth = `Client ID:Client Secret` (secret faqat serverda: `TG_OIDC_CLIENT_SECRET`).
3. `id_token` ni `https://oauth.telegram.org/.well-known/jwks.json` bilan **RS256** imzosini tekshiradi; `iss = https://oauth.telegram.org`, `aud = Client ID`, `exp`, `nonce == so'rovdagi nonce` (JWKS keshi, `kid` bo'yicha). `sub` / Telegram id ni oladi.
4. Telegram id bo'yicha `core.users` ni topadi/yaratadi (initData bilan bir xil shaxs), keyin oddiy sessiya tokeni beradi (qisqa muddat: staff uchun ~1 soat; klient tokenni faqat xotirada saqlaydi, qayta yuklashda yana OIDC).
5. Rol `core.admin_users` dan o'qiladi (o'zgarmagan). COOP sarlavhasi `same-origin-allow-popups` (ARCHA.33).
Egasi qilishi kerak: BotFather > Login Widget'da Client ID/Secret yaratish, admin manzilini Allowed URLs ga qo'shish, `VITE_TG_OIDC_CLIENT_ID` ni build'ga berish. Endpointlar manzillari Telegram hujjatidan (oauth.telegram.org `/auth`, `/token`, `/.well-known/jwks.json`); qidiruv natijasida tasdiqlandi, to'liq parametr ro'yxati sahifa matnidan tekshirilmagan: **birinchi haqiqiy kirishda sinash kerak (SKIPPED: Client ID yo'q)**.

## 2. Sahifalash: kursor/offset yo'q
Admin amallarida faqat `limit` bor (`content.reports_list`, `moderation.appeals_list`, `moderation.history`, `admin.audit`, `admin.view_log`, `users.requests`); UI "Yana yuklash" bilan `limit` ni 20 -> 40 -> ... (max 100, jurnallar 200) oshiradi va API'dan qayta so'raydi. Qolgan ro'yxatlar (refund, fraud, taqiqlangan so'zlar, promo, huquqiy hujjat, ticket, flag) `limit`siz hammasini qaytaradi: UI 20 tadan bo'lib ko'rsatadi. Kerak: `cursor` (id bo'yicha `before`) va `hasMore`; 100 dan oshganda eski yozuvlarga yetib bo'lmaydi.

## 3. Boshqa bo'shliqlar
| # | Bo'shliq | UI hozir nima qiladi |
|---|---|---|
| 1 | Foydalanuvchilar ro'yxati/jadvali yo'q (faqat `users.search` ID yoki @username bo'yicha, <=10 ta) | Qidiruv + karta; filtr va ommaviy tanlash jadvali qurilmadi |
| 2 | Savollar banki ro'yxati yo'q (`content.question_hide/restore` faqat ID) | ID kiritiladigan forma (Kontent > Savollar) |
| 3 | ~~`admin.audit` filtr qabul qilmaydi~~ **YOPILDI (ARCHA.35)**: ixtiyoriy `actorId`, `action`; UI hali mijoz tomonida filtrlaydi | Yuklangan qatorlar ichida mijoz tomonida filtr |
| 4 | `finance.report_revenue` qatori tipsiz (`unknown[]`) | Birinchi qator kalitlaridan avtomatik jadval; grafik yo'q |
| 5 | Kunlik rollup faqat `dau` (STATUS.md ochiq ish #7) | Dashboard har metrika uchun ustunli grafik; ko'proq metrika API ishi |
| 6 | Support javob shablonlari API'da yo'q (STATUS #4) | 3 ta mijoz tomoni shablon (uz/ru/en), faqat matn maydonini to'ldiradi |
| 7 | Yopiq media faylini ko'rish yo'q (STATUS #5) | Faqat tavsif (tur, davomiylik, hajm) |
| 8 | Qo'lda zaxira ishga tushirish yo'q (STATUS #3) | Faqat holat ko'rinadi |
| 9 | `inbox.poll`/`inbox.summary` UI'da ishlatilmadi (bot uchun mo'ljallangan) | Dashboard `system.status` va `owner_stats` dan yig'iladi |
| 10 | Shikoyat qilingan maktub/media ro'yxati (`moderation.reports_list`) maktub ID'sini alohida maydonda bermaydi | Moderator maktub ID'ni qo'lda kiritadi (Moderatsiya > Maktub/media) |
| 11 | Katalog (`GET /v1/admin/actions`) amal sxemasini bermaydi | Maydon cheklovlari (-500..500, kod regex, ...) UI'da API zod sxemasidan qo'lda ko'chirilgan; API baribir rad etadi |
| 12 | `openapi.json` da `/v1/auth/oidc` yo'q, amal natijalari `unknown` | Natija tiplari UI ichida qo'lda; kontrakt testi yo'q (faqat soxta API) |
