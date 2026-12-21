# @archajon/content

Built-in question bank for Archajon (table `core.questions`, `author_id` NULL) in Uzbek (Latin), Russian and English.

**Review status: the Uzbek, Russian and English text has NOT been reviewed by a native editor yet.** It was drafted by an AI model. Treat wording, idiom and humour as a first draft; some Uzbek phrasings are likely unnatural. Do not ship to production before a native-speaker pass (Uzbek first).

## Layout
- `data/questions.{uz,ru,en,kk,tg,tr,ar}.json` - array of `{ id, topic, body, options[4] }`.
- `src/schema.ts` - zod schema and constants mirroring the DB CHECKs (topics, langs, body 5-200, exactly 4 options, option 1-60 chars).
- `src/seed.ts` - loads and validates the JSON, builds the SQL.
- `scripts/build-seed.ts` - writes `dist/seed-questions.sql` (gitignored). Run with `node --experimental-strip-types` (Node >= 24, no tsx needed).
- `test/` - vitest. `test/forbidden.ts` holds the forbidden-word lists (politics, religion, alcohol, sexual terms), a substring tripwire, not moderation.

## Commands
```
pnpm --filter @archajon/content typecheck
pnpm --filter @archajon/content test        # includes a throwaway embedded PostgreSQL run of all migrations + the seed twice
pnpm --filter @archajon/content build:seed  # -> dist/seed-questions.sql
pnpm --filter @archajon/content stats       # counts per language/topic
pnpm --filter @archajon/content build:seed -- --langs kk,tg   # -> dist/seed-questions.kk-tg.sql (only those languages)
```

### Loading kk + tg into a database that already has uz/ru/en (owner runs it; nothing here touches the persistent database)
```
pnpm --filter @archajon/content build:seed -- --langs kk,tg
psql "$DATABASE_URL_ADMIN" -v ON_ERROR_STOP=1 -f packages/content/dist/seed-questions.kk-tg.sql
```
One transaction, 600 `INSERT ... WHERE NOT EXISTS`, safe to rerun. Needs migration 0011 (languages `kk`, `tg` are in `core.languages`) and a UTF-8 database. The API (`GET /v1/questions?lang=kk|tg`), jobs (`language`), invoices and broadcasts accept kk and tg since migration 0030.

### Loading tr + ar (Turkey and Middle East, ARCHA.36; owner runs it, never against hsm from here)
```
pnpm --filter @archajon/content build:seed -- --langs tr,ar
psql "$DATABASE_URL_ADMIN" -v ON_ERROR_STOP=1 -f packages/content/dist/seed-questions.tr-ar.sql
```
Same properties as above (one transaction, 600 `INSERT ... WHERE NOT EXISTS`, safe to rerun, UTF-8 database). `core.languages` already has `tr` and `ar` (migration 0011, `enabled = false`: no code reads that flag today).

## Seed idempotency
No schema change. Every row is `INSERT ... SELECT ... WHERE NOT EXISTS (built-in row with same lang AND body)`, so reruns add nothing. Consequence: editing the body of an existing question inserts a NEW row and leaves the old one; deactivate the old one (`active = false`) by hand, since questions may already be referenced by `core.tree_questions`. The target database must be UTF-8.

## Adding questions
1. Append to the right `data/questions.<lang>.json`; id = `<topic>-<lang>-<NNN>`, next free number, never reuse or renumber.
2. Topic `playful` (idea 24, 2026-12-21; 40 per language, AI-written, NOT native-reviewed): third person, `{name}` stands for the tree's owner (the API puts the first name in as it is, so never give it a suffix, a case ending or a gendered verb), and `emojis` has one emoji per option.
   Topics: friends, sweetheart, family, colleagues, classmates, sport, followers, students, neighbours (the last three since 2026-12-19, owner decision 25). Minimums per topic: uz 60, ru 50, en 50, kk 50, tg 50, tr 50, ar 50 (ARCHA.29: >= 300 per language). The tree topics `mixed` and `own` have no bank of their own: the API serves every topic for them.
3. Run `test` and `build:seed`.

See `REVIEW.md` for the repeatable AI review (checklist per language, `review-report`).

## Review checklist
- About the PLAYER (habit, taste, personality) so a friend can guess it; no trivia with one right answer.
- 4 plausible, distinct options; no "all/none of the above". Body 5-200 chars, option <= 60.
- Uzbek: Latin script, plain ASCII apostrophe (o', g', ma'no), spoken everyday style, no Cyrillic.
- Russian/English: natural, localised, not word-for-word translations.
- No politics, religion, alcohol, sexual content, health/appearance shaming, real people's names, brands used negatively.
- `sweetheart`: romantic but clean.
