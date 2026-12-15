# Holat: apps/miniapp (asos + asosiy oqimlar, ARCHA.33, ARCHA.34)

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
| Yaratish oqimi (A2) | `src/screens/Create.tsx`, `src/flows/draft.ts` | mavzu -> bazadan 10 savol (`GET /v1/questions`) -> har qadam `localStorage` ga saqlanadi (qayta ochilganda shu savoldan davom) -> r3f/SVG ko'rinish + nom -> `POST /v1/trees` |
| Taxmin oqimi (A3) | `src/screens/Guess.tsx`, `src/flows/guess.ts` | `startapp=tree_<uuid>` -> salomlashish, 10 savol, ism (yoki yashirish), natija, ulashish; `/g/:id` |
| Ulashish | `src/ui/ShareSheet.tsx`, `src/flows/share.ts` | Telegram `shareURL`, `shareStory` (media URL bo'lsa), havola nusxalash zaxirasi |
| Do'kon (Stars) | `src/screens/Store.tsx` | balans, `POINT_PACKS`, `POST /v1/invoices` -> `openInvoice` (SDK); ledgerga bevosita tegmaydi |
| Profil/reyting | `src/screens/Home.tsx`, `Board.tsx` | o'z archam, topgan do'stlar (eng yaxshi birinchi), reyting (kun/hudud/do'stlar) |
| Holatlar | `src/ui/States.tsx`, `errorView` | skeleton, bo'sh, oflayn (banner + ekran), server xatosi, texnik ishlar (503) |
| Rozilik/yosh adapteri | `src/state/compliance.ts` | API marshrutlari kelguncha `localStorage`; almashtirish joyi bitta (API-GAPS.md #1) |
| a11y | `ui/Screen.tsx`, `ui/contrast.test.ts` | sarlavhaga fokus, label/aria, progressbar, WCAG AA kontrast testi (ikki mavzu), `prefers-reduced-motion` |
| Bundle chegarasi | `scripts/check-bundle.mjs` | `pnpm build` ichida: asosiy JS <= 180 kB, TreeScene <= 260 kB, CSS <= 12 kB (gzip) |
| 3D archa | `src/tree/*` | r3f: konuslar, yulduz, API ornamentlari spiralda; lazy; WebGL yo'q bo'lsa 2D SVG zaxira |
| Testlar | `src/**/*.test.ts(x)`, `e2e/*.spec.ts` | 81 vitest (mantiq + komponent oqimlari, soxta API) + 8 Playwright (soxta Telegram + soxta API) |

## Tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| `pnpm check` (ildiz: typecheck + test + build, hamma paket) | o'tdi; miniapp 31/31, shared 82/82, api 345 (+1 o'tkazilgan), worker 247, bot 256, ledger 136 (+1), db 46, content 85 |
| `pnpm --filter @archajon/miniapp e2e` (Playwright, Pixel 7, soxta Telegram + soxta API) | 2/2 o'tdi |
| `pnpm --filter @archajon/miniapp build` | o'tdi |

## Ochiq ishlar va cheklovlar (halol)
- **Ekranlar:** Stitch'da faqat ~16 ekran bor; qolganlari brif (`stitch/BRIEF-EKRANLAR.md`) va `tokens.json` bo'yicha oddiy, funksional ko'rinishda qurilgan. Stitch ko'rinishiga mos vizual sayqal (animatsiya, rasmlar, davlat/o'quvchi/bloklangan/texnik-ish alohida ekranlari) hali yo'q.
- **Rozilik va yosh serverga yozilmaydi:** marshrutlar `main` da hali yo'q (api-gaps sessiyasi qo'shadi); adapter tayyor, `src/state/compliance.ts` tanasini almashtirish kifoya.
- **Maxfiylik/shartlar havolalari** (`/legal/privacy`, `/legal/terms`) joyi belgilangan, sahifalar yo'q.
- **Musiqa fayli yo'q:** `public/audio/theme.mp3` repoda emas (manba: tayyor bepul kutubxona, licence: owner checks); fayl bo'lmasa o'ynatish jim o'tadi, o'chirgich ishlaydi. Ovoz effektlari hali yo'q.
- **Bundle:** asosiy JS gzip ~164 kB, `TreeScene` ~241 kB (lazy), CSS ~8 kB; chegaralar qo'yildi (yuqorida). Kadr vaqti chegarasi (ARCHA.33) hali yo'q.
- **TypeScript 5 (faqat `apps/miniapp`):** `openapi-typescript` TS 7 (ildiz) bilan ishlamaydi (JS compiler API yo'q), shuning uchun ilovada `typescript@5` mahalliy. Ildizda TS 7 qoladi.
- **Soxta Telegram:** Playwright testi imzoni tekshirmaydi (API testlari qamraydi). Haqiqiy Telegram ichida qurilmada sinalmagan (safe-area, orqaga tugmasi, haptic): qo'lda tekshirish kerak.
- Axe (avtomatik a11y), vizual snapshot, mutatsiya testlari yo'q. Qo'lda tekshirilmagan: ekran o'qigich, haqiqiy qurilmada fokus tartibi.
- `packages/shared`: `package.json` ga `./i18n` va `./errors` subpath eksportlari qo'shildi (brauzer `node:crypto` ni tortmasligi uchun).

## Asosiy oqimlar PR'i: topilmalar va cheklovlar (halol)
- **Haqiqiy Telegram'da sinalmagan:** hamma e2e soxta Telegram (`TelegramWebviewProxy`/hash) va soxta API bilan; `shareURL`, `shareStory` va `openInvoice` ning haqiqiy mijozdagi xatti-harakati (faqat `openInvoice` soxta bridge orqali e2e da sinaldi) qurilmada tekshirilmagan. To'lov haqiqiy Stars bilan sinalmagan.
- **Kontrast topilmasi:** qorong'i mavzuda `danger-contrast` / `danger` = 3.68:1 (AA matn uchun 4.5 kerak). Shu sabab `danger` kichik matn foni sifatida ishlatilmaydi (oflayn banner chegara bilan); token rangini qoraytirish dizayn qarori, egasiga.
- **API'da yo'q narsalar** `API-GAPS.md` da: rozilik/yosh marshrutlari, ismni yashirish bayrog'i (hozir "Anonim" yozuvi), archa maxfiylik maydoni, o'z savoli UI, hudud tanlash, story media URL, to'lovdan keyingi balans signali.
- **Savol turlari:** API faqat 4 variantli ko'p tanlovni biladi; boshqa tur kiritilmadi.
- **Telegram bot username** `VITE_BOT_USERNAME` build o'zgaruvchisidan; belgilanmasa ulashish bo'limi yashirin.
- licence: owner checks (yangi bog'liqlik qo'shilmadi; `@archajon/shared` ga `./prices` eksporti qo'shildi).
