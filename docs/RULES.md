# Machine-checked product rules (owner decision 50)

Only what a machine can check is a test; every test title starts with its decision id. The rest stays in the decision files
(`raqobat/QARORLAR-2026-12-18.md`, `raqobat/birinchi-ekran/MUHOKAMA-2026-12-19.md`, `tekshiruv-2026-12-20/TOPILMALAR.md`).
Ids: a number = MUHOKAMA decision; `Q-…` = QARORLAR; `T1.4` = TOPILMALAR "1-ekran qarorlari" item 4.

| Rule | Decision | Test file | Test title starts with |
|---|---|---|---|
| No Kyrgyz: no `ky` file/table entry/language name, `ky` falls back to uz | 41 | packages/shared/test/rules.test.ts | `41: no Kyrgyz dictionary` |
| No "free" word (bepul, бесплатн, free, тегін, ройгон, ücretsiz, مجان, 🆓) in /start pitch, hello, promise row, CTA, bot profile, menu button | T1.4, Q-L3 | packages/shared/test/rules.test.ts | `T1.4:` (4 tests) |
| Arabic: no Christmas word or symbol in UI, bot profile, command descriptions, card texts and wishes | 44 | packages/shared/test/rules.test.ts | `44: no Christmas word or symbol` |
| uz and ru UI address a person as sen / ты (card wishes and the admin panel are exempt) | Q-sen | packages/shared/test/rules.test.ts | `Q-sen:` (2 tests, **both fail today**, see REPORT.md) |
| Every `btn*` / `menuButton*` text is non-empty and <= 64 characters in 7 languages | 50 | packages/shared/test/rules.test.ts | `50: <lang> every btn*/menuButton text` |
| No source file of the bot passes `parse_mode` | 50 | services/bot/test/rules.test.ts | `50: no source file of the bot passes parse_mode` |
| No request on the wire carries `parse_mode`; wire buttons have text, one action, callback_data <= 64 bytes; text <= 4096, caption <= 1024 | 50 | services/bot/test/rules.test.ts | `50: what the smoke scenarios put on the wire` |
| Every message and button the handlers send (4 /start states, 13 commands, 11 callbacks, 7 languages): text 1..64 chars, one action, callback_data <= 64 bytes, https web_app, text/caption limits, menu button <= 64 | 50 | services/bot/test/rules.test.ts | `50: every message the handlers send in 7 languages` |

Already covered before this file (not repeated): 7 languages exactly and every key in every language (`packages/shared/test/i18n.test.ts`
"uz, ru, en, kk, tg, tr and ar all exist…", "every key exists in every language…"); the letters box term "Maktublar" in 7 languages
(`i18n.test.ts` "the letters box carries the same product term…"); bot description <= 512 and short <= 120 (`commands.test.ts`);
the longest /start text fits the 1 024-character animation caption in 7 languages (`services/bot/test/first-start.test.ts`, "ARCHA.32: the first /start message");
look prices 25/50/149 Stars (`packages/shared/test/looks.test.ts` "prices: regular 25 Stars…").
