# Bot: sinov turlari va qanday ishga tushiriladi

| Nima | Buyruq | Natija |
|---|---|---|
| Hamma servis va paket testlari | `pnpm check` | bot 175+ test (embedded PostgreSQL, haqiqiy ledger ilovasi bilan), boshqalari ham |
| Faqat bot | `pnpm --filter @archajon/bot test` | |
| 100% o'lchovi | `pnpm bot:coverage --strict` | `BOT COVERAGE COMPLETE` |
| Mutatsiya isboti | `node packages/db/scripts/mutate-bot.mjs` (`--only <id yoki B07>`, `--list`) | `docs/bot/mutation-report.json` |
| Haqiqiy test botga smoke | `BOT_SMOKE=1 ... pnpm --filter @archajon/bot smoke` | pastda; env bo'lmasa `SKIPPED`/`BLOCKED` |

## Testlar nimani qamraydi (`services/bot/test`)
- `bot.test.ts`, `members.test.ts`, `support.test.ts`, `notifier.test.ts`: buyruqlar, webhook xavfsizligi, dedupe, to'lov, inline, `/internal/notify`, a'zolik, shifrlangan yordam, bildirishnoma.
- `fixtures.test.ts`: `test/fixtures/telegram/*.json` namunalari webhook orqali botdan o'tadi va kutilgan port chaqiruvini beradi. Har namuna uchun ikkinchi test: bot o'qiydigan maydon nomi o'zgarsa (`*_renamed`), namuna **tushunilmay qoladi** va test shuni ko'radi. Yangi fayl qo'shilsa jadvalga ham qo'shish shart (test tekshiradi).
- `allowed-updates.test.ts`: `ALLOWED_UPDATES` (`src/webhook.ts`) yagona ro'yxat; `bot.ts` ichidagi har bir `bot.on(...)`/`bot.command(...)` turi shu ro'yxatda bo'lishi shart, `chat_member` ham. `setWebhook` shu ro'yxat, `secret_token` va maxfiy yo'l URL bilan chaqiriladi.
- `ledger-contract.test.ts`: bot -> `httpLedger` -> **haqiqiy** `services/ledger` ilovasi -> haqiqiy baza. Eski JSON payload va yangi `inv:<uuid>`; HMAC formati `${timestamp}.${rawBody}` (ledger faqat shuni qabul qiladi, boshqa tartibdagi imzo 401, 31 soniya eski imzo 401).
- `race.test.ts`: bir xil update 50 parallel; bir xil to'lov (charge) 25 xil update bilan parallel; 20 xil to'lov parallel; ledger uzilishi; 40 parallel pre-checkout (yarmi noto'g'ri narx); 20 parallel yordam xabari = aniq 5 ta.
- `pay-queue.test.ts`: to'lov qayta urinish navbati (B26): avval saqlash, kechikkan ledger, backoff, 12 urinish chegarasi, egaga xabar, qayta ishga tushish, takroriy yetkazish, poyga, `/health`. `smoke-harness.test.ts`: smoke stsenariylari soxta Bot API serverga qarshi (B27).
- `validation.test.ts`, `permissions.test.ts`, `i18n.test.ts`, `config.test.ts`, `payment-recovery.test.ts`.

## To'lov navbati (`bot.pending_payments`)
To'lov ledgerga o'tmasa endi navbatda saqlanadi va bot o'zi qayta urinadi; to'liq tavsif va qo'lda tiklash: `docs/bot/STATUS.md` "B26". `replay-paid` faqat navbat ham ishlamasa yoki `failed` qatorni tiklash uchun kerak.

## To'lov ledgerga yetmasa: `replay-paid`
`successful_payment` da ledger qayta urinishlardan keyin ham javob bermasa, bot foydalanuvchiga "kechikdi" deydi va logga bitta qator yozadi: `ledger paid failed after retries; replay with scripts/replay-paid.ts: {json}`. Telegram bu update'ni qayta yubormaydi, shuning uchun operator to'lovni o'zi qayta yuboradi (ledger charge id bo'yicha idempotent: ikki marta yuborish zararsiz, `duplicate:true` qaytadi):

```
INTERNAL_HMAC_KEY=... LEDGER_URL=http://127.0.0.1:8031 node services/bot/scripts/replay-paid.ts '<logdagi JSON>'
```
Kalit va token qatorga yozilmaydi; JSON'da faqat foydalanuvchi id, charge id, payload va summa bor.

## Haqiqiy test botga smoke (faqat egasi ishga tushiradi)
`pnpm check` buni **hech qachon** ishga tushirmaydi (`vitest.smoke.config.ts` alohida, bazasiz). Token va chat id faqat muhit o'zgaruvchisida, hech qayerga chiqarilmaydi.

