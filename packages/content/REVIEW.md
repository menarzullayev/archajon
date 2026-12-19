# Content review (AI-only, repeatable)

No native editor yet (ARCHA.29). This file is the checklist an AI reviewer follows on every change to `data/questions.*.json`, plus the log of what was reviewed. An AI pass does NOT replace a native-speaker pass; `README.md` keeps that warning.

## Method and sources
Error categories and severities follow the MQM (Multidimensional Quality Metrics) typology: accuracy, fluency, terminology, style, locale conventions; severity critical / major / minor.
- MQM: https://www.w3.org/community/mqmcg/mqm-terminology/ - licence: owner checks
- `translation-quality-review` agent skill (phased scope -> review -> report): https://tessl.io/registry/skills/github/vannifr/agent-skills/translation-quality-review - licence: owner checks
- Localization QA checklist ideas (truncation, placeholders, consistency): https://www.smartling.com/blog/localization-qa - licence: owner checks

## How to run
1. `pnpm --filter @archajon/content review-report` - table of findings per language (exit 1 on any `error`). `warn` rows need a human/AI decision, not an automatic fix.
2. `pnpm --filter @archajon/content test` - schema, forbidden words, seed twice on embedded PostgreSQL.
3. Read every NEW or CHANGED question once, by this checklist; fix, then rerun 1-2; log the outcome in the table at the bottom.

## What the script checks
near-duplicates (character-bigram Dice >= 0.80 on normalised bodies, within one language), body length outliers (|z| > 2.5, < 15 chars) and options > 45 chars, topic balance against `MIN_PER_TOPIC`, options equal after case/punctuation normalisation (error) and identical option sets in two questions (warn), uz script mix (Cyrillic, non-ASCII apostrophe, 2026-alphabet letters; error). Same-template questions about different people (friend / partner / sister) are expected near-duplicates: accept them.

## Checklist (every language)
- Question is about the PLAYER's habit/taste, so a friend can guess it; no trivia, no right answer.
- Body grammatical, ends naturally ("..." for a sentence the options complete, "?" otherwise); options fit the question grammatically and on the SAME axis (not "who" mixed with "where").
- 4 plausible, distinct options; none is a joke-only filler, no "all/none of the above"; options not near-synonyms.
- No ambiguous referent ("he or she" fixed to one gender when the question is gender-neutral).
- No politics, religion (including prayer/blessing wording), alcohol, sexual content, body/health shaming, real people, brands used negatively. Run the forbidden list, then read for what the substring list cannot see.
- Not a word-for-word translation: idiom, humour and food/place references natural for the audience.
- Ids follow `<topic>-<lang>-<NNN>`; never reuse or renumber.

### uz (Latin, Uzbekistan)
Spoken everyday register, always "sen" to the player and the people around them (owner decision 2026-12-18, same as the whole product; not "siz", not bookish); ASCII apostrophe in o' g' ma'no; no Cyrillic, no 2026-alphabet letters in stored data (converted at render time); Russian loanwords only where people really say them; check -ng/-ing possessives (archang, do'sting, sevging) and that no -ngiz/-ingiz/-siz verb forms remain, sevgilingiz vs turmush o'rtog'ingiz tone; hospitality/Navruz/dastarkhan references are fine, religious acts are not.

### ru (Russian-speaking users of Uzbekistan and region)
«Вы» form, neutral register, no bureaucratic phrasing. Avoid gendered past tense in the player's own voice (Russian marks gender: «любил/любила»): prefer present tense or infinitive-free wording; a masculine-only past form excludes half of the players. Check ё, case agreement, «Вы...» sentence that the options complete. Local colour (плов, чайхана, самса, Навруз) welcome, kept natural.

### en (English, international / Uzbek diaspora)
British spelling already used in the bank (Mum, favourite, maths): keep it. Idioms an English speaker would actually say; glosses for local items only if the item is clear from context (pilaf, samsa, manty, dastarkhan are kept). Avoid US-only or UK-only slang.

### tr (Turkish, Turkey)
"Siz" form, modern spoken register, no bureaucratic phrasing; Turkish has no grammatical gender, so no gender trap. Check ç ğ ı İ ö ş ü (dotless/dotted i), suffix harmony (-ler/-lar, -e/-a), question particle (mi/mı/mu/mü) spacing. Local colour: çay, simit, börek, mangal, pazar, dolmuş, tavla, Karadeniz/Ege are fine; religious festivals (bayram), prayer, raki/meyhane are not.

### ar (Modern Standard Arabic, Arab world)
Simple written MSA, no dialect words, not one country's colour only (qahwa, shay bil-na'na', hummus, falafel, shawarma, kunafa are pan-Arab). Arabic marks gender in "you" and in first-person verbs of "I": prefer wording that works for any player (nouns, "ما ...", present tense first person which is gender-neutral for verbs like أدفع/أذهب); a few masculine-generic forms remain (accepted, listed below). No digits and no Latin letters in the text. No religious wording (prayer, Eid, Ramadan, blessings) and no Valentine's Day wording (contested in parts of the region).

