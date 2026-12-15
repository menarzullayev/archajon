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

## Dizayn PR'i: Stitch ko'rinishi va harakat (feat/miniapp-design)
**Nima qilindi**
| Qism | Joyi | Izoh |
|---|---|---|
| Tokenlar | `docs/design/tokens.json` -> `tokens.css` (generator kengaytirildi) | A-XULOSA takliflari: `text`, `space`, `radius` (dialog 16, sheet 20), `size` (tugma/input/qator 56, variant 64, tab-bar 64), `elevation` (glow, sheet), `border`, `motion` (press 120, enter 200, sheet 300, breathe 2400, shimmer 1200, confetti 1800, spring-soft `linear()`), ranglar: `coral` (brend marjon, rasmlar uchun), `success`, `mint`, `snow`, `glow`, `scrim`, `accent-text` (yorug' mavzuda gold matn) |
| `danger` tuzatildi | qorong'i `#FA8C6B` (ustida `#012727`), yorug' `#B83A17` (ustida oq) | matn ham, to'ldirma ham AA >= 4.5 (kontrast testi kengaytirildi: danger/success/accent-text 3 fonda); eski brend `#E4572E` endi `coral` |
| Komponent kutubxonasi | `src/ui/*` | Button (4 variant) + IconButton, Chip, Card, Sheet (Radix Dialog), Toast (Radix Toast), Progress (nuqtali / chiziq / halqa, Radix Progress), Option/ChoiceRow/CheckRow/Field (Radix RadioGroup, Checkbox), Question, Nav (ikonkali tab-bar), Skeleton/Empty/Error holatlari, ikonka to'plami `icons.tsx` (24px, 2px yumaloq kontur, bitta uslub) |
| Illustratsiyalar | `src/ui/art.tsx` | inline SVG, brend palitrasi (CSS o'zgaruvchilar, ikki mavzu): `TreeArt` (3 qavat, qor, yulduz nuri, shar joylari slot bo'yicha barqaror), `BaubleAvatar`, `Snow`, `Confetti`, `ScenePine` (bo'sh/oflayn/xato holatlari), `TrophyArt`, `Star`, `LogoMark`. Tashqi asset yo'q |
| Harakat | `styles/index.css` | splash (qor + nafas oluvchi yulduz + nuqtalar), archa o'sishi (spring-soft, qavatma-qavat), shar osilishi (tushish + tebranish), natijada konfetti, sahifa o'tishi (200ms), sheet/toast, bosish 0.97. `prefers-reduced-motion`: hamma animatsiya o'chadi, konfetti/qor umuman chizilmaydi (e2e bilan tekshirilgan) |
| Ekranlar | `src/screens/*` | splash, til, rozilik, yosh, <13, bosh (archa yo'q / bor), mavzu, savol (nuqtali progress + kartochka + A-D variantlar), nom/ko'rinish, taxmin (salomlashish, savol, ism, natija), reyting, do'kon, holatlar: Stitch 01, 02, 03, 04, 05, 09, 11, 14, 18, 20 (ornament sheet), 25, 27 ga yaqinlashtirildi |
| Mavzular | dark (standart) + light | har ekran ikkala mavzuda va uz + ru da e2e (snapshot + axe + gorizontal overflow) dan o'tadi; 320px da ru uchun alohida tekshiruv |
| Vizual regressiya | `e2e/visual.spec.ts` + `e2e/visual.spec.ts-snapshots/` | 11 ekran x (dark-uz, light-uz, dark-ru, light-ru) + 2 sheet x 2 mavzu; harakat `reducedMotion` bilan qotirilgan; baza suratlar **Windows** da olingan (`-win32`), Linux/CI da `--update-snapshots` bilan qayta olinadi |
| Axe | xuddi shu spec | WCAG 2 A/AA (+2.1) qoidalari, har ekran va ikkala ochiq sheet; 0 buzilish |

**Qarorlar / sababi**
- **Archa endi tekis vektor (SVG)**, Stitch shunday chizgan. r3f 3D sahna kodda qoldi, lekin standart emas: `localStorage['archajon.tree3d']='1'` va WebGL bo'lsa yoqiladi. Egasi 3D kerakligini hal qiladi; kerak bo'lmasa `three`/`@react-three/fiber`/`TreeScene` ni olib tashlash ~240 kB gzip tejaydi.
- **Bundle chegarasi**: asosiy JS 180 -> **200 kB** gzip. Sabab: Radix Dialog + Toast + Progress (focus-trap, presence, dismissable-layer ...) va yangi kutubxona/illustratsiyalar (~+20 kB). Haqiqiy: 184.0 kB. CSS 10.2 kB (chegara 12), TreeScene 240.6 kB (260).
- **Til tanlash** endi "UZ" tugmasi + sheet (Stitch 02/11 dagi pill); avval doim ko'rinadigan 5 ta radio edi (320px ga sig'masdi).
- **`user-scalable=no` olib tashlandi** (`index.html`): axe `meta-viewport` buzilishi, masshtablash a11y uchun kerak.
- **Tab-bar 3 ta** (Archa, Reyting, Ballar): Stitch 5 ta (Maktublar, Profil ham) ko'rsatadi, lekin ular marshrutlari/tarjimalari hali yo'q.
- **Yangi i18n kalit qo'shilmadi** (boshqa sessiya `packages/shared` ni tahrirlaydi). Shuning uchun Stitch'dagi ba'zi yozuvlar (O'tkazib yuborish, "Javoblaringiz faqat do'stlaringiz uchun", Ovozsiz davom etish, QR kod, Seriya/Daraja nishonlari) chiqarilmadi.
- Toast tasdiqlari (nusxalandi, to'lov holati) Radix Toast; e2e da matn `.first()` bilan (Radix ekran o'qigich uchun yashirin nusxa ham qo'yadi).
- Yangi bog'liqliklar (**licence: owner checks**): `@radix-ui/react-dialog`, `@radix-ui/react-toast`, `@radix-ui/react-progress`, dev: `@axe-core/playwright`. Shrift/asset qo'shilmadi.

**Stitch namunasi bilan holat** (SCREENS-A.md ning 2026-12-15 09:55 versiyasi bo'yicha qayta o'qildi: 65 ekranning hammasi Stitch'da va skrinshoti `stitch/screens/A-*` da bor)
- Mini App'da bor va Stitch'ga moslangan: 01, 02, 03, 04, 05, 09 (oflayn, texnik ish, xato: umumiy `ErrorState`), 11, 12 (shar ustida bosh harf, chip, CTA), 14, 18, 20 (sheet: ism, ball, halqa), 24, 25, 27, 32 (podium 2-1-3 + qatorlar), 43 (2 ustunli paket kartalari).
- Stitch'da bor, Mini App'da **yo'q** (ekran/funksiya/marshrut/API/i18n kaliti kerak, bu PR doirasidan tashqari): 06 hudud/vaqt zonasi, 07 maxfiylik o'quvchi, 08 bloklangan/apellyatsiya, 10 do'st havolasi tanishtiruvi (hozir 24 ga o'xshash salomlashish ishlaydi), 13 dizayn tanlash + ochiq/yopiq, 15/26 javob tasdig'i (to'g'ri/noto'g'ri), 16 o'z savoli, 17 hisob-kitob yuklanishi, 19 ulashish varaqasi (hozir sahifa ichida), 21 daraja, 22 hali do'st yo'q (umumiy EmptyState bor), 23 archa sozlamalari/o'chirish, 28/30/31, 29 tilak yozish, 33-42 (viloyat, do'stlar, guruh, yutuqlar, marafon, maktublar, bildirishnomalar), 44 sotib olish varag'i, 45-52 (Pro, dizaynlar, sovg'a, hamyon, tranzaksiya, refund, promo, ball yuborish), 53-56 (sozlamalar, eksport/o'chirish, yordam, haqida), 57-63 (AI), 64-65 (landing). Ularning ko'pi API-GAPS.md da ham yo'q joylar bilan bog'liq.
- Mini App'da bor, lekin Stitch namunasi **yo'q**: til sheet'i (02/11 dagi pill'dan chiqarilgan), ornament sheet'ning tarkibi (20 dagi qator-qator javoblarsiz), toast'lar, skeleton, 5 tilli matn uzunligi holatlari (kk, tg Stitch'da umuman yo'q).

