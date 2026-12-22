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
- **Ekranlar:** Stitch'da 65 ta Mini App raqami (01-65) va 26 ta admin ekrani bor (`stitch/MOSLIK-AUDITI.md`); bu qator eskirgan edi ("~16"). Ko'plari qurilgan, qolganlari brif (`stitch/BRIEF-EKRANLAR.md`) va `tokens.json` bo'yicha oddiy, funksional ko'rinishda qurilgan. Stitch ko'rinishiga mos vizual sayqal (animatsiya, rasmlar, davlat/o'quvchi/bloklangan/texnik-ish alohida ekranlari) hali yo'q.
- **Rozilik va yosh serverga yozilmaydi:** marshrutlar `main` da hali yo'q (api-gaps sessiyasi qo'shadi); adapter tayyor, `src/state/compliance.ts` tanasini almashtirish kifoya.
- **Maxfiylik/shartlar havolalari**: rozilik ekrani, "Sozlamalar" va "Ilova haqida" `/privacy/<til>` va `/terms/<til>` ni Telegram `openLink` bilan mutlaq URL orqali ochadi (sahifalarni API beradi, `docs/ops/LEGAL-PAGES.md`).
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
- **Til tanlash** (eskirgan, P1 da almashtirildi): endi bosh qobiqda til tugmasi yo'q; til faqat birinchi kirishdagi `/language` ekranida va Sozlamalarda (7 til), tema ham Sozlamalarda.
- **`user-scalable=no` olib tashlandi** (`index.html`): axe `meta-viewport` buzilishi, masshtablash a11y uchun kerak.
- **Tab-bar 5 ta** (Archa, Reyting, Maktublar, Ballar, Profil); "3 ta" yozuvi eskirgan edi.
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
| `pnpm e2e` (ildiz: miniapp + admin Playwright) | PASSED: miniapp 60 (jumladan 44 snapshot+axe+overflow, 6 ta 320px, 2 sheet, 2 harakat), admin 11 |
| Axe (WCAG 2 A/AA, 2.1) | 0 buzilish, 11 ekran x 4 ko'rinish + 2 sheet x 2 mavzu; topilgan va tuzatilgan: `meta-viewport` (`user-scalable=no`), `label-content-name-mismatch` (til tugmasi) |
| Gorizontal overflow (uz, ru, 412px; ru 320px) | PASSED |
| Admin | tokenlar umumiy: `tokens.css` qayta generatsiya qilindi, brend testi `coral` ga o'tdi, `danger` tugma matni endi `text-danger-ink` (qorong'i mavzuda oq matn yangi `danger` da AA bo'lmasdi) |
- **O'tkazilgan/qamralmagan:** haqiqiy Telegram ichida, qurilmada, ekran o'qigichda sinalmagan; Linux/CI uchun snapshot bazasi yo'q (faqat `-win32`); 3D sahna (r3f) e2e da yoqilmagan; kk/tg tillarida uzun matn overflow tekshirilmagan; yorug' mavzuda Stitch namunasi faqat 11, 14, 18 uchun bor, qolgani token bo'yicha.

## Qolgan ekranlar PR'i (feat/miniapp-screens): ekran-ma-ekran holat
Belgilar: **done** = Stitch ekraniga moslab qurildi, haqiqiy API hook'lari bilan, yuklanish/bo'sh/xato holatlari, 5 til, axe + snapshot (dark/light, uz/ru); **partial** = qisman (sababi yonida); **needs-API** = API'da yo'q (API-GAPS.md raqami); **skipped** = Mini App emas yoki asos yo'q.

