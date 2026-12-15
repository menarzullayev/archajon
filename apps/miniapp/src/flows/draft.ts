import { store } from '../state/storage.ts';

export const TOPICS = ['friends', 'sweetheart', 'family', 'colleagues', 'classmates', 'sport'] as const;
export type Topic = (typeof TOPICS)[number];
export const QUESTION_COUNT = 10;
/** `own`: written by the user (id 0); the API stores it with the tree. */
export interface Question { id: number; body: string; options: string[]; own?: true }
/** The tree being made; saved after every step so a reload resumes at the same question. */
export interface Draft { topic: Topic | null; questions: Question[]; answers: (number | null)[]; index: number; title: string }

const KEY = 'archajon.draft';
export const emptyDraft: Draft = { topic: null, questions: [], answers: [], index: 0, title: '' };

export const withQuestions = (d: Draft, topic: Topic, questions: Question[]): Draft =>
  ({ ...d, topic, questions, answers: questions.map(() => null), index: 0 });
export const answer = (d: Draft, choice: number): Draft =>
  ({ ...d, answers: d.answers.map((a, i) => (i === d.index ? choice : a)) });
/** index === QUESTION_COUNT is the preview step; an unanswered question blocks moving on. */
export const next = (d: Draft): Draft => (d.answers[d.index] == null ? d : { ...d, index: Math.min(d.index + 1, QUESTION_COUNT) });
export const back = (d: Draft): Draft => ({ ...d, index: Math.max(d.index - 1, 0) });
export const isComplete = (d: Draft) => d.questions.length === QUESTION_COUNT && d.answers.length === QUESTION_COUNT && d.answers.every((a) => a != null);
/** Replaces the current question with the user's own, with its correct option already chosen. */
export const withOwn = (d: Draft, q: { body: string; options: string[]; correct: number }): Draft =>
  ({ ...d, questions: d.questions.map((x, i) => (i === d.index ? { id: 0, body: q.body.trim(), options: q.options.map((o) => o.trim()), own: true as const } : x)), answers: d.answers.map((a, i) => (i === d.index ? q.correct : a)) });
/** Mirrors the API: question 5-200 chars, 4 distinct options of 1-100 chars. */
export const ownOk = (body: string, options: string[]) => {
  const b = body.trim(), o = options.map((x) => x.trim());
  return b.length >= 5 && b.length <= 200 && o.length === 4 && o.every((x) => x.length >= 1 && x.length <= 100) && new Set(o.map((x) => x.toLowerCase())).size === 4;
};
export const titleOk = (s: string) => s.trim().length >= 1 && s.trim().length <= 32;

/** The POST /v1/trees body, or null while something is missing. */
export function toRequest(d: Draft) {
  if (!d.topic || !isComplete(d) || !titleOk(d.title)) return null;
  return { title: d.title.trim(), topic: d.topic, questions: d.questions.map((q, i) => (q.own ? { body: q.body, options: q.options, correct: d.answers[i]! } : { questionId: q.id, correct: d.answers[i]! })) };
}

function valid(v: unknown): v is Draft {
  const d = v as Draft;
  return !!d && (d.topic === null || (TOPICS as readonly string[]).includes(d.topic)) && Array.isArray(d.questions) && Array.isArray(d.answers)
    && d.answers.length === d.questions.length && typeof d.title === 'string' && Number.isInteger(d.index) && d.index >= 0 && d.index <= QUESTION_COUNT
    && d.questions.every((q) => typeof q?.id === 'number' && typeof q.body === 'string' && Array.isArray(q.options) && q.options.length === 4)
    && d.answers.every((a) => a === null || (Number.isInteger(a) && a >= 0 && a <= 3));
}
export function loadDraft(): Draft {
  try { const v: unknown = JSON.parse(store.get(KEY) ?? 'null'); return valid(v) ? v : emptyDraft; } catch { return emptyDraft; }
}
export const saveDraft = (d: Draft) => store.set(KEY, JSON.stringify(d));
export const clearDraft = () => store.del(KEY);
