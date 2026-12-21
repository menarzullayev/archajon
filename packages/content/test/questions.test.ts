import { describe, expect, it } from 'vitest';
import {
  BODY_MAX,
  BODY_MIN,
  LANGS,
  minFor,
  optionCount,
  OPTION_MAX,
  QuestionSchema,
  TOPICS,
  type Lang,
} from '../src/schema.ts';
import { loadQuestions } from '../src/seed.ts';
import { FORBIDDEN, containsForbidden } from './forbidden.ts';

const data = Object.fromEntries(LANGS.map((l) => [l, loadQuestions(l)])) as Record<Lang, ReturnType<typeof loadQuestions>>;

describe('schema (negative cases)', () => {
  const ok = { id: 'friends-uz-001', topic: 'friends', body: 'Valid body text?', options: ['a', 'b', 'c', 'd'] };
  it('accepts a valid question', () => expect(QuestionSchema.safeParse(ok).success).toBe(true));
  it.each([
    ['3 options', { ...ok, options: ['a', 'b', 'c'] }],
    ['5 options', { ...ok, options: ['a', 'b', 'c', 'd', 'e'] }],
    ['empty option', { ...ok, options: ['a', 'b', 'c', ' '] }],
    ['61-char option', { ...ok, options: ['a', 'b', 'c', 'x'.repeat(61)] }],
    ['short body', { ...ok, body: 'abcd' }],
    ['201-char body', { ...ok, body: 'x'.repeat(201) }],
    ['unknown topic', { ...ok, topic: 'politics' }],
    ['bad id', { ...ok, id: 'Friends 1' }],
    ['a playful question without emojis', { ...ok, id: 'playful-uz-001', topic: 'playful', body: '{name} nima qiladi?' }],
    ['a playful question without the name', { ...ok, id: 'playful-uz-001', topic: 'playful', emojis: ['🍎', '🍊', '🍋', '🍇'] }],
    ['the same emoji twice', { ...ok, id: 'playful-uz-001', topic: 'playful', body: '{name} nima qiladi?', emojis: ['🍎', '🍎', '🍋', '🍇'] }],
    ['a quick question with four options', { ...ok, id: 'quick-uz-001', topic: 'quick', body: '{name} nima ichadi?', emojis: ['🍎', '🍊', '🍋', '🍇'] }],
    ['a quick question without the name', { ...ok, id: 'quick-uz-001', topic: 'quick', options: ['Choy', 'Kofe'], emojis: ['🍵', '☕'] }],
    ['a friends question with two options', { ...ok, options: ['Choy', 'Kofe'] }],
    ['a word instead of an emoji', { ...ok, id: 'playful-uz-001', topic: 'playful', body: '{name} nima qiladi?', emojis: ['🍎', 'olma', '🍋', '🍇'] }],
    ['the name in another topic', { ...ok, body: '{name} nima qiladi?' }],
  ])('rejects %s', (_n, q) => expect(QuestionSchema.safeParse(q).success).toBe(false));
});

describe.each(LANGS)('questions.%s.json', (lang) => {
  const qs = data[lang];

  it('every question passes the schema', () => {
    for (const q of qs) expect(QuestionSchema.safeParse(q).success, q.id).toBe(true);
  });
  it('ids carry the language and topic they belong to', () => {
    for (const q of qs) expect(q.id.startsWith(`${q.topic}-${lang}-`), q.id).toBe(true);
  });
  it('no duplicate bodies (case-insensitive)', () => {
    const seen = new Set<string>();
    for (const q of qs) {
      const k = q.body.toLowerCase();
      expect(seen.has(k), `duplicate body: ${q.body}`).toBe(false);
      seen.add(k);
    }
  });
  it('every option set has 4 distinct options, 2 in quick mode (case-insensitive)', () => {
    for (const q of qs) {
      expect(q.options).toHaveLength(optionCount(q.topic));
      expect(new Set(q.options.map((o) => o.toLowerCase())).size, q.id).toBe(optionCount(q.topic));
    }
  });
  it('lengths are within limits', () => {
    for (const q of qs) {
      expect(q.body.length, q.id).toBeGreaterThanOrEqual(BODY_MIN);
      expect(q.body.length, q.id).toBeLessThanOrEqual(BODY_MAX);
      for (const o of q.options) expect(o.length, q.id).toBeLessThanOrEqual(OPTION_MAX);
    }
  });
  it('meets the per-topic minimum', () => {
    for (const t of TOPICS) expect(qs.filter((q) => q.topic === t).length, `${lang}/${t}`).toBeGreaterThanOrEqual(minFor(t, lang));
  });
  it('has no forbidden-word hits', () => {
    for (const q of qs) expect(containsForbidden(lang, [q.body, ...q.options].join(' ')), q.id).toBeNull();
  });
  it('has no option like "all of the above" / "none"', () => {
    const bad = /barcha(si)?\b.*yuqorida|hech biri|ничего из|всё вышеперечисленное|none of the above|all of the above|ешқайсысы|барлығы да|жоғарыдағылардың бәрі|ҳеҷ кадом|ҳамаи боло|hiçbiri|hepsi birden|yukarıdakilerin|لا شيء مما|كل ما سبق|جميع ما سبق|لا أحد مما/i;
    for (const q of qs) for (const o of q.options) expect(bad.test(o), `${q.id}: ${o}`).toBe(false);
  });
});

describe('cross-file', () => {
  it('ids are unique across all files', () => {
    const ids = LANGS.flatMap((l) => data[l].map((q) => q.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('Uzbek totals reach 360', () => expect(data.uz.length).toBeGreaterThanOrEqual(360));
  it('Uzbek is Latin script with ASCII apostrophes only', () => {
    for (const q of data.uz) {
      const text = [q.body, ...q.options].join(' ');
      expect(/[Ѐ-ӿ]/.test(text), `${q.id} has Cyrillic`).toBe(false);
      expect(/[ʻʼ‘’`´′]/.test(text), `${q.id} has non-ASCII apostrophe`).toBe(false);
    }
  });
  it('forbidden-word checker bites', () => {
    expect(containsForbidden('en', 'Which vodka do you like?')).not.toBeNull();
    expect(containsForbidden('uz', 'Qaysi aroq yoqadi?')).not.toBeNull();
    expect(containsForbidden('ru', 'Какая водка лучше?')).not.toBeNull();
    expect(FORBIDDEN.uz.length).toBeGreaterThan(5);
  });
});