**Tekshirildi (haqiqiy buyruqlar, `E:\scratch\archajon-design`, 2026-12-15)**
| Tekshiruv | Natija |
|---|---|
| `pnpm check` (ildiz: typecheck + test + build, hamma paket) | PASSED: miniapp 97/97, admin 30/30, shared 82, content 85, db 51, ledger 136 (+1 o'tkazilgan), bot 256, worker 247, api 397 (+1 o'tkazilgan); ikkala bundle chegarasi ok |
| `pnpm e2e` (ildiz: miniapp + admin Playwright) | PASSED: miniapp 60 (8 oqim + 44 snapshot/axe/overflow + 2 sheet + 2 harakat + 6 ta 320px ... jami 60), admin 11 |
| Axe (WCAG 2 A/AA, 2.1) | 0 buzilish, 11 ekran x 4 ko'rinish + 2 sheet x 2 mavzu; topilgan va tuzatilgan: `meta-viewport` (`user-scalable=no`), `label-content-name-mismatch` (til tugmasi) |
| Gorizontal overflow (uz, ru, 412px; ru 320px) | PASSED |
| Admin | tokenlar umumiy: `tokens.css` qayta generatsiya qilindi, brend testi `coral` ga o'tdi, `danger` tugma matni endi `text-danger-ink` (qorong'i mavzuda oq matn yangi `danger` da AA bo'lmasdi) |
- **O'tkazilgan/qamralmagan:** haqiqiy Telegram ichida, qurilmada, ekran o'qigichda sinalmagan; Linux/CI uchun snapshot bazasi yo'q (faqat `-win32`); 3D sahna (r3f) e2e da yoqilmagan; kk/tg tillarida uzun matn overflow tekshirilmagan; yorug' mavzuda Stitch namunasi faqat 11, 14, 18 uchun bor, qolgani token bo'yicha.