## Review log
| Date | Scope | Checked | Changed |
|---|---|---|---|
| 2026-12-15 | ru +76, en +164 new questions (ids ru 225-300 range per topic, en 137-300 per topic) | each item read against the checklist at writing time, then `review-report` + forbidden tripwire + schema + seed twice | `review-report` flagged 0 errors, warnings read (below); typos fixed while writing (one wrong verb form, gendered past tense replaced) |
| 2026-12-15 | tr 300 + ar 300 new questions (ARCHA.36, owner waived the native review; AI-written, 50 per topic) | AI wrote them in 12 batches; then `review-report` (0 errors), forbidden-word tripwire, schema, seed twice on PostgreSQL, a second read for religion/politics/alcohol wording | tr: bayram options removed (family-tr-007/027/038), "seçim" wording (friends-tr-007, classmates-tr-026) and "hiçbiri" options (5) rewritten; ar: sweetheart-ar-028 typo fixed, sweetheart-ar-026 made gender-neutral, sweetheart-ar-038 Valentine's wording removed |
| 2026-12-15 | existing ru (224) and en (136), full read | checklist + `review-report` | 19 edits below |
| 2026-12-15 | existing uz (365) | `review-report` only (no rewrite; out of scope) | none |
| 2026-12-19 | followers, students, neighbours in all 7 languages (uz 60, others 50 per topic, 1080 new; owner decision 25; AI-written in parallel per language, NOT native-reviewed) | per-file script (schema, lengths, distinct options, duplicates, uz script and sen-form, ar digits/Latin, kk/tg Latin words), forbidden-word tripwire, "none of the above" check, `review-report` (0 errors), seed twice on PostgreSQL | uz students-048/051 siz-form -> sen; ru followers-013/038 («выбор») and neighbours-031 («Виноград», substring «вино») reworded; kk students-039, tg neighbours-031, tr followers-031 "none" options replaced. Writers flagged for a native read: en followers-031, neighbours-036/040; ru followers-050, neighbours-024/050, followers-044 (masculine «сам»); tr followers-050, students-045, neighbours-025/028/048; ar followers-039, students-006; tg students-019/026/048, neighbours-031 ("бисьёр" spelling); kk neighbours option axes |

### Existing-question changes (ru/en)
- ru colleagues-029: body and options did not match ("how much time" vs Always/Never); now "how often" + Постоянно / Иногда / Никогда / Только перед дедлайном.
- ru colleagues-031, sweetheart-025, classmates-043, family-036, colleagues-027, sport-034: clumsy or incomplete bodies reworded; sport-034 and en sport-032 body now matches its mixed options (where and with whom).
- ru classmates-049 duplicated classmates-011 (best school memory): reworded to "which school day would you relive".
- ru sport-044: mixed axes (active/passive vs with friends/alone) -> one axis (active / calm / loud with friends / alone).
- ru sport-047 duplicated sport-014 (workout time): replaced by "what do you do if you skipped a workout".
- ru sweetheart-026: option "Только когда он просит" assumed a male partner -> "Только по просьбе".
- religion-adjacent wording the tripwire cannot see: ru classmates-002 «Молюсь» and en classmates-002 "Pray" -> luck; ru family-006 «Благословение» and en family-034 "Her blessing" -> good wishes.
- en colleagues-013, colleagues-040, sport-009: stub bodies expanded.

Editing a body of an already-seeded question inserts a new row (see README); these edits are safe only while the bank is not in production, otherwise deactivate the old rows by hand.

## Open items for the native editor
- uz: "Duo" / "Duo qilaman" options (classmates exam answers) are prayer wording; the tripwire does not see them. Not changed here (uz rewrite not in scope).
- uz warnings: same-template pairs (friends-uz-015/family-uz-034/classmates-uz-015, friends-uz-016/sweetheart-uz-010, friends-uz-030/sweetheart-uz-055, family-uz-019/032) are fine; sport-uz-004/023, 017/037, 020/046, 037/058 are same-opening, different question. sport-uz-058 option "Shug'ullanaman" and sport-uz-004 options are not grammatically parallel.
- ru: many existing school questions use masculine past forms (classmates-*: «Любил», «Ездил», «Рисовал»); rewrite needed to be gender-neutral.
- all languages: humour, idiom and cultural fit are AI judgement only.

