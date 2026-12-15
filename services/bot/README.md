# services/bot: Telegram bot (AGENT BRIEF)

**Egalik:** `services/bot/**`. Yozish: schema `bot` (faqat update dedupe). Mantiq YO'Q: api/ledger ni chaqiradi.
**Kirish:** `packages/shared`, `ARCHITECTURE.md`, the BotFather texts (7 languages: `docs/bot/BOTFATHER-LANGUAGES.md`), `BOT_TOKEN`, `WEBHOOK_SECRET`.

## Qilinadi
grammY webhook (`links.webhook(PUBLIC_BASE_URL, secret)`, `secret_token` sarlavhasi tekshiriladi, 200 ni tez qaytaradi, ishlov fonda), update_id dedupe.
- 10 buyruq (7 languages: uz, ru, en, kk, tg, tr, ar), `/privacy` (mandatory) va Telegram standart/maxsus siyosat havolasi.
- Rangli tugmalar + custom emoji, Rich Messages, Ephemeral (guruh), Guest mode, inline rejim (archani do'stga yuborish), private-chat topic'lar (sozlama kod tayyor bo'lgach yoqiladi), streaming (`sendMessageDraft`).
- `pre_checkout_query` -> ledger (10 s ichida), `successful_payment` -> ledger. Eski ilovalar uchun matnli zaxira.
- Outbox iste'molchisi: `guess.submitted.v1` (egasiga xabar), `job.finished.v1` (natijani yuborish), `payment.paid.v1`.
- Yangi Bot API metodlari (10.5 `setMySettings` va h.k.) uchun ingichka HTTP o'rami (`bot.api.raw`/fetch).

## Qabul mezonlari
1. Noto'g'ri `secret_token` = 401; takroriy update_id = bir marta ishlov.
2. `/start` javobi 1 s ichida; callback hech qachon spinnerda qolmaydi (`answerCallbackQuery` doim).
3. Token logga/xatolarga chiqmaydi. `pnpm typecheck && pnpm test` yashil.

## Custom emoji (ARCHA.26.1)
`CUSTOM_EMOJI=1` yoqilsa, bot `archajon_emoji` paketidagi 64 emojini yuboradi: matnda `custom_emoji` entity (`src/emoji.ts`, UTF-16 offset, `parse_mode` ishlatilmaydi, shuning uchun HTML `<tg-emoji>` emas entity), tugmada `icon_custom_emoji_id` (yetakchi emoji yorliqdan olib tashlanadi). Standart `CUSTOM_EMOJI=0`: faqat Unicode.
- **Shart:** Telegram custom emojini bot yuborgan xabarlarda faqat bot EGASIDA Telegram Premium bo'lsa (yoki bot Fragment'da qo'shimcha username sotib olgan bo'lsa) ko'rsatadi. Aks holda oddiy Unicode emoji ko'rinadi: matnda Unicode belgi doim saqlanadi (zaxira). Egasida Premium bo'lgach yoqing.
- Telegram so'rovni rad etsa (400), xabar uslubsiz/entity'siz qayta yuboriladi.
- `src/emoji-data.ts` generatsiya qilinadi: `node services/bot/scripts/gen-emoji.mjs [pack-ids.json]`. i18n matnlari oddiy Unicode bo'lib qoladi; paketda yo'q emoji qo'shsangiz `test/custom-emoji.test.ts` yiqiladi.

## ARCHA.32 va ARCHA.30 sozlamalari
`START_ANIMATION` (birinchi xabar animatsiyasi: file_id yoki https, standart yo'q), `OWNER_CHAT_ID` (egasi: admin buyruqlari, pushlar; yo'q bo'lsa admin vositalari o'chiq), `ADMIN_SUMMARY_HOUR_UTC` (kunlik xulosa soati, standart 4). Til `bot.user_state.lang` da saqlanadi; `/stop` kaliti `bot.user_state.data.notifyOff`. Tafsilot: `docs/bot/STATUS.md`, `docs/admin/STATUS.md`.
