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
| 4 | Keyset-sahifalash (`offset` hali ishlatiladi, max 10 000; LIST-COVERAGE 120) | kod | ochiq, kichik |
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