| # | Ekran | Holat | Izoh |
|---|---|---|---|
| 01-05, 09, 11, 12, 14, 18, 20, 24, 25, 27, 32, 43 | oldingi PR | done | (dizayn PR'i) |
| 06 | hudud / vaqt zonasi | partial | hudud: `/region` (`PUT /v1/me`); vaqt zonasi uchun API maydoni yo'q (#5) |
| 07 | maxfiylik o'quvchi | partial | rozilik, Sozlamalar va "Ilova haqida" da `/privacy/<til>`, `/terms/<til>` havolalari (`openLink`); ilova ichida o'quvchi yo'q, matn sahifalari API da |
| 08 | bloklangan / apellyatsiya | partial | `/blocked` (Profil ichida): cheklovlar + apellyatsiya; bloklangan odam token ololmaydi (#15) |
| 10 | do'st havolasi tanishtiruvi | done | 24 (salomlashish) bilan bir xil oqim; alohida ekran yo'q |
| 13 | archa nomi + dizayn + ochiq/yopiq | partial | nom + maxfiylik (`link/unlisted/closed`) archa sozlamalarida; maxfiylik so'rovi adapter orqali (#3); dizayn tanlash needs-API (#17) |
| 15 | javob tanlangan | done | tanlangan holat (Option); to'g'ri/noto'g'ri faqat yuborilgach ma'lum |
| 16 | o'z savoli yozish | done | `OwnQuestion` sheet, qoidalar API bilan bir xil (#4 hal) |
| 17 | hisob-kitob yuklanish | done | yuborish paytida "Natija hisoblanmoqda" ekrani |
| 19 | ulashish varaqasi | done | Home'dagi "Do'stlarga yuborish" -> sheet (Telegram share, story, nusxalash) |
| 21 | daraja | partial | natijada va bosh sahifada daraja chizig'i; yutuq sheet'i/seriya/`+ball` yo'q (#14) |
| 22 | hali do'st yo'q | done | bo'sh holat + ulashish tugmasi |
| 23 | archa sozlamalari | done | nom (`PATCH`), maxfiylik (adapter), o'chirish (`DELETE`, tasdiq sheet'i bilan) |
| 26 | javob to'g'ri / noto'g'ri | done | natijada har savol uchun sizniki va to'g'ri javob (`correctAnswers`); savol bo'yicha darhol ko'rsatish API'da yo'q (javoblar yuborilgach keladi) |
| 28 | shar dizayni | needs-API | #17 |
| 29 | tilak yozish | done | `/letter/new/:treeId` (`POST /v1/trees/{id}/letters`); natijadan ochiladi |
| 30 | tugatdi, archa taklifi | done | "Men ham archa yasayman" + tilak + sovg'a |
| 31 | archa topilmadi | done | alohida ekran (404) |
| 33 | viloyat bellashuvi | partial | reytingning "Hudud" bo'limi + viloyat tanlash tugmasi; viloyatlar xaritasi/jamoaviy ball yo'q |
| 34 | do'stlar ro'yxati | partial | reytingning "Do'stlar" bo'limi (#18) |
| 35 | guruh archasi | needs-API | #18 |
| 36 | yutuqlar | partial | `/achievements`: archa darajalari + keyingisigacha progress (#14) |
| 37, 38 | marafon, natija | needs-API | #18 |
| 39, 40 | maktublar, maktubni ochish | done | `/letters` (tab): kelgan, yopiq (3 ballga ochish), o'chirish. "Yuborilgan" ro'yxati API'da yo'q |
| 41 | maktub yozish | done | = 29 |
| 42 | bildirishnomalar | needs-API | #18 |
| 44 | sotib olish varag'i | done | paket -> tasdiq sheet'i -> Stars invoice |
| 45 | Pro | done | `/pro`: obuna (invoice `pro`), bekor qilish (`DELETE /v1/me/subscription`) |
| 46 | dizaynlar galereyasi | needs-API | #17 |
| 47 | sovg'a yuborish | done | natijadan: paket tanlash -> `POST /v1/invoices` + `treeId` |
| 48 | hamyon / tarix | partial | `/wallet`: balans + amallar; tarix yo'q (#13) |
| 49 | tranzaksiya tafsiloti | needs-API | #13 |
| 50 | qaytarish so'rovi | done | to'lov raqamini qo'lda kiritadi (#13) |
| 51 | promo kod | done | `POST /v1/me/promo` (takror kod aytiladi) |
| 52 | ball yuborish | done | `POST /v1/me/transfers`, bir forma = bitta idempotentlik kaliti, kunlik chegara 50 |
| 53 | sozlamalar | done | 5 til (uz/ru/en serverga ham yoziladi, #19), ovoz, mavzu |
| 54 | eksport va o'chirish | done | eksport so'rovi + holat + yuklab olish; hisobni o'chirish (2 bosqich, kutish muddati, bekor qilish) |
| 55 | yordam va shikoyat | done | yordam sahifasi (bot havolasi) + archaga shikoyat (`POST /v1/reports`) natija ekranida |
| 56 | haqida / huquqiy | done | versiya + shartlar/maxfiylik havolalari |
| 57-63 | AI | partial | hub, she'r/rasm/video/video-tabrik formasi, ish holati (so'rash bilan), muvaffaqiyatsizlikda ball qaytgani, tarix. Rasm/video faylini yuklash va ro'yxat route'i yo'q (#16) |
| 64, 65 | landing (mobil / desktop) | skipped | Mini App emas, alohida veb-sahifa; shu PR doirasiga kirmaydi |
| nav | Maktublar, Profil tablari | done | tab-bar 5 ta: Archa, Reyting, Maktublar, Ballar, Profil |

**Boshqa o'zgarishlar**
- **Test xatosi topildi va tuzatildi:** `e2e/harness.ts` `onboarded()` tilni doim `uz` ga qaytarardi, shuning uchun oldingi PR'dagi "ru" snapshotlar aslida o'zbekcha edi. Endi tanlangan til saqlanadi; ru snapshotlar (va 320 px ru tekshiruvi) haqiqiy ruscha matn bilan qayta olindi.
- **Dizayn xatosi:** `min-h-row` (Tailwind) tokeni ulanmagan edi (`--spacing-row` yo'q), qatorlar 56 px emas, kontent balandligida edi; ulandi (reyting qatorlari ham o'zgardi).
- **Bundle:** asosiy JS chegarasi 200 -> **215 kB** (haqiqiy ~205.5), admin 170 -> **180 kB** (haqiqiy 174.5): 166 ta yangi matn x 5 til umumiy lug'atga qo'shildi (admin butun lug'atni oladi). Yangi ekranlar `React.lazy` bo'lak (har biri 1-4 kB gzip). Lug'atni tilga qarab ajratib yuklash keyingi optimizatsiya.
- i18n: 166 ta yangi kalit, uz/ru/en/kk/tg hammasida (parity testi o'tadi). kk/tg matnlari AI yozgan, ona tili egasi o'qishi kerak (packages/content/REVIEW.md bilan bir xil holat).
- Yangi kutubxona qo'shilmadi (licence: owner checks: yo'q).

**Tekshirildi (haqiqiy buyruqlar, `E:\scratch\archajon-screens`, 2026-12-15)**
| Tekshiruv | Natija |
|---|---|
| `pnpm check` (ildiz) | PASSED: shared 84, admin 30, miniapp 115, content 103, ledger 136 (+1 o'tkazilgan), bot 256, db 51, flows 26 (+3), worker 247, api 397 (+1); ikkala bundle chegarasi ok |
| `pnpm e2e` (ildiz: miniapp + admin Playwright) | PASSED: miniapp 149 (28 ekran x 4 ko'rinish snapshot+axe+overflow, 4 sheet x 4, 11 ekran 320 px ru, oqimlar), admin 11 |
| Axe (WCAG 2 A/AA, 2.1) | 0 buzilish: 28 ekran x 4 ko'rinish (til tanlash faqat uz) + 4 sheet x 4 ko'rinish + 2 eski sheet x 2 mavzu |
- **Qamralmagan:** haqiqiy Telegram, qurilma, ekran o'qigich; `shareURL`/`openInvoice`/eksport yuklab olish (Telegram WebView'da `<a download>`) qurilmada sinalmagan; Linux/CI snapshot bazasi yo'q (`-win32`); kk/tg uzun matn overflow tekshirilmagan; Stitch bilan piksel taqqoslash qo'lda ko'z bilan, avtomatik emas.

## ARCHA.36: Turkish (tr) va Arabic (ar, RTL), branch `feat/tr-ar-support`
- **Tillar:** `LANGS` endi 7 ta (uz, ru, en, kk, tg, tr, ar). Mini App va admin tanlagichi hammasini ona nomi bilan ko'rsatadi (Türkçe, العربية). Ona tili egasi tekshirmagan: matnlar AI yozgan (egasi rad etgan tekshiruv, `packages/content/REVIEW.md` oxirida ochiq masalalar).
- **RTL:** `<html lang dir>` `document.documentElement` orqali (`I18nProvider`, ikkala ilova); `text-left/right`, `ml-auto`, `pl-4`, `md:border-r` mantiqiy variantlarga (`text-start/end`, `ms-auto`, `ps-4`, `md:border-e`); yo'nalishli ikonkalar (`back`, `arrowRight`) `rtl:-scale-x-100`; Switch tumbler `rtl:` variant; harflar orasi (`letter-spacing`) RTL'da 0; shrift: Rubik (Arab subsetli, allaqachon bundle'da) + tizim Arab shriftlari, yangi fayl yo'q. Raqamlar va brend (`Archajon`, `Telegram`, `Stars`) `translate()` ichida bidi izolyatlariga o'raladi. r3f/SVG san'ati o'zgarmadi.
- **Ko'plik:** arabcha 6 ko'plik shakli (`PLURALS.ar` + `tn()` @archajon/shared); `translate()` `{n}` son bo'lsa o'zi tanlaydi. Turk/uz/kk/tg bitta shakl (son + ot).
- **Admin:** `ADMIN_DICTS` ga `tr`, `ar` (to'liq tarjima); `kk`/`tg` admin chromida rus matnini ko'rsatadi (xato matnlari tanlangan tilda). Admin tanlagichi `LANG_NAMES`.
- **Bundle (W6, ARCHA.51):** miniapp asosiy JS chegarasi 222 -> **230 kB** (haqiqiy 226.3: 41 yangi matn x 7 til ~ +4.3 kB; QR kutubxonasi va rasm chizish kodi alohida lazy bo'lak, chegaradan tashqarida).
- **Bundle:** miniapp asosiy JS chegarasi 215 -> **222 kB** (tr+ar lug'ati va ko'plik/bidi kodi ~ +3.7 kB gzip; tartib: sabab shu yerda). Admin chegarasi 180 -> **195 kB** (W5 da 196 kB: umumiy lug'atga 18 matn) (haqiqiy 191.7: admin lug'ati tr+ar to'liq tarjimasi + umumiy lug'at).
- **Bundle (ARCHA.51c, W7):** miniapp asosiy JS chegarasi 230 -> **233 kB** (kunlik sovg'a/vazifa/taklif: 32 yangi matn x 7 til ~ +2.7 kB gzip; `Tasks` ekrani lazy chunk, asosiy bundlega faqat Home tugmasi va 7 til matni kirdi).
- **Snapshot:** `visual.spec.ts` ga `tr` va `ar` (dark/light) qo'shildi: 28 ekran x 4 yangi ko'rinish + 4 sheet x 4 + 320 px (ru, tr, ar) + til tanlagich testi; axe va gorizontal overflow tekshiruvi hammasida. Yangilangan eski snapshotlar: `settings-*-uz/ru`, `sheet-language-*-uz` (til ro'yxati 5 -> 7 qator).

## W1: haqiqiy telefon sinovi topilmalari (branch `fix/w1-real-device-findings`, ARCHA.38-49)
Manba: `launch/TEST-LOG-real-device.md` (Android, 2026-12-15). Olti topilma tuzatildi:
1. **Birinchi til doim o'zbekcha (ARCHA.32).** Mini App endi Telegram `language_code` yoki brauzer tilini olmaydi: bu qurilmadagi tanlov, yo'q bo'lsa `POST /v1/auth` qaytargan `user.languageCode` (bot `/lang` tanlovi ham `core.users.language_code` ga yoziladi), yo'q bo'lsa `uz`. API yangi akkauntni har doim `uz` bilan ochadi (Telegram tili saqlanmaydi). Eski akkauntlarda saqlangan Telegram tili qoladi (qaysi biri tanlov ekanini ajratib bo'lmaydi; migratsiya yo'q).
2. **Pastki panel yorlig'i kesilmaydi.** 11 px, bo'sh joy kamaytirildi, `truncate` olib tashlandi; e2e `tab bar labels fit at 320 px` yetti tilda har yorliq kesilmagani va bitta qatorda ekanini tekshiradi.
3. **To'lov.** "To'lash" bosilganda tugma darrov o'chadi va aylanuvchi indikator chiqadi (`Button busy`), ikkinchi bosish e'tiborsiz (do'kon va Pro). Invoys yaratish allaqachon bir foydalanuvchi+mahsulot uchun ochiq invoysni qayta beradi (60 daqiqa) va parallel so'rovlarni qulflaydi. **Sabab (birinchi invoys `cancelled`):** ledger Telegram `createInvoiceLink` ni bir marta chaqirardi (10 s); bitta uzilish/sekin javob invoysni `cancelled` qilib, 502 qaytarardi. Endi har urinish 5 s, bir marta qayta uriniladi (`services/ledger/src/invoices.ts`). Bu sabab **kod bo'yicha** aniqlandi (haqiqiy Telegram bilan takrorlanmadi): telefondagi 5 s kechikish shunga mos.
4. **Qaytarish formasi.** Chek raqamini yozish o'rniga o'zining to'langan, qaytarilmagan paketlari ro'yxati (`GET /v1/me/payments`, faqat o'zi, keyset, `chargeId` qaytmaydi); tanlangan to'lov `POST /v1/me/refund-requests` ga `paymentId` bilan ketadi (`chargeId` eski chaqiruvchilar uchun ishlayveradi; aynan bittasi kerak). "Sabab" maydoni fokus olganda klaviatura ochilgach ko'rinishga aylantiriladi, "Yuborish" tugmasi sticky. Cheklov: ro'yxatda faqat birinchi 20 ta (sahifalash API da bor, UI "yana" tugmasi yo'q: 7 kunlik oynada 20 ta paket real emas).
5. **Dublikat so'rov matni.** `ALREADY_REQUESTED` endi `errRefundAlreadyRequested` ("Bu to'lov uchun qaytarish so'rovi allaqachon yuborilgan.") yetti tilda.
6. **Egasi pushi.** `adminPushRefund` to'lov raqamini `shortRef` bilan qisqartiradi (dastlabki 8 + oxirgi 4 belgi); to'liq qiymat admin panelda qoladi.
Qamrov: AP42, L30, B19-refund-push-full-id mutatsiyalari; e2e snapshotlar faqat pastki panel o'zgargan ekranlarda yangilandi.

## W5 (ARCHA.50): API da yo'q Mini App imkoniyatlari (branch `claude/w5-miniapp-gaps-d12d7e`)
Topshiriq 4 ta edi; birinchi PR (#43) da faqat hamyon tarixi qurildi, qolgan 3 tasi API bo'shlig'i sabab to'xtatilgan edi. Ikkinchi PR (W5b, pastda) API qismini va 3 ta imkoniyatni qo'shdi.
- **Qurildi: hamyon tarixi** (`GET /v1/me/transactions`). Hamyon -> "Hamyon tarixi" (`/transactions`, `Money.tsx` `Transactions`): keyset bilan "Yana ko'rsatish", yuklanish/bo'sh/xato holatlari, keyingi sahifa xatosida qatorlar qoladi va "Qayta urinish" chiqadi; sana qurilma vaqt zonasi va ilova tilida; summa ball bilan (+/−), ball paketi uchun Stars narxlar jadvalidan (`POINT_PACKS`; API qatorida Stars yo'q); to'lov raqami faqat oxirgi 6 belgi (`shortRef`), to'liq `chargeId` DOM da yo'q. 18 yangi matn x 7 til (`uiTx*`). Cheklov: Stars faqat paket sotib olishda ko'rinadi (Pro obuna va boshqa qatorlarda API Stars bermaydi).
- **Qurilmadi: egasi taxminni o'chirish/tiklash** va **AI natijani xabar qilish**: API-GAPS.md #21 va #22 (taxmin `id` si hech bir javobda yo'q; `content-reports` AI ish maqsadini qabul qilmaydi).
- **Bundle:** asosiy JS chegarasi 222 -> **224 kB** (18 matn x 7 til ~ +0.9 kB gzip; ekran o'zi lazy chunk).
- **Testlar:** `more.test.tsx` 5 ta (sahifalash/kursor, bo'sh, birinchi sahifa xatosi + retry, keyingi sahifa xatosi + retry, noma'lum sabab, `shortRef`, `packStars`); e2e `flows.spec.ts` 3 ta (qatorlar+yana, bo'sh, xato), `visual.spec.ts`: `transactions` 8 ko'rinishda (axe + overflow + snapshot) va 320 px (ru, tr, ar).

## W5b (ARCHA.50): taxminni o'chirish/tiklash va AI natijani xabar qilish (branch `claude/w5b-guess-ai-report`)
- **API (orqaga mos, eski javoblar o'zgarmadi):** `ornaments[].id` (taxmin id) faqat daraxt egasiga: `GET /v1/trees/me`, `GET /v1/trees/{id}`, `GET /v1/trees/{id}/ornaments` (mehmon, taxmin egasi va begonaga maydon umuman yo'q). `POST /v1/content-reports`: `targetKind: 'job'` + `jobId` (uuid); faqat ish egasi (`jobs.job_status(uid, id)` orqali), boshqa odamning yoki yo'q ish 404 `NOT_FOUND`; mavjud navbat (`core.content_reports`, admin `content.reports_list`, bot push) bilan bir xil, admin ro'yxati va bot endi `jobId` ni ko'rsatadi. Migratsiya `0038_content_report_jobs.sql`: `job_id uuid` (FK yo'q: ishlar hisob o'chirilganda o'chadi), `target_shape` tekshiruvi, bir ochiq shikoyat indeksi va `file_content_report` (+`p_job`).
- **Mini App:** Bosh sahifa -> do'st shari (egasi uchun) sheet'ida "Sharni o'chirish": avval tasdiq qadami (hech narsa yuborilmaydi), keyin `DELETE /v1/guesses/{id}`; o'chirilgan shar "Qaytarish" tugmali qatorda turadi (`POST /v1/guesses/{id}/restore`). API xatolari matn bilan: `FORBIDDEN`, `RESTORE_EXPIRED` (tugma yo'qoladi), `RESTORE_CONFLICT`, `RATE_LIMITED` (tugma qoladi). AI natija ekrani (tayyor ish): "Shikoyat qilish" sheet'i, 4 sabab (haqoratli, noto'g'ri, xato, boshqa) + ixtiyoriy izoh, `uiReportSent`; xato sheet'da ko'rinadi.
- **Cheklov:** o'chirilganlar ro'yxati faqat shu ochilish davomida (API o'chirilgan taxminlar ro'yxatini bermaydi); ilova qayta ochilsa "Qaytarish" yo'qoladi, tiklash oynasi serverda (`soft_delete.restore_days`, standart 30 kun) davom etadi. Kirish oynasi muddati UI da ko'rsatilmaydi: server `RESTORE_EXPIRED` deydi.
- **Bundle:** asosiy JS chegarasi 224 -> **226 kB** (main da W6+W7 bilan 233 -> 235 kB), admin 196 -> **198 kB** (main da W6+W7 bilan 203 -> 205 kB) (12 matn x 7 til).
- **Testlar:** API (`guess.test.ts` owner-only id, `content-reports.test.ts` job: egasi, begona 404, idempotent, 6 ta body negativ), DB (`v8_content_reports_test.sql` job + 2 ta bite), 4 yangi mutatsiya (AP24 x2, AP08 x2); Mini App unit 9 ta, e2e flow 4 ta, sheet'lar 8 ko'rinishda (axe + snapshot) va 320 px (ru, tr, ar).

- Bundle budget (Stitch P1-P10 merge): main `index-*.js` limit 235 -> 250 kB gzip and CSS 12 -> 13 kB. Cause: about 120 new texts in 7 languages, all bundled in the main chunk (the dictionary ships every language), plus new screens. Follow-up that removes the cost for good: load only the active language's dictionary.

- Bundle budget (ARCHA.63): Mini App main `index-*.js` 255 -> 275 kB gzip and admin 224 -> 240 kB: about 64 letters-in-chat texts x 7 languages in the shared dictionary (measured 268.3 kB and 235.3 kB locally; Cyrillic and Arabic gzip poorly). The long-term fix is still loading only the active language.

## Onboarding v2 (2026-12-18, owner's decisions Q-M1..Q-M5)

- **Gate later.** Splash -> (language screen only until Phase 2 removes it) -> Home. The terms and the age are no longer asked before the first screen: Home asks the server (`GET /v1/me/consents`, the server's word, the local copy is only a cache). Gate closed and no tree: the first screen shows the empty tree, "N people played" (above 1 000) and "N days until New Year" (45-day window) from `GET /v1/stats` (open before the gate), and "Archamni yasash" opens `GateSheet` (terms + privacy + age in one sheet). Gate closed and a tree exists (a person who must accept a new version): the full `/consent` and `/age` screens, then back to `/home`.
- **Friend link.** `GET /v1/trees/:id` and `/quiz` are readable before the gate (GATE_OPEN_READ in `services/api/src/app.ts`, GET only, never `/v1/trees/me`, never for a refused age); the tree-open count is not recorded until the terms are accepted. The first answer sent is refused with `CONSENT_REQUIRED`, the sheet opens over the name step and the same answers go out once it is done.
- **Any other screen** that the API refuses for the gate shows the gate (`ErrorState` -> `GateWall`), not an error.
- **Not checked by a lawyer:** `/v1/auth` still creates the account row when the Mini App opens, before the terms are accepted (LAWYER-CHECKLIST).
- Bundle: main chunk 287.1 kB of 290 kB gzip after this change.

### Onboarding v2, part 2: one language (owner decisions Q-M1, Q-M2)

- **Order** (replaces ARCHA.32's "Uzbek first, Telegram's language never used" for the Mini App): the language the account says was chosen -> this device's choice -> the Telegram app language if it is one of ours -> Uzbek (`initialLang` in `apps/miniapp/src/i18n/translate.ts`). The language screen is gone; the language is changed in Settings.
- **One value on the account:** `core.users.language_code` + `language_chosen` (migration 0049; every account that existed counts as chosen, a new one is not). `POST /v1/auth` returns `languageChosen`; while it is false the API asks the bot (`GET /internal/users/:id/language` on the bot, HMAC, 0.7 s, best effort) and adopts a language chosen in the bot before the Mini App was ever opened. `PUT /v1/me { languageCode }` and the bot's `POST /internal/users/:id/language` mark it chosen; the Mini App choice is pushed to the bot (`POST /internal/users/:id/language` on the bot -> `bot.user_state.lang`), so the bot answers in it too.
- **Still different:** a person who chose nowhere sees the bot in Uzbek (ARCHA.32 for the bot is unchanged) and the Mini App in their Telegram language. Notifications (rendered from the account language) are Uzbek for them too.

### App shell (owner decisions Q-H1..Q-H3, Q-N1..Q-N5, 2026-12-18)
- One shell: the app bar and the tab bar (68 px, 24 px icon, 12 px label) are drawn once in `ui/Shell.tsx`; the tab bar shows on `TAB_ROUTES` only (home, board, letters, store, profile). Screens no longer render `<Nav />`.
- Back: Telegram's own BackButton only; our arrow is drawn only where the client has none (plain browser). Sound switch: on the Home tab only.
- Tab screens keep their action in the content (`Screen footer` is not pinned on a tab); flow screens keep the pinned footer. Settings can move the primary action of a flow into Telegram's bottom button (`Screen action` / `secondary`, `telegram/bottomButton.ts`); off by default.
- A person without the terms and age sees one clean block on Board, Letters, Store and Profile (`GateWall`), not the screen behind it.
- Language: the account, then this device, else Uzbek. The Telegram app language is not used (Q-N5).


### First screen: night scene (owner decisions 1-10, 2026-12-19; notes in archa-tahlil/raqobat/birinchi-ekran/MUHOKAMA-2026-12-19.md)
- **Look:** "Tungi sehr" is the default for everyone (dark; Telegram's own light scheme no longer switches the app, a stored choice still does). Nunito everywhere (Mini App and admin), Arabic in Cairo. Tab bar: frosted glass, Phosphor Duotone icons; promise chips: Fluent 3D emoji (`public/emoji/*.webp`). Licences: owner checks.
- **Tree:** the landing hero's glowing particle tree (`tree/glowScene.ts`, copied from `apps/landing/src/glow-scene.ts` + background option + intro + `skipIntro`) replaces the r3f `TreeScene` (removed with `@react-three/fiber`). Baubles carry the friends' names. Runs with WebGL2, no reduced motion, no data saver; else the flat tree.
- **No tree yet (`home/NightHome.tsx`):** full-screen scene: a fixed aurora sky, the question on top, the tree in the middle, one frosted panel with the live countdown to Tashkent midnight (only while `/v1/stats` gives `days`), the gold button and three promises. First visit: 2.2 s build-up, then "Salom, {name}!" and the person's own bauble; later visits 0.6 s; a tap skips it. The "how it works" list is gone from this screen.
- **Full screen (Bot API 8.0):** Settings > "To'liq ekran": on the Archa tab only (default), everywhere, or off; the app header is not drawn on the Archa tab. To be checked on Android and Telegram Web before the default is final.
- **Ribbon and friends' places (owner decisions 11-17, 2026-12-19):** the owner's name sits on a gold ribbon under the star ("Sen ({name})", `uiTreeYou`), not on a bauble. Empty places are frosted-glass "?" (CSS2D buttons, a star twinkles on one now and then). Places grow 15 -> 25 -> 40 (`tree/tiers.ts`); 5 friends light the garland, 15 bring full snow, 25 the star rays, 40 the full dress (bloom). Friends hang by score, best under the ribbon; a better score moves baubles smoothly; a friend who arrives while the tree is open flies in from below with sparks. "n / 15 do'st" over the tree (first screen: after the greeting). A tap on a "?": first screen explains it and flashes the button; own tree opens sharing; a friend's tree: no action. The flat tree (no WebGL2) shows the ribbon only.
- **Home buttons (owner decisions 18-23, 2026-12-19; `ui/HomeHud.tsx`, lazy chunk ~13.5 kB so the main bundle stays under 300 kB):** two columns over the top of the tree on both home screens. Left: sound effects (on/off), music (a sheet: on/off + 4 tunes `winter-night`, `bells`, `music-box`, `festive`; files go in `public/audio/music/<id>.mp3`, chosen by the owner, licence: owner checks; until then the player is silent), language (a quick sheet of 7 languages, saved to the account). Right: a two-part pill (Telegram photo -> Profile, points -> Wallet, the number counts up on change; CSP `img-src` now allows `https://t.me`), notifications (badge = unread, a sheet; opening marks read), tasks (badge = rewards waiting), settings. A new person (no terms yet) sees the same buttons: 0 points, empty sheets lead to "make my tree". Sound effects are synthesised with Web Audio (`audio/sfx.ts`: tap, chime when a friend lands, sparkle), separate from the music; Settings shows two switches.
- **Making the tree (owner decisions 24-28, 2026-12-19; `screens/Create.tsx`, now a lazy chunk prefetched 2.5 s after start):** the whole flow stays in full screen on the night scene with the owner's ribbon; every answer hangs an ornament on a fixed front spot of the tree (`ANSWER_SPOTS`, a pyramid of ten; another answer hangs another ornament, the newest one carries the answer as its name tag; the tree sways instead of turning). After question 10 the review ("Tekshirib chiq") lists every answer: a tap opens that question and comes back (`Draft.fixing`); the tree's name is filled in ready. Topic list: 12 rows (first `playful`: third-person questions with an emoji per option, which is also the ornament the answer hangs) (Fluent 3D emoji `public/emoji/topic-*.webp`, licence: owner checks; a live sample question from the bank per row; "Yangi" on followers, students, neighbours, mixed, own). Question step: "another question" (from a pool of up to 40 more), a strip of the next 8 bank questions, the full bank with a search, editing the question and its options (then sent as the person's own; the API now allows 10 own questions), "own" opens the editor on every question. Questions are asked in the app's language (kk/tg/tr/ar no longer get Uzbek).
- **Notifications centre API:** `GET /v1/me/notifications`, `POST /v1/me/notifications/read` (docs/api AP52, migration 0050).
- **Bundle:** main chunk limit 290 -> 300 kB (main was 290.0; Phosphor ~5 kB, texts and screen ~2.6 kB). Lazy tree chunk 242.6 -> 150.8 kB (limit 260 -> 170). CSS 12.2 -> 10.1 kB.
- Bundle budget (2026-12-22, bot-only texts split out of the entry): Mini App main `index-*.js` 211 -> 204 kB gzip. The bot-only dictionaries (bot-<lang>.ts, merged only in the bot/API entry) left the Mini App bundle: 210.06 -> 202.41 kB measured by check-bundle.mjs; the budget keeps about 1.6 kB headroom. The 211 raise of the same day is undone by this change.
- Bundle budget (2026-12-22, idea 13 find-by-number, bot /raqam strings): Mini App main `index-*.js` 210 -> 211 kB gzip. Cause: the bot's find strings (botFindAsk/Found/NotFound/Limited, btnFindOpen) live in the shared dictionary that the Mini App entry bundles; measured 210.06 kB, over by 55 B. Not split into a lazy chunk (5 keys; a split is the follow-up if the budget tightens again).
- Bundle budget (2026-12-22, live countdown in the saved zone, decision 2026-12-21): Mini App main `index-*.js` 209 -> 210 kB gzip. Cause: the countdown arithmetic (`@archajon/shared/countdown-math`, `/time`) is in the entry; measured 209.1 kB. The dictionaries stay lazy; no texts were added to the entry.
