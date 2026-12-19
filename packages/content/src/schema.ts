import { z } from 'zod';

/** Mirrors core.questions CHECK constraints (packages/db/migrations/0001_core.sql). */
// followers, students, neighbours added 2026-12-19 (owner decision 25); mixed and own are tree topics without a bank of their own
export const TOPICS = ['friends', 'sweetheart', 'family', 'colleagues', 'classmates', 'sport', 'followers', 'students', 'neighbours'] as const;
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

export const QuestionSchema = z.object({
  id: z.string().regex(/^[a-z]+-[a-z]{2,3}-\d{3,}$/, 'id must look like friends-uz-001'),
  topic: z.enum(TOPICS),
  body: z.string().trim().min(BODY_MIN).max(BODY_MAX),
  options: z.array(z.string().trim().min(OPTION_MIN).max(OPTION_MAX)).length(OPTION_COUNT),
});
export type Question = z.infer<typeof QuestionSchema>;

export const QuestionFileSchema = z.array(QuestionSchema);
