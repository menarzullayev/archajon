# HANDOFF — greetings sessiyasi (2026-12-22)

## Holat
- Worktree: `E:\scratch\cb\summary-fix` (detached, `fd4166b`). Commit qilinmagan o'zgarish yo'q. Branch-lar: `feat/greeting-prefix`, `feat/greeting-entry`, `feat/anonymous-hints`, `feat/greetings-bot`, `feat/greetings-data`, `feat/synthetic-exclusion`, `feat/greetings-summary` (hammasi push qilingan, merge bo'lgan).
- Ish to'xtatildi (egasi qarori). Deploy qilinmadi, yangi ish boshlanmadi.

## PR-lar (hammasi MERGED)
- #249 — admin summary timeout tuzatildi (migratsiya 0088), deploy qilingan
- #256 — sintetik odamlar hamma real-odam yuzasidan chiqarildi (0090), deploy qilingan
- #259 — greetings data + API (0091), deploy qilingan
- #265 — greetings bot oqimi (kind → ism → matn → vaqt → havola), deploy `1237345`
- #268 — anonim maktublar hint so'zlarini bermaydi, deploy `5f4b8ad`
- #270 — tree egalari uchun tabrik tugmasi (box, "Havola maktublari", bo'sh holat), deploy
- #272 — greetings callback prefiksi `tb:` (gift `gr:` ga tegmaydi), deploy `fd4166b`

## Bajarilmagan / ochiq
- Look step (arxa ko'rinishi tanlovi) — boshlanmagan.
- Jonli sanoq (kun+soat+daqiqa+soniya, 7 tilda, 1 yanvar 00:00 shaxs zonasida) — boshlanmagan. Egasi qarori G3 ni almashtiradi (yangi yozuv kerak).
- /start GIF kun soni (kalendar) va matn (aniq vaqt) farqi — egasi qarori kutilmoqda, o'zgartirilmagan.
- Admin bundle budjeti 175 kB (#265 da oshirilgan). PR #261 merge bo'lgach 174 ga qaytarish kerak (hali merge bo'lmagan).
- Card flaky test (`second press while the card is being drawn`) — guruh o'yini sessiyasiga topshirilgan, tegilmagan.
- PR #276 (`fix/guest-start`) — boshqa sessiya, tegilmagan.

## Keyingi qadam
1. origin/main dan yangi worktree (`E:\scratch\cb\...`).
2. Jonli sanoq yordamchisini `packages/shared` da yozish + testlar (zona chegarasi, 1 kundan kam, 1 daqiqadan kam, Yangi yildan keyin manfiy yo'q).
3. Keyin look step.
Egasi/peer javobini kutmasdan oldin hech narsa deploy qilinmasin.
