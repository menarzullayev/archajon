import { z } from 'zod';

/** Mirrors core.questions CHECK constraints (packages/db/migrations/0001_core.sql). */
// followers, students, neighbours added 2026-12-19 (owner decision 25); mixed and own are tree topics without a bank of their own
export const TOPICS = ['friends', 'sweetheart', 'family', 'colleagues', 'classmates', 'sport', 'followers', 'students', 'neighbours', 'playful'] as const;
export const LANGS = ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const;
export type Topic = (typeof TOPICS)[number];
export type Lang = (typeof LANGS)[number];

export const BODY_MIN = 5;
export const BODY_MAX = 200;
export const OPTION_COUNT = 4;
export const OPTION_MIN = 1;
export const OPTION_MAX = 60; // content rule (UI width), stricter than the DB

/** Minimum questions per topic per language. */
export const MIN_PER_TOPIC: Record<Lang, number> = { uz: 60, ru: 50, en: 50, kk: 50, tg: 50, tr: 50, ar: 50 };
/** playful (idea 24, 2026-12-21) starts with 40 per language: ten on the tree and thirty to swap with. */
export const minFor = (topic: Topic, lang: Lang): number => (topic === 'playful' ? 40 : MIN_PER_TOPIC[lang]);
/** Third-person questions name the tree's owner here. The name is put in as it is, so a text must read right without a case ending, a suffix or a gender. */
export const NAME_TOKEN = '{name}';

export const QuestionSchema = z.object({
  id: z.string().regex(/^[a-z]+-[a-z]{2,3}-\d{3,}$/, 'id must look like friends-uz-001'),
  topic: z.enum(TOPICS),
  body: z.string().trim().min(BODY_MIN).max(BODY_MAX),
  options: z.array(z.string().trim().min(OPTION_MIN).max(OPTION_MAX)).length(OPTION_COUNT),
  /** One emoji per option: shown instead of the letter, and the ornament the answer hangs on the tree. */
  emojis: z.array(z.string().regex(/^\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*$/u)).length(OPTION_COUNT).refine((e) => new Set(e).size === OPTION_COUNT).optional(),
}).refine((q) => (q.topic === 'playful') === (q.emojis !== undefined) && (q.topic === 'playful') === q.body.includes(NAME_TOKEN), 'a playful question has {name} and four emojis; no other question has them');
export type Question = z.infer<typeof QuestionSchema>;

export const QuestionFileSchema = z.array(QuestionSchema);
