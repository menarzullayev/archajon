import { z } from 'zod';

/** Mirrors core.questions CHECK constraints (packages/db/migrations/0001_core.sql). */
// followers, students, neighbours added 2026-12-19 (owner decision 25); mixed and own are tree topics without a bank of their own
export const TOPICS = ['friends', 'sweetheart', 'family', 'colleagues', 'classmates', 'sport', 'followers', 'students', 'neighbours', 'playful', 'quick'] as const;
export const LANGS = ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const;
export type Topic = (typeof TOPICS)[number];
export type Lang = (typeof LANGS)[number];

export const BODY_MIN = 5;
export const BODY_MAX = 200;
export const OPTION_COUNT = 4;
/** Quick mode (idea 1): "this or that" questions with two picture options. */
export const QUICK_OPTION_COUNT = 2;
export const optionCount = (topic: Topic): number => (topic === 'quick' ? QUICK_OPTION_COUNT : OPTION_COUNT);
/** Topics whose questions name the tree's owner ({name}) and carry one emoji per option. */
export const NAMED_TOPICS: readonly Topic[] = ['playful', 'quick'];
export const OPTION_MIN = 1;
export const OPTION_MAX = 60; // content rule (UI width), stricter than the DB

/** Minimum questions per topic per language. */
export const MIN_PER_TOPIC: Record<Lang, number> = { uz: 60, ru: 50, en: 50, kk: 50, tg: 50, tr: 50, ar: 50 };
/** playful (idea 24, 2026-12-21) starts with 40 per language: ten on the tree and thirty to swap with. */
export const minFor = (topic: Topic, lang: Lang): number => (topic === 'playful' ? 40 : topic === 'quick' ? 24 : MIN_PER_TOPIC[lang]);
// quick (idea 1, 2026-12-21) starts with 24 per language: eight on the tree and sixteen to swap with.
/** Third-person questions name the tree's owner here. The name is put in as it is, so a text must read right without a case ending, a suffix or a gender. */
export const NAME_TOKEN = '{name}';

export const QuestionSchema = z.object({
  id: z.string().regex(/^[a-z]+-[a-z]{2,3}-\d{3,}$/, 'id must look like friends-uz-001'),
  topic: z.enum(TOPICS),
  body: z.string().trim().min(BODY_MIN).max(BODY_MAX),
  options: z.array(z.string().trim().min(OPTION_MIN).max(OPTION_MAX)).min(QUICK_OPTION_COUNT).max(OPTION_COUNT),
  /** One emoji per option: shown instead of the letter, and the ornament the answer hangs on the tree. */
  emojis: z.array(z.string().regex(/^\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*$/u)).min(QUICK_OPTION_COUNT).max(OPTION_COUNT).refine((e) => new Set(e).size === e.length).optional(),
})
  .refine((q) => q.options.length === optionCount(q.topic) && (q.emojis === undefined || q.emojis.length === q.options.length), 'four options (two in quick mode), one emoji per option')
  .refine((q) => NAMED_TOPICS.includes(q.topic) === (q.emojis !== undefined) && NAMED_TOPICS.includes(q.topic) === q.body.includes(NAME_TOKEN), 'a playful or quick question has {name} and four emojis; no other question has them');
export type Question = z.infer<typeof QuestionSchema>;

export const QuestionFileSchema = z.array(QuestionSchema);
