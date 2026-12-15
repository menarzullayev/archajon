# Holat: services/api (feat api-coverage, 2026-12-15)

**Xulosa: kod va testlar tomoni tugagan (API coverage 210/210 katak, 54/54 mutatsiya ushlangan, OpenAPI zod sxemalaridan avtomatik). Marshrutlar: 47 (kod hisobi; "41" — `app.<metod>(` qatorlari, ularning 2 tasi 3 resurs uchun takrorlanadi). Tugamagan ishlar turi bo'yicha pastda.**

## Tekshirildi (haqiqiy buyruqlar)
| Tekshiruv | Natija |
|---|---|
| Boshlang'ich o'lchov (shu ish boshida, faqat eski testlar) | 168/210 katak (80%): mutatsiya, poyga, OpenAPI qatlamlari bo'sh |
| `pnpm api:coverage --strict` | `API COVERAGE COMPLETE`, 210/210 |
| `pnpm api:mutate` | 54/54 ushlandi (`mutation-report.json`) |
| `pnpm check` | shared 22, content 77, db 19, bot 74, ledger 127 (+1 o'tkazilgan), api 149 (+1 o'tkazilgan: kechikish testi), worker 149: hammasi o'tdi |
| `API_LATENCY=1 ... test/latency.test.ts` | 1M foydalanuvchi/daraxt, 3M taxmin: hamma endpoint p99 < 75 ms, xato 0 (jadval: `TESTING.md`) |
| OpenAPI drift testi | `docs/api/openapi.json` kod yaratganiga teng; app marshrutlari = hujjat marshrutlari |

## Topilgan test bo'shliqlari va xatolar
Haqiqiy API xatosi topilmadi: IDOR, ban, HMAC, validatsiya matritsalari va 11 parallel ssenariy birinchi urinishdayoq o'tdi. Mutatsiya isboti 2 ta test bo'shlig'ini topdi (tuzatildi): (1) `auth.test.ts` mavjud foydalanuvchining boshqa havola bilan ikkinchi kirishini tekshirmagan (DB trigger referalni himoya qiladi, kod esa 500 qaytarardi); (2) eksport yo'li testi chetdagi haqiqiy fayl bilan tekshirilmagan. Eslatma: yopiq maktub matni ikki qatlam bilan himoyalangan (SQL `case` + marshrut shakli); SQL qatlami ortiqcha, mutatsiya marshrut qatlamida.

## Ochiq ishlar (turi bo'yicha)
| # | Ish | Turi | Holat |
|---|---|---|---|
| 1 | ~~Admin vositasi~~ | yopildi | ARCHA.30 A1/A2: `docs/admin/STATUS.md` (`AP12/caller` va `AP19/ops` uchun bot buyruqlari endi bor) | |
| 2 | Mini App frontend (`apps/miniapp`) yo'q: barcha `caller` kataklari `na`; shartnoma = `openapi.json` + `contract.test.ts` | boshqa funksiya | ochiq |
| 3 | PR birlashtirish | ega qarori | ochiq |
| 4 | Keyset-sahifalash (`offset` hali ishlatiladi, max 10 000; LIST-COVERAGE 120) | kod | **yopildi** (ornaments `cursor`, pastdagi bo'lim); boshqa ro'yxatlar `offset` ishlatmaydi |
| 5 | Ledger `FakeLedger` bilan sinaladi; haqiqiy HTTP ledger bilan to'liq oqim testi (API+ledger bir jarayonda) yo'q | kod (ixtiyoriy) | ochiq |
| 6 | Doimiy hsm bazasiga tegilmadi; yangi migratsiya kerak bo'lmadi (0022 yo'q) | — | — |

## Cheklovlar (halol)
- Mutatsiyalar 54 qoidani qamraydi; har bir mumkin bo'lgan xatoni isbotlamaydi.
- Kechikish: embedded PG, bitta mashina, 16 parallel; ishlab chiqarish va'dasi emas. Daraxtlarning faqat 200 000 tasida savollar bor.
- Tezlik chegarasi testi 60 s oynaning chegarasidan qochish uchun oyna boshigacha kutadi (DB soati).

