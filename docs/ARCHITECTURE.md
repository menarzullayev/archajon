# Archajon: arxitektura 

TypeScript monorepo (pnpm). Har servis alohida jarayon (supervisord). Bitta PostgreSQL 18 klasteri (faqat 127.0.0.1), servis boshiga schema + alohida login rol. Servislar bir-birining jadvaliga TEGMAYDI: faqat ichki HTTP yoki outbox hodisalari.

## Servislar va egalik
| Servis | Port | Schema (yagona yozuvchi) | Vazifa |
|---|---|---|---|
| `services/api` | 8030 | `core` | Mini App backend (Hono): initData tekshiruvi, daraxt, savollar, taxminlar, maktublar, reyting, Santa, jamoa archasi. Statik Mini App ham shu domen ostida; landing sahifa `/` da (`apps/landing`, qarang `docs/ops/LANDING.md`) |
| `services/ledger` | 8031 | `ledger` | Ball va to'lovlar: ball ledger'i, Stars to'lovlari (`pre_checkout`, `successful_payment`, refund), Pro obuna, entitlement'lar. **Pul va ballga faqat shu servis yozadi** |
| `services/bot` | 8032 | `bot` | grammY webhook: komandalar, inline, guest mode, guruh o'yinlari, bildirishnomalar. Mantiq yo'q: API va ledger'ni chaqiradi |
| `services/worker` | 8033 | `jobs` | AI rasm/video, she'r (ChatGPT/Gemini), Remotion video (`apps/video`). Navbat = `jobs.jobs` (SKIP LOCKED) |
| `apps/miniapp` | statik | – | Vite + three.js Mini App (hozirgi `archajon-3d` shu yerga ko'chadi) |
| `apps/landing` | statik | – | Domen bosh sahifasi (`/`): 7 til, SVG va nurli 3D archa; API xizmati beradi (`docs/ops/LANDING.md`) |
| `apps/video` | – | – | Remotion kompozitsiyalari, worker chaqiradi |

Umumiy kod: `packages/shared` (narx katalogi, zod shartnomalar, konfiguratsiya, hodisalar), `packages/db` (migratsiyalar + testlar).

## Aloqa qoidalari
1. **Sinxron:** ichki HTTP, `X-Internal-Signature` = HMAC-SHA256(body + timestamp, `INTERNAL_HMAC_KEY`), 30 s oyna. Faqat 127.0.0.1.
2. **Asinxron:** har servis o'z `outbox` jadvaliga yozadi (o'zgarish bilan BIR tranzaksiyada), iste'molchi `processed_at is null` qatorlarni o'qib, o'z ishini bajaradi va belgilaydi. Hodisa nomlari va shakli: `packages/shared/src/events.ts`. Iste'molchi idempotent bo'lishi shart.
3. **Idempotentlik:** har pulli/ballli amal barqaror kalit bilan (`ref:<from>:<to>`, `tgcharge:<id>`, `spend:<user>:<item>:<n>`). Ledger takroriy kalitga ASL natijani qaytaradi (`duplicate=true`).
4. **Ball butunligi:** faqat `ledger.apply_entry(...)` orqali (DB funksiya, qator qulfi, `balance >= 0` CHECK, kalit UNIQUE). Tarix o'zgarmas (UPDATE/DELETE huquqi olingan). Bu 30 parallel sessiya bilan sinalgan.
5. **Domen:** hamma joyda `PUBLIC_BASE_URL` (`packages/shared/src/config.ts`). `archajon.bugvector.uz` -> keyin `archajon.uz`: bitta env o'zgaradi, ikkala domen vaqtincha bitta servisga xizmat qiladi, redirect yo'q (Mini App origin).

## Oqimlar
**Stars to'lovi (ball paketi).** Mini App `createInvoiceLink` (bot token, `XTR`, payload=`InvoicePayload`) -> Telegram `pre_checkout_query` -> bot -> `ledger /v1/stars/pre-checkout` (payload va narxni katalogdan qayta tekshiradi, 10 s ichida javob) -> `successful_payment` -> bot -> `ledger /v1/stars/paid`: bir tranzaksiyada `stars_payments` (UNIQUE charge id) + `apply_entry(+points, purchase_pack, key=tgcharge:<id>)` + outbox `payment.paid.v1`. Takroriy yetkazib berish zararsiz.

**Pro obuna (30 kun).** `createInvoiceLink` + `subscription_period=2592000`; har davr `successful_payment` (`is_recurring`) -> `subscriptions.current_period_end` uzayadi; to'xtatilsa `expired`.

**Do'st taxmin qiladi.** API `guess` yozadi (UNIQUE tree+guesser) + outbox `guess.submitted.v1` -> bot egasiga xabar beradi; yangi foydalanuvchi bo'lsa API `ledger` ga `referral +1` (kalit `ref:<referrer>:<newUser>`), anti-fraud ledger'da.

**AI/video.** Mini App/bot `jobs` ga so'rov (kalit bilan) -> ball yechish `ledger` da (avval yechiladi, muvaffaqiyatsizlikda `refund` yoziladi) -> worker `jobs.claim` -> natija saqlanadi -> `job.finished.v1` -> bot yuboradi.

## Deploy eslatmalari
Umumiy hosting muhitida jarayonlar supervisord ostida yuradi; `ulimit -n` ni startup skriptda ko'taring; vaqtinchalik fayllar uchun sessiyaga bog'liq bo'lmagan papka ishlating. Server tafsilotlari repoda saqlanmaydi.

## Bu hujjat nimani QILMAYDI (ochiq)
- Sovg'alar (X13): V1.1; egasiga to'lash mexanikasi tekshirilmagan. Jadval yaratilmagan.
- Yuk va RAM kvotasi o'lchanmagan; load test yo'q.
- Tashqi monitoring API tayyor bo'lgach.
