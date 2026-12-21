import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LANGS, minFor, TOPICS } from '../src/schema.ts';
import { buildSeedSql, loadQuestions, questionInsert, sqlLit, translationInsert, UZ_VARIANTS } from '../src/seed.ts';
import { startDb, type ThrowawayDb } from './helpers.ts';

describe('seed SQL builder', () => {
  it('the {name} token survives both Uzbek script variants', () => {
    const q = loadQuestions('uz').find((x) => x.topic === 'playful')!;
    for (const v of UZ_VARIANTS) expect(translationInsert(q, v)).toContain("'{name} ");
  });
  it('doubles single quotes', () => expect(sqlLit("o'g'il")).toBe("'o''g''il'"));
  it('survives a hostile body', () => {
    const sql = questionInsert({ id: 'friends-uz-999', topic: 'friends', body: "x'); DROP TABLE core.questions; --", options: ['a', 'b', 'c', 'd'] }, 'uz');
    expect(sql).toContain("'x''); DROP TABLE core.questions; --'");
  });
});

describe('seed against real PostgreSQL', () => {
  let db: ThrowawayDb;
  beforeAll(async () => {
    db = await startDb();
  });
  afterAll(async () => {
    await db?.stop();
  });

  it('applies cleanly, is idempotent, satisfies all CHECK constraints', async () => {
    const seed = buildSeedSql();
    const expected = LANGS.reduce((n, l) => n + loadQuestions(l).length, 0);

    await db.sql.unsafe(seed);
    const [{ n: first }] = (await db.sql`select count(*)::int as n from core.questions`) as unknown as [{ n: number }];
    expect(first).toBe(expected);

    await db.sql.unsafe(seed); // second run must be a no-op
    const [{ n: second }] = (await db.sql`select count(*)::int as n from core.questions`) as unknown as [{ n: number }];
    expect(second).toBe(first);

    const [{ bad }] = (await db.sql`
      select count(*)::int as bad from core.questions
      where author_id is not null or not active or jsonb_array_length(options) <> case when topic = 'quick' then 2 else 4 end
         or char_length(body) not between 5 and 200 or lang !~ '^[a-z]{2,3}$'`) as unknown as [{ bad: number }];
    expect(bad).toBe(0);

    const rows = (await db.sql`select lang, topic, count(*)::int as n from core.questions group by 1,2`) as unknown as { lang: string; topic: string; n: number }[];
    for (const l of LANGS) for (const t of TOPICS) {
      expect(rows.find((r) => r.lang === l && r.topic === t)?.n ?? 0, `${l}/${t}`).toBeGreaterThanOrEqual(minFor(t, l));
    }
  });

  it('derives the 2026-Latin and Cyrillic variants once per question and stays idempotent', async () => {
    const seed = buildSeedSql();
    await db.sql.unsafe(seed);
    await db.sql.unsafe(seed);
    const uz = loadQuestions('uz').length;
    const rows = (await db.sql`select lang, count(*)::int as n, bool_and(origin = 'transliteration') as all_translit from core.question_translations group by 1 order by 1`) as unknown as { lang: string; n: number; all_translit: boolean }[];
    expect(rows).toEqual([
      { lang: 'uz_cyrl', n: uz, all_translit: true },
      { lang: 'uz_latn26', n: uz, all_translit: true },
    ]);
    const [sample] = (await db.sql`select t.body from core.question_translations t join core.questions q on q.id = t.question_id where t.lang = 'uz_latn26' and q.body like '%o''%' limit 1`) as unknown as { body: string }[];
    expect(sample?.body).toMatch(/[öğşç]/);
    expect(sample?.body).not.toMatch(/o'|g'/);
  });

  it('round-trips apostrophes and quotes exactly', async () => {
    const [row] = (await db.sql`select body, options from core.questions where lang = 'uz' and body like '%o''%' limit 1`) as unknown as { body: string; options: string[] }[];
    const original = loadQuestions('uz').find((q) => q.body === row?.body);
    expect(original?.options).toEqual(row?.options);
  });
});

describe('seed for chosen languages only (kk + tg for a database that already has uz/ru/en)', () => {
  it('writes only the asked languages and no Uzbek translation variants', () => {
    const sqlText = buildSeedSql(undefined, ['kk', 'tg']);
    const inserts = sqlText.split('\n').filter((l) => l.startsWith('INSERT INTO core.questions'));
    expect(inserts.length).toBeGreaterThanOrEqual(600);
    expect(inserts.every((l) => /SELECT '[a-z]+', '(kk|tg)', /.test(l))).toBe(true);
    expect(sqlText).not.toContain('question_translations');
  });
});

describe('seed for tr + ar (Turkey and Middle East markets)', () => {
  it('writes only tr and ar, every question of both files, Arabic text intact', () => {
    const sqlText = buildSeedSql(undefined, ['tr', 'ar']);
    const inserts = sqlText.split('\n').filter((l) => l.startsWith('INSERT INTO core.questions'));
    expect(inserts.length).toBe(loadQuestions('tr').length + loadQuestions('ar').length);   // 450 each since the 2026-12-19 topics
    expect(inserts.length).toBeGreaterThanOrEqual(900);
    expect(inserts.every((l) => /SELECT '[a-z]+', '(tr|ar)', /.test(l))).toBe(true);
    expect(sqlText).toMatch(/[\u0600-\u06FF]/);
    expect(sqlText).toContain('ğ');
  });
});