## Qo'shimcha: kontent xatosi shikoyati (ARCHA.29, migratsiya 0024)
`POST /v1/content-reports` (savol, tarjima yoki bot matni xatosi; `/v1/reports` moderatsiya shikoyati uchun band, shuning uchun alohida yo'l). Jadval `core.content_reports`, idempotent `core.file_content_report`, soatiga 20 ta o'z chegarasi. Capability AP24: 219/219 katak, 58/58 mutatsiya ushlandi. Ko'rib chiqish (admin) hali yo'q.

## ARCHA.32: botning birinchi /start uchun ichki marshrutlar (AP25)
Yangi HMAC marshrutlar (`/internal/*`, 30 soniyalik oyna): `GET /internal/users/:id/status` (ban, til, bildirishnoma kaliti; **hisob yaratmaydi**: Mini App ni ochmagan odam uchun `exists:false`), `POST /internal/users/:id/language`, `POST /internal/users/:id/notifications` (`/stop`; hisob bo'lmasa `updated:false`), `POST /internal/funnel`. `GET /internal/trees/:id` javobiga `ownerName` qo'shildi (egasi `show_name_publicly=false` qilgan bo'lsa `null`).

**Voronka hodisalari:** `miniapp_opened` (har kirishda) va `tree_created` API o'zi yozadi, qolganlarni bot `/internal/funnel` orqali yuboradi. Odamning id si `HMAC(ANON_PEPPER, "funnel:<id>")` ga aylantiriladi, hodisa nomi versiyali (`start_pressed.v1`), props qat'iy sxema bilan tekshiriladi (`packages/shared/src/funnel.ts`), yozish `core.track_event` (definer funksiya, migratsiya 0025) orqali: API roli `analytics` sxemasiga tegmaydi. **`ANON_PEPPER` o'rnatilmagan bo'lsa hodisa yozilmaydi** (`tracked:false`), login va daraxt yaratish buzilmaydi.

**Topilgan xato (test bilan):** `/internal/funnel` da hodisa nomi `name in FunnelEvents` bilan tekshirilsa `__proto__` o'tib ketardi (500). `Object.hasOwn` ishlatildi (test: `first-start.test.ts`). Mavjud `security.test.ts` dagi "tanasi imzodan keyin o'zgargan" tekshiruvi tanadagi '2' belgisini almashtirardi: yangi marshrutlarda '2' yo'q, tekshiruv hech narsani o'zgartirmay 200 olardi. Endi tanaga bo'sh joy qo'shiladi (har tana uchun ishlaydi).

## ARCHA.30 A1: admin amallari
Uchta yangi marshrut: `GET /v1/admin/actions` (rolning amallari katalogi), `POST /v1/admin/actions` (bajarish, tayyorlash, tasdiqlash, bekor qilish), `POST /internal/admin/actions` (egasi boti, HMAC). 56 ta amal `src/admin/actions/*`, yagona eshik `src/admin/runner.ts`; to'liq tavsif, rol x amal matritsasi, limitlar va ochiq ishlar: **`docs/admin/STATUS.md`**. Migratsiya 0026: `finance` roli, `core.admin_pending`, `core.admin_view_log`, `core.admin_broadcasts`, `users.sessions_revoked_at`, jobs/analytics oynalari. Sessiya tokeni endi `iat` ni ham qaytaradi (`verifySessionToken`); `sessions_revoked_at` dan eski token 401. `docs/admin/coverage.json` ning AD01-AD18 qatorlari bu marshrutlarni qamraydi; OpenAPI qayta yaratildi.

## Yopilgan bo'shliqlar: rozilik + yosh, AI ishlar, statik Mini App, keyset (branch `feat/api-consent-jobs-static`, migratsiya 0027)
Yangi capability: AP26 (rozilik), AP27 (yosh), AP28 (ishlar), AP29 (statik Mini App), AP30 (keyset). Hammasi 11/11 qatlam; AP26-AP29 `securityCritical`, mutatsiya isbotlari bilan.

**1. Rozilik va yosh (ARCHA.32).** `GET /v1/me/consents` (talab qilingan versiyalar, har tur uchun oxirgi qaror, `accepted` = shartlar va maxfiylik **talab qilingan versiyada** berilgan, yosh holati), `POST /v1/me/consents {kind: terms|privacy|marketing, version, granted}` (versiya serverniki bo'lmasa `409 CONSENT_VERSION_STALE`; qaror o'zgarmasa yangi qator yozilmaydi, `created:false`; bekor qilish = `granted:false`, yangi qator; jurnal faqat qo'shiladi, API roli o'zgartira/o'chira olmaydi), `PUT /v1/me/age {band: under13|13_15|16_17|18plus}`. Talab qilingan versiyalar env: `CONSENT_TERMS_VERSION`, `CONSENT_PRIVACY_VERSION`, `CONSENT_MARKETING_VERSION` (default `v1`; matn o'zgarsa versiyani oshirasiz va hamma qayta so'raladi). `core.legal_documents` da e'lon qilingan hujjat bo'lsa `user_consents.document_id` ga bog'lanadi (hozir bo'sh: null).
- **Yosh bir marta**: boshqa band `409 AGE_ALREADY_SET` (band tanlab ko'rib o'tib bo'lmaydi; o'zgartirish faqat qo'llab-quvvatlash orqali).
- **<13 hech narsa saqlanmaydi**: `core.declare_age` (security definer) odatdagi hisob o'chirish yo'lini ishlatadi (`process_deletion`, kutishsiz): ism, username, daraxt, maktublar, sozlamalar, rozilik qatorlari o'chadi, `user.deleted.v1` hodisasi boshqa servislarni anonimlashtiradi; qatorda faqat Telegram id va `age_band='under13'` qoladi, sessiyalar bekor qilinadi, `POST /v1/auth` shu id uchun `403 AGE_RESTRICTED` (qayta kirib ism yozdirib bo'lmaydi). Funnel hodisasi yozilmaydi. Qoladi: `ledger` yozuvlari (moliyaviy yozuv, faqat id) va `referrer_id` (trigger o'zgartirishga yo'l qo'ymaydi; bu taklif qilgan odamning id si).
- `allowed` = `core.age_ok` (davlat qoidasi, qiymatlar **PLACEHOLDER**, yurist tasdig'igacha). API `allowed=false` ni faqat bildiradi, boshqa marshrutlarni yopmaydi: yosh bo'yicha cheklov (masalan, xarid 16+) alohida qaror.
- Funnel: `consent_given` (faqat yangi grant), `age_band` (<13 dan tashqari), anonim kalit bilan.

**2. `POST /v1/jobs` va `GET /v1/jobs/:id` (ARCHA.28).** Tanasi: `{kind: poem|ai_image|ai_video|greeting_video, params, idempotencyKey}` (key 8-64 belgi `[A-Za-z0-9_-]`). Oqim: tezlik chegarasi (**soatiga 20**, `core.hit_rate_limit`) -> ledger `spend` (`ai_image`, `ai_video`, `video_greeting` (birinchisi bepul, narxni ledger o'zi hal qiladi); **`poem` uchun narx yo'q: bepul, spend chaqirilmaydi**) kalit `job:<userId>:<key>` -> `jobs.enqueue(... spend_key = o'sha kalit)` -> `202 {jobId, created, charged}`. Takror so'rov bir xil `jobId`, `created:false`, `charged:0` (spend ham, enqueue ham kalit bo'yicha idempotent). Enqueue yiqilsa **shu chaqiruv** yangi pul olgan bo'lsa (`duplicate:false`) `spend/refund` qilinadi; takror (duplicate) spend hech qachon qaytarilmaydi (mavjud ishning puli). Xatolar: `409 INSUFFICIENT_POINTS`, `409 JOB_KEY_REUSED` (kalit boshqa tur bilan; ledger `KEY_REUSED` yoki bazaning `AJ_JOB_KEY_REUSED`), `400 BAD_JOB`, `429 RATE_LIMITED`, `502 PAYMENT_UNAVAILABLE`.
- **Mijoz `inputPath` yubora olmaydi** (`ai_image`/`ai_video` params faqat `prompt`): yo'lni mijoz tanlasa serverning istalgan faylini AI provayderga yuborardi. Selfi yuklash marshruti (alohida ish) yo'lni o'zi qo'yadi. Params qoidalari worker `params.ts` bilan bir xil (test jadvali ikkalasini solishtiradi); `packages/shared` ga ko'chirilmadi (shared 217/217 darvozasi va worker o'zgarishi alohida ish).
- `GET /v1/jobs/:id`: `jobs.job_status(user, id)` (migratsiya 0027): API roli `jobs` jadvaliga tegmaydi; boshqa odamning ishi yo'q ish kabi `404`. Javob: `state`, `text` (faqat tugagan she'r), `hasFile`, `refunded`; params, fayl yo'li, narx va xato matni **qaytmaydi**. Natija faylini yuklab olish marshruti yo'q (fayl xizmati alohida ish).
- Yosh/rozilik bu marshrutlarni **yopmaydi** (qaror kerak: AI ishga rozilik va 16+ xarid yoshi talab qilinsinmi).

**3. Marafon firibgarlik belgisi: bajarilmadi, dizayn belgilandi.** Worker hujjatida (`docs/worker/STATUS.md`) mexanizm yo'q deb qayd etilgan, aniq dizayn berilmagan, shuning uchun yozilmadi. Minimal xavfsiz dizayn (egasi tasdiqlasa): (a) `core.marathon_flags(marathon_id, owner_id, reason, details, status open|confirmed|dismissed)`, (b) `core.close_marathons` mukofotni to'lashdan **oldin** shubhali g'oliblarni belgilaydi (masalan, taxminlarning katta qismi 24 soatdan yosh akkauntlardan, bir xil `referrer`dan, yoki bir daqiqada ko'p taxmin) va ularning mukofotini **ushlab turadi** (o'chirmaydi), (c) ushlangan mukofotni ARCHA.30 admin amali (`fraud flag` ko'rib chiqish naqshi) to'laydi yoki bekor qiladi, (d) chegaralar `app_config` da. Egasi qarori kerak: shubha mezonlari, minimal kogorta hajmi.

**4. Statik Mini App.** `MINIAPP_DIST_DIR` (build qilingan `apps/miniapp/dist`; o'rnatilmasa **o'chiq**, `/app/` oddiy JSON 404). `/app/*`: `index.html` va sahifa yo'llari (kengaytmasiz) `no-cache` + ETag (`If-None-Match` -> 304), `assets/<nom>-<hash>.<ext>` `public, max-age=31536000, immutable`, boshqa fayllar `no-cache`, mavjud bo'lmagan kengaytmali fayl `404` (HTML emas). `/app` -> 308 `/app/`. Yo'l chiqib ketishdan himoya: nuqta segmentlar, kodlangan `..`, teskari slesh, NUL, va `realpath` tekshiruvi (dist ichidagi symlink tashqariga olib chiqolmaydi). CSP: `default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; ...; frame-ancestors https://web.telegram.org https://*.web.telegram.org https://telegram.org` va `X-Frame-Options` **yo'q** (frame-ancestors o'rniga); JSON API sarlavhalari (DENY, `default-src 'none'`) o'zgarmagan. **Mini App `vite build` ni `base: '/app/'` bilan qurishi kerak** (hozirgi `apps/miniapp/vite.config.ts` da `base` yo'q; asset yo'llari `/assets/..` bo'lib qoladi: bu `apps/miniapp` sessiyasining ishi, men tegmadim). Deploy: `MINIAPP_DIST_DIR` ni env ga qo'shib API ni qayta ishga tushirish kerak (men deploy qilmadim). Tekshirilmagan: haqiqiy Telegram Web ichida ochish (CSP faqat testda tekshirilgan).

**5. Keyset.** `GET /v1/trees/:id/ornaments?cursor=<nextCursor>`: javobga `nextCursor` (oxirgi sahifada `null`), tartib `score desc, created_at, id`; `slot` kursor ichida ketma-ket davom etadi; oraliqda yangi taxmin kelsa o'qilganlar siljimaydi/takrorlanmaydi (`offset` buni qilolmasdi). `offset` eskicha ishlaydi (mijozlar buzilmaydi), kursor bilan birga `400`. Boshqa ro'yxat endpointlari `offset` ishlatmaydi (`/v1/me/export` 10 ta, maktublar 500 ta, reyting keshdan): keyset kerak emas.

**Ochiq (yangi):** (1) AI ishga rozilik/yosh talabi qarori; (2) `poem` narxi (hozir bepul); (3) marafon belgisi dizayni (yuqorida); (4) Mini App `base: '/app/'`; (5) hsm da `MINIAPP_DIST_DIR` va 0027 migratsiyani **doimiy bazaga qo'llash** (men qo'llamadim); (6) `GET /v1/jobs` ro'yxati va natija faylini berish yo'q.
