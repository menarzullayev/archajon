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
Spoken everyday register ("siz", not bookish); ASCII apostrophe in o' g' ma'no; no Cyrillic, no 2026-alphabet letters in stored data (converted at render time); Russian loanwords only where people really say them; check -ngiz/-ingiz endings, sevgilingiz vs turmush o'rtog'ingiz tone; hospitality/Navruz/dastarkhan references are fine, religious acts are not.

### ru (Russian-speaking users of Uzbekistan and region)
«Вы» form, neutral register, no bureaucratic phrasing. Avoid gendered past tense in the player's own voice (Russian marks gender: «любил/любила»): prefer present tense or infinitive-free wording; a masculine-only past form excludes half of the players. Check ё, case agreement, «Вы...» sentence that the options complete. Local colour (плов, чайхана, самса, Навруз) welcome, kept natural.

### en (English, international / Uzbek diaspora)
British spelling already used in the bank (Mum, favourite, maths): keep it. Idioms an English speaker would actually say; glosses for local items only if the item is clear from context (pilaf, samsa, manty, dastarkhan are kept). Avoid US-only or UK-only slang.

## Review log
| Date | Scope | Checked | Changed |
|---|---|---|---|
| 2026-12-15 | ru +76, en +164 new questions (ids ru 225-300 range per topic, en 137-300 per topic) | each item read against the checklist at writing time, then `review-report` + forbidden tripwire + schema + seed twice | `review-report` flagged 0 errors, warnings read (below); typos fixed while writing (one wrong verb form, gendered past tense replaced) |
| 2026-12-15 | existing ru (224) and en (136), full read | checklist + `review-report` | 19 edits below |
| 2026-12-15 | existing uz (365) | `review-report` only (no rewrite; out of scope) | none |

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