```powershell
$env:BOT_SMOKE = '1'
$env:BOT_SMOKE_TOKEN = '<test bot tokeni>'        # BotFather'dagi ALOHIDA test bot, jonli bot emas
$env:BOT_SMOKE_CHAT_ID = "<o'zingizning chat id>"  # botga avval /start yozgan bo'lishingiz kerak
pnpm --filter @archajon/bot smoke
```
- Stsenariylar (`services/bot/smoke/scenarios.ts`): `/start` (web_app tugma, til tugmalari); `/start` animatsiya bilan; til almashtirish (`lang:ru:s`, keyin `/privacy` ruscha); `/privacy` (havola, eksport va o'chirish tugmalari); `/stop` va qayta yoqish tugmasi; `tree_<uuid>` deep link (egasining ismi bilan salomlashuv). Bot kodi haqiqiy, ledger va API soxta, holat xotirada (hech narsa saqlanmaydi, hech qanday pul/o'yin ma'lumotiga tegilmaydi).
- Animatsiyani tekshirish uchun qo'shimcha: `$env:BOT_SMOKE_ANIMATION = '<file_id yoki https URL>'`. Bo'lmasa shu stsenariy `NOT TESTED: ...` deb yoziladi (o'tdi deb sanalmaydi). Telegram animatsiyani rad etsa bot matnga o'tadi va stsenariy **yiqiladi**.
- Natija sizning chatingizda ko'rinadi: har stsenariy uchun botdan xabar keladi (`/start` pitch, `/privacy`, `/stop` ...). Bu kutilgan; ular testning qismi. Token va chat id hech qayerga chiqarilmaydi.
- Shu stsenariylar `pnpm check` ichida mahalliy soxta Bot API serverga qarshi ham yuradi (`test/smoke-harness.test.ts`), shuning uchun harness o'zi tokensiz tekshirilgan; haqiqiy Telegram bilan tekshirilmagan qismini egasi shu buyruq bilan yopadi.
- env berilmasa: `SKIPPED: real-bot smoke test (...)`, testlar "skipped", chiqish kodi 0.
- `BOT_SMOKE=1`, lekin token/chat id yo'q yoki noto'g'ri: `BLOCKED: ...` va birinchi test yiqiladi (o'tgan deb hisoblanmaydi).
- Tekshiradi: `getMe` (token to'g'ri), `getWebhookInfo` (agar webhook o'rnatilgan bo'lsa, `allowed_updates` ichida `ALLOWED_UPDATES` hammasi bor, `chat_member` ham; URL chiqarilmaydi), yuqoridagi 6 stsenariy haqiqiy bot kodidan o'tib sizning chatingizga haqiqiy xabar bo'lib keladi (web_app tugma + `style`; Telegram rad etsa test yiqiladi), inline namunasi haqiqiy API'ga yetib boradi (eskirgan id uchun Telegram xato qaytarishi kutiladi).
- ledger va API soxta: pul va o'yin ma'lumotiga tegmaydi.

### Haqiqiy namunalarni yozib olish (fixtures)
Hozirgi namunalar Bot API hujjatiga qarab qo'lda yozilgan (`test/fixtures/telegram/README.md`). Haqiqiylarini olish: test botda `deleteWebhook`, kerakli harakatni qiling (/start, deep link, to'lov, guruhga qo'shilish, inline), `getUpdates` javobidagi `result[i]` ni mos faylga qo'ying, id/charge id larni `fixtures.test.ts` jadvaliga moslang. Tokenni fayllarga yozmang (test tekshiradi). Keyin webhook'ni qayta o'rnating (`SET_WEBHOOK_ON_START=1` yoki qo'lda).

## Operatsiya eslatmalari
- **`chat_member`**: Telegram bu update'ni faqat bot guruhda **administrator** bo'lsa va webhook `allowed_updates` da `chat_member` bo'lsa yuboradi. `SET_WEBHOOK_ON_START=1` ro'yxatni `ALLOWED_UPDATES` dan o'rnatadi (staging nusxa jonli botning webhook'ini o'g'irlamasligi uchun standart `0`). Ro'yxatni qo'lda o'zgartirmang, `src/webhook.ts` da o'zgartiring.
- Muhit: `BOT_TOKEN`, `BOT_USERNAME`, `WEBHOOK_SECRET` (>=16), `WEBHOOK_PATH_SECRET`, `DATABASE_URL_BOT`, `INTERNAL_HMAC_KEY` (>=32), ixtiyoriy `FIELD_KEYS` (yo'q bo'lsa yordam qabuli o'chiq), `LEDGER_URL`, `API_URL`, `SET_WEBHOOK_ON_START`. Noto'g'ri bo'lsa servis ishga tushmaydi va xato faqat o'zgaruvchi nomini aytadi.

## Mutatsiya isboti
`docs/bot/mutations.json` har yozuvi bitta qoidani buzadi (fayl, almashtiriladigan matn, qaysi testlar yiqilishi kerak). `mutate-bot.mjs` avval buzilmagan kodda testlar o'tishini tekshiradi, keyin har mutatsiyani qo'llaydi, testlarni ishga tushiradi va **yiqilishini** talab qiladi; fayl har doim tiklanadi (sha256 bilan tekshiriladi). Omon qolgan mutatsiya = testlar o'sha qoidani himoya qilmaydi. `bot-coverage` faqat hisobotda `caught: true` bo'lgan mutatsiyalarni dalil sifatida qabul qiladi (`mutation:<id>`).