## kk and tg banks (2026-12-15): NOT native-reviewed
Kazakh (kk, Cyrillic, 300 questions) and Tajik (tg, Cyrillic, 300 questions) were written by an AI in six topic batches and merged. No native speaker has read them. Automated gates only: schema, duplicate/similarity (`review-report`), forbidden-word tripwire (`test/forbidden.ts`, kk and tg lists added), seed twice on embedded PostgreSQL. Gates caught and fixed: tg friends-034 (emoji-only options) and tg classmates-002 (same question as friends-003, reworded).
Register: formal "сіз" (kk) and "шумо" (tg), like the ru bank's «Вы»; neither language marks gender, so the gendered-past problem of ru does not exist here.
Accepted `review-report` warnings: same-template pairs about different people/places (friends-kk-007/sweetheart-kk-003, sport-kk-002/025, sweetheart-tg-002/colleagues-tg-049, friends-tg-020/039, sweetheart-tg-004/012, classmates-tg-010/014) and 5 body-length outliers (sport-tg-002/027/047, sweetheart-kk-039/042).

### Items for a native speaker (the writers flagged these as doubtful; the rest is unchecked too)
- kk friends: 005, 011, 019, 024, 026, 033, 041, 042, 043, 045, 047, 048 (034/049 and 022/038 may overlap in meaning)
- kk sweetheart: 003, 009, 017, 029, 039, 041, 042, 043, 046, 049
- kk family: 007, 022 ("Шашу шашу" wording), 026, 027, 029, 040, 045, 048
- kk colleagues: 005, 011, 017, 020, 029, 033, 038 (option grammar), 042
- kk classmates: 006, 013, 014, 017, 025, 026, 028, 032, 036, 040, 043, 046
- kk sport: 006, 008, 009, 013, 031, 032, 034, 042, 049
- tg friends: 009, 019, 022, 030, 038, 044, 047, 048 (034 now "emoji + word" options: check)
- tg sweetheart: 005, 007, 017, 026 (mixes "шумо" and "ӯ"), 029, 034, 039 (body probably ungrammatical), 042, 044, 045 (mix "шумо" with "we" forms)
- tg family: 003, 013, 021, 022, 027, 030, 037, 041
- tg colleagues: 011, 025, 034, 042, 045
- tg classmates: 003, 012, 013, 024, 025, 026, 027 ("ассотсиатсия"), 036, 046 (option 4), 048 (option 3)
- tg sport: 002, 007, 008, 015, 017, 018, 026, 027, 028, 030, 031, 032, 034, 036, 039, 040, 042, 044, 045, 047, 050 (026, 027, 047 may need rewriting)
Also for the native editor: the tripwire lists for kk/tg are substring lists written by an AI (kk "сыра " has a trailing space to avoid "тапсыра-"; "арақ" can hide inside words: it did in tg colleagues-026 and was reworded). Read for religion/blessing wording and politics the lists cannot see. Humour, idiom and local colour (Наурыз/Навруз, Shymbulak, plov/oshi palav) are AI judgement only.

### UI texts (packages/shared/src/i18n kk.ts, tg.ts)
All keys now present in kk and tg (no more uz fallback). AI translation, same register as ru (informal "сен"/"ту" for the game, formal "сіз"/"шумо" for payments, errors and moderation). Santa is "Аяз ата" (kk) and "Бобои Барфӣ" (tg); the tree is "шырша" (kk) and "арча" (tg). Neither language inflects nouns after numerals, so no plural forms are needed ("{n} ұпай", "{n} хол"). Admin UI (apps/admin dict) is staff-only and stays uz/ru/en.

## Review log (kk, tg)
| Date | Scope | Checked | Changed |
|---|---|---|---|
| 2026-12-15 | kk 300, tg 300 new | schema, review-report, forbidden tripwire, seed twice; no human read | tg friends-034 options, tg classmates-002 rewritten |

## Open items for the native editor (tr, ar; ARCHA.36)
- Native review was waived by the owner: every tr/ar question and every tr/ar UI text (shared dictionary, admin dictionary, invoices, poem prompt, greeting video) is AI-written and unreviewed.
- ar: a few bodies/options still use masculine-generic forms (e.g. friends-ar-049 "أنا متعب"); a native editor should decide whether feminine variants are needed.
- ar: the plural forms in `packages/shared/src/i18n/index.ts` (`PLURALS.ar`) cover seven count texts (baubles, points, unlock cost, send limit, progress); the wording of "كرة زينة" for a bauble and "نقطة" for a point is the AI's choice.
- ar/tr: the product's central object is a New-Year tree ("شجرة رأس السنة", "Yılbaşı ağacı"). In Turkey that is a secular custom; in parts of the Middle East a decorated tree can read as a Christmas symbol. This is a product/cultural question, not a translation one: owner or local editor to confirm the wording.
- tr: "süs topu" is used for a bauble; a Turkish editor may prefer "top" or "süs".
- both: same-template near-duplicates flagged by `review-report` as warnings (e.g. friends-ar-012 / sweetheart-ar-028 "who picks the restaurant", colleagues-tr-028 / classmates-tr-016) are accepted like in the other languages.
