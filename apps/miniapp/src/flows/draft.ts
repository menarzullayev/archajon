import { questionsFor } from '@archajon/shared/quiz';
import { store } from '../state/storage.ts';

/** playful (idea 24): third-person questions about the person, with an emoji per option. Owner decision 25 (2026-12-19): followers, students, neighbours have banks of their own; mixed takes every topic; own: the person writes them. */
/** quick (idea 1): 8 "this or that" questions with two picture options; shown as its own card above the others. */
export const TOPICS = ['quick', 'playful', 'friends', 'sweetheart', 'family', 'colleagues', 'classmates', 'sport', 'followers', 'students', 'neighbours', 'mixed', 'own'] as const;
/** Topics added in this release, with the day they were added (UTC). They get the "Yangi" badge (decision 101). */
export const NEW_TOPICS: Readonly<Partial<Record<Topic, string>>> = { quick: '2026-12-21', playful: '2026-12-21', followers: '2026-12-19', students: '2026-12-19', neighbours: '2026-12-19', mixed: '2026-12-19', own: '2026-12-19' };
const NEW_TOPIC_DAYS = 14;
/** The badge: only to people who joined before the topic was added, and only for 14 days after it. A new user never sees it. */
export function isNewTopic(topic: Topic, joinedMs: number | undefined, nowMs: number): boolean {
  const added = NEW_TOPICS[topic];
  if (!added || joinedMs === undefined) return false;
  const addedMs = Date.parse(`${added}T00:00:00Z`);
  return joinedMs < addedMs && nowMs >= addedMs && nowMs - addedMs < NEW_TOPIC_DAYS * 86_400_000;
}
export type Topic = (typeof TOPICS)[number];
export const QUESTION_COUNT = 10;
/** How many questions the draft's tree has: 8 in quick mode, else 10. */
export const countOf = (d: Pick<Draft, 'topic'>): number => questionsFor(d.topic ?? '');
/** `own`: written by the user (id 0); the API stores it with the tree. */
export interface Question { id: number; body: string; options: string[]; own?: true; emojis?: string[] | null }
/** The tree being made; saved after every step so a reload resumes at the same question. */
/** `fixing`: the current question was opened from the review (every answer listed before the tree is made); moving on returns there. */
/** `pool`: more questions of the topic for "another question" and the bank (owner decisions 26-27); the ten in use are not in it. */
export interface Draft { topic: Topic | null; questions: Question[]; answers: (number | null)[]; index: number; title: string; pool?: Question[]; fixing?: true }

const KEY = 'archajon.draft';
export const emptyDraft: Draft = { topic: null, questions: [], answers: [], index: 0, title: '' };

/** The first ten (eight in quick mode) of `all` are the questions, the rest is the pool. */
export const withQuestions = (d: Draft, topic: Topic, all: Question[]): Draft => {
  const n = questionsFor(topic);
  return { ...d, topic, questions: all.slice(0, n), pool: all.slice(n), answers: all.slice(0, n).map(() => null), index: 0 };
};
/** Puts `q` from the pool in place of the current question (its answer starts over); the replaced bank question goes back to the end of the pool. */
export const replaceCurrent = (d: Draft, q: Question): Draft => {
  const old = d.questions[d.index]!;
  const pool = (d.pool ?? []).filter((x) => x.id !== q.id).concat(old.own ? [] : [old]);
  return { ...d, questions: d.questions.map((x, i) => (i === d.index ? q : x)), answers: d.answers.map((a, i) => (i === d.index ? null : a)), pool };
};
/** "Another question": the next one of the pool, or the draft unchanged when the pool is empty. */
export const shuffleCurrent = (d: Draft): Draft => (d.pool && d.pool.length > 0 ? replaceCurrent(d, d.pool[0]!) : d);
/** The edited current question becomes the person's own (sent as a custom question); the chosen answer stays. */
export const editCurrent = (d: Draft, body: string, options: string[]): Draft =>
  ({ ...d, questions: d.questions.map((x, i) => (i === d.index ? { id: 0, body: body.trim(), options: options.map((o) => o.trim()), own: true as const } : x)) });
export const answer = (d: Draft, choice: number): Draft =>
  ({ ...d, answers: d.answers.map((a, i) => (i === d.index ? choice : a)) });
/** index === countOf(d) is the preview step; an unanswered question blocks moving on. */
export const next = (d: Draft): Draft => (d.answers[d.index] == null ? d : d.fixing ? toReview(d) : { ...d, index: Math.min(d.index + 1, countOf(d)) });
export const back = (d: Draft): Draft => (d.fixing ? toReview(d) : { ...d, index: Math.max(d.index - 1, 0) });
/** Opens question `i` from the review. */
export const fixAnswer = (d: Draft, i: number): Draft => ({ ...d, index: i, fixing: true });
const toReview = ({ fixing: _, ...d }: Draft): Draft => ({ ...d, index: countOf(d) });
/** The ornament an answer hangs on the person's own tree: another answer to the same question hangs another one. */
const ORNAMENTS = ['🔔', '⭐', '🎁', '🍬', '🧸', '🍊', '🎀', '🍪', '🦌', '🍎', '🧦', '🎈'];
export const ornamentOf = (q: Question, question: number, choice: number): string => q.emojis?.[choice] ?? ORNAMENTS[(question + choice * 5) % ORNAMENTS.length]!;
export const isComplete = (d: Draft) => d.questions.length === countOf(d) && d.answers.length === countOf(d) && d.answers.every((a) => a != null);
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
/** idea 49: the questions of a new round (the series has its title and topic) */
export function toRoundRequest(d: Draft) {
  if (!isComplete(d)) return null;
  return { questions: d.questions.map((q, i) => (q.own ? { body: q.body, options: q.options, correct: d.answers[i]! } : { questionId: q.id, correct: d.answers[i]! })) };
}
export function toRequest(d: Draft) {
  if (!d.topic || !isComplete(d) || !titleOk(d.title)) return null;
  return { title: d.title.trim(), topic: d.topic, questions: d.questions.map((q, i) => (q.own ? { body: q.body, options: q.options, correct: d.answers[i]! } : { questionId: q.id, correct: d.answers[i]! })) };
}

const isQuestion = (q: Question): boolean => typeof q?.id === 'number' && typeof q.body === 'string' && Array.isArray(q.options) && (q.options.length === 4 || q.options.length === 2)
  && (q.emojis == null || (Array.isArray(q.emojis) && q.emojis.length === q.options.length && q.emojis.every((e) => typeof e === 'string')));
function valid(v: unknown): v is Draft {
  const d = v as Draft;
  return !!d && (d.topic === null || (TOPICS as readonly string[]).includes(d.topic)) && Array.isArray(d.questions) && Array.isArray(d.answers)
    && d.answers.length === d.questions.length && typeof d.title === 'string' && Number.isInteger(d.index) && d.index >= 0 && d.index <= countOf(d)
    && d.questions.length <= countOf(d) && d.questions.every((q) => q.options.length === (d.topic === 'quick' ? 2 : 4))
    && d.questions.every(isQuestion)
    && d.answers.every((a) => a === null || (Number.isInteger(a) && a >= 0 && a <= 3))
    && (d.pool === undefined || (Array.isArray(d.pool) && d.pool.every(isQuestion)));
}
export function loadDraft(): Draft {
  try { const v: unknown = JSON.parse(store.get(KEY) ?? 'null'); return valid(v) ? v : emptyDraft; } catch { return emptyDraft; }
}
export const saveDraft = (d: Draft) => store.set(KEY, JSON.stringify(d));
export const clearDraft = () => store.del(KEY);
