# Huquqiy sahifalar (maxfiylik siyosati va foydalanish shartlari): deploy uchun

Matnlar repoda: `legal/<privacy|terms>.<uz|ru|en|kk|tg|tr|ar>.md` (14 fayl). `uz`, `ru`, `en` egasi tasdiqlagan loyihalardan (ARCHA.36/37), `kk`, `tg`, `tr`, `ar` ularning AI tarjimasi (hech kim tekshirmagan). Versiya **bitta joyda**: `LEGAL_VERSION` (`packages/shared/src/legal.ts`, hozir `2026-12-16`). API da `CONSENT_TERMS_VERSION` va `CONSENT_PRIVACY_VERSION` ning default qiymati shu. Build har bir matnda shu versiya borligini, qoralama belgilari yo'qligini va barcha tillar inglizcha bilan bir xil tuzilishda ekanini tekshiradi, aks holda xato bilan to'xtaydi.

## Manzillar (barqaror)

| URL | Nima |
|---|---|
| `/privacy/<lang>`, `/terms/<lang>` | sahifa (`lang` = uz ru en kk tg tr ar); boshqa til: 404 JSON |
| `/privacy`, `/terms` | 302 -> `/<kind>/<lang>`: `?lang=xx` (qo'llab-quvvatlansa), aks holda `Accept-Language`, aks holda `uz` |
| `/privacy/legal.css`, `/terms/legal.css` | sahifalarning yagona stilli fayli (bir xil fayl) |

Sahifalarda skript, inline stil va tashqi so'rov yo'q; CSP: `default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Kesh: `no-cache` + ETag (304 ishlaydi), `Vary: Accept-Language` faqat yo'naltirishda.

## CTO deploy qiladigan ishlar (men hsm ga tegmadim)

1. **Build** (repo ildizida, har bir deploy va har bir `legal/` o'zgarishidan keyin): `pnpm install --frozen-lockfile && pnpm --filter @archajon/api build:legal`. Natija: `services/api/legal-dist/` (git da yo'q). `pnpm build` ham buni ishga tushiradi.
2. **Env** (API): `LEGAL_DIST_DIR=<repo>/services/api/legal-dist` (mutlaq yo'l). O'rnatilmasa sahifalar o'chiq (404). Agar hsm env da `CONSENT_TERMS_VERSION` / `CONSENT_PRIVACY_VERSION` aniq `v1` qilib qo'yilgan bo'lsa, ularni **o'chiring** (default `2026-12-16` bo'ladi) yoki `2026-12-16` ga o'zgartiring; aks holda yangi matn talab qilinmaydi. `CONSENT_MARKETING_VERSION` o'zgarmaydi. API ni qayta ishga tushiring.
3. **Cloudflare tunnel ingress** (`~/.cloudflared/archajon.yml`): API xizmatiga yana ikki yo'l qo'shing (hozirgi `/app/*`, `/admin/*` bilan bir joyda): `/privacy`, `/privacy/*`, `/terms`, `/terms/*` (regex bilan: `^/(privacy|terms)(/.*)?$`). Bot `/privacy` javobida va Mini App shu `PUBLIC_BASE_URL + /privacy/<lang>` ni ochadi.
4. **Tekshiruv** (deploydan keyin): `curl -sI https://<PUBLIC_BASE_URL>/privacy/uz` -> 200, `text/html`, `content-security-policy: default-src 'none'; style-src 'self'; ...`; `curl -sI -H 'Accept-Language: ru' .../terms` -> 302 `/terms/ru`; `.../privacy/xx` -> 404.

## Rozilik versiyasi o'zgarishining ta'siri

Eski `v1` rozilik qatorlari **o'zgarmaydi** (jurnal faqat qo'shiladi), lekin talab qilingan versiya `2026-12-16` bo'lgani uchun har bir mavjud foydalanuvchi `403 CONSENT_REQUIRED` oladi va Mini App rozilik ekranida ikkala matnni qayta qabul qiladi (yangi qatorlar yoziladi). Matn keyin o'zgarsa: `legal/*.md` ni tahrirlang, `LEGAL_VERSION` ni oshiring (har bir faylda `Version:`/tarjima qilingan yorliq yonida yangi qiymat), `build:legal`, deploy.
