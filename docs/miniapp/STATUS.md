# Holat: apps/miniapp (asos, ARCHA.33, ARCHA.34)

React 19 + Vite + TypeScript Mini App ning ekrandan mustaqil poydevori. Stitch ekranlari tayyor bo'lgach, ular shu asosga ko'chiriladi.

## Nima bor
| Qism | Joyi | Holat |
|---|---|---|
| Ilova (Vite, pnpm workspace, `dev`/`build`/`typecheck`/`test`/`e2e`) | `apps/miniapp` | tayyor; ildiz `pnpm check` = typecheck + test + build |
| Dizayn tokenlari | `docs/design/tokens.json` -> `src/styles/tokens.css` (`pnpm --filter @archajon/miniapp gen`) | qorong'i (standart) + yorug' (`data-theme="light"`); drift testi bor |
| Tailwind 4 + Radix | `src/styles/index.css`, `src/ui/*` | tokenlar Tailwind temasiga ulangan; Radix: Checkbox, RadioGroup, Switch |
| Shriftlar | `@fontsource-variable/rubik`, `@fontsource-variable/manrope` (o'z serverimizdan) | licence: owner checks |
| Telegram | `src/telegram/*` | initData o'qish (hech qachon logga yozilmaydi), mavzu, safe-area (`--tg-viewport-*` + `env()`), orqaga tugmasi, haptic, yopish |
| Auth | `src/api/auth.ts`, `src/boot.tsx` | `POST /v1/auth` (initData -> token), token faqat xotirada |
| API klient | `src/api/schema.ts` (generatsiya), `client.ts`, `hooks.ts` | `docs/api/openapi.json` dan `openapi-typescript`; `openapi-fetch` + TanStack Query; drift testi bor |
| Xato xaritasi | `src/api/errors.ts` | API `error` kodi -> `packages/shared` `ERRORS[kod].i18n` matni; NETWORK -> oflayn matni |
| i18n | `src/i18n/*`, `packages/shared/src/i18n` (`ui*` kalitlari) | uz (standart), ru, en to'liq; kk, tg birinchi ekran kalitlari tarjima, qolgani uz; ko'rinadigan til tanlagich |
| Audio | `src/audio/*` | sukut bo'yicha yoqilgan, birinchi bosishdan boshlanadi, doim ko'rinadigan o'chirgich, tanlov saqlanadi |
| Marshrut + qobiq | `src/App.tsx`, `src/ui/Shell.tsx` | xotira router (Telegram hash'i bilan to'qnashmaydi) |
| Ekranlar | `src/screens/*` | A1: splash, til, rozilik, yosh, 13 dan kichik to'xtash ekrani; bosh sahifa (archa yo'q / bor / xato) |
| 3D archa | `src/tree/*` | r3f: konuslar, yulduz, API ornamentlari spiralda; lazy; WebGL yo'q bo'lsa 2D SVG zaxira |
| Testlar | `src/**/*.test.ts(x)`, `e2e/smoke.spec.ts` | 31 vitest + 2 Playwright |

## Tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm check` (ildiz: typecheck + test + build, hamma paket) | o'tdi; miniapp 31/31, shared 82/82, api 345 (+1 o'tkazilgan), worker 247, bot 256, ledger 136 (+1), db 46, content 85 |
| `pnpm --filter @archajon/miniapp e2e` (Playwright, Pixel 7, soxta Telegram + soxta API) | 2/2 o'tdi |
| `pnpm --filter @archajon/miniapp build` | o'tdi |

## Ochiq ishlar va cheklovlar (halol)
- **Ekranlar Stitch'dan keyin:** A1 dan 6-10 (davlat, o'quvchi, bloklangan, texnik ish, do'st havolasi) va A2 11 dan keyingi hammasi (daraxt yaratish, savollar, ulashish) hali yo'q. Bosh sahifadagi "Archamni yasash" tugmasi hozircha faqat haptic beradi: yaratish oqimi (13-17) ekranlar bilan keladi.
- **Rozilik va yosh serverga yozilmaydi:** API'da bunga marshrut yo'q, shuning uchun brauzerda (`localStorage`) saqlanadi; yosh <13 hech narsa saqlanmaydi, lekin sahifa yangilansa qayta so'raladi. Server tomoni kerak (alohida ish).
- **Maxfiylik/shartlar havolalari** (`/legal/privacy`, `/legal/terms`) joyi belgilangan, sahifalar yo'q.
- **Musiqa fayli yo'q:** `public/audio/theme.mp3` repoda emas (manba: tayyor bepul kutubxona, licence: owner checks); fayl bo'lmasa o'ynatish jim o'tadi, o'chirgich ishlaydi. Ovoz effektlari hali yo'q.
- **Asosiy bundle 500 kB+ (gzip ~159 kB), `TreeScene` 918 kB (gzip ~243 kB, lazy):** bundle/kadr vaqti chegaralari (ARCHA.33) hali qo'yilmagan. Shriftlar hamma yozuv to'plami bilan keladi (faqat kerak bo'lganlari yuklanadi); lotin/kirill to'plamiga kamaytirish mumkin.
- **TypeScript 5 (faqat `apps/miniapp`):** `openapi-typescript` TS 7 (ildiz) bilan ishlamaydi (JS compiler API yo'q), shuning uchun ilovada `typescript@5` mahalliy. Ildizda TS 7 qoladi.
- **Soxta Telegram:** Playwright testi imzoni tekshirmaydi (API testlari qamraydi). Haqiqiy Telegram ichida qurilmada sinalmagan (safe-area, orqaga tugmasi, haptic): qo'lda tekshirish kerak.
- Zustand, Testing Library bilan ekran x qatlam matritsasi, vizual snapshot, mutatsiya, a11y (axe) va bundle chegaralari ARCHA.33 da bor, bu PR'da yo'q.
- `packages/shared`: `package.json` ga `./i18n` va `./errors` subpath eksportlari qo'shildi (brauzer `node:crypto` ni tortmasligi uchun).
