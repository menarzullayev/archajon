// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { answer, back, clearDraft, editCurrent, emptyDraft, isComplete, loadDraft, next, replaceCurrent, saveDraft, shuffleCurrent, titleOk, toRequest, withQuestions, type Draft, type Question, QUESTION_COUNT, fixAnswer, ornamentOf } from './draft.ts';

const qs: Question[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, body: `Savol ${i + 1}?`, options: ['a', 'b', 'c', 'd'] }));
beforeEach(() => localStorage.clear());

describe('create-tree draft', () => {
  it('cannot move past a question that has no answer, then walks forward and back', () => {
    let d = withQuestions(emptyDraft, 'friends', qs);
    expect(next(d).index).toBe(0);
    d = next(answer(d, 2));
    expect(d).toMatchObject({ index: 1, answers: [2, ...Array(9).fill(null)] });
    expect(back(d).index).toBe(0);
    expect(back(back(d)).index).toBe(0);
  });
  it('is complete only with 10 answers; toRequest needs topic, answers and a 1-32 char title', () => {
    let d = withQuestions(emptyDraft, 'family', qs);
    for (let i = 0; i < 10; i++) d = next(answer(d, i % 4));
    expect(d.index).toBe(10);
    expect(isComplete(d)).toBe(true);
    expect(toRequest(d)).toBeNull(); // no title yet
    expect(toRequest({ ...d, title: 'x'.repeat(33) })).toBeNull();
    expect(toRequest({ ...d, title: '  Archam  ' })).toEqual({ title: 'Archam', topic: 'family', questions: qs.map((q, i) => ({ questionId: q.id, correct: i % 4 })) });
    expect(toRequest({ ...d, answers: [...d.answers.slice(0, 9), null] })).toBeNull();
    expect(titleOk('   ')).toBe(false);
  });
  it('resumes from storage after a reload and clears on demand', () => {
    const d = next(answer(withQuestions(emptyDraft, 'sport', qs), 1));
    saveDraft(d);
    expect(loadDraft()).toEqual(d);
    clearDraft();
    expect(loadDraft()).toEqual(emptyDraft);
  });
  it.each([
    ['not json', '{'],
    ['unknown topic', JSON.stringify({ ...emptyDraft, topic: 'pets' })],
    ['answer out of range', JSON.stringify({ ...withQuestions(emptyDraft, 'friends', qs), answers: [7, ...Array(9).fill(null)] })],
    ['option count', JSON.stringify({ ...emptyDraft, topic: 'friends', questions: [{ id: 1, body: 'x', options: ['a'] }], answers: [null] })],
  ])('ignores a damaged saved draft (%s)', (_n, raw) => {
    localStorage.setItem('archajon.draft', raw);
    expect(loadDraft()).toEqual(emptyDraft);
  });
});

describe('question step: pool, another question, edit (owner decisions 25-27)', () => {
  const bank = (n: number): Question[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, body: `Savol ${i + 1}?`, options: ['a', 'b', 'c', 'd'] }));
  it('the first ten are the questions, the rest is the pool', () => {
    const d = withQuestions(emptyDraft, 'mixed', bank(14));
    expect(d.questions.map((q) => q.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(d.pool!.map((q) => q.id)).toEqual([11, 12, 13, 14]);
  });
  it('"another question" takes the next of the pool, resets that answer only, and puts the old question back at the end', () => {
    let d = withQuestions(emptyDraft, 'friends', bank(12));
    d = answer(d, 2); d = next(d); d = answer(d, 1);
    d = shuffleCurrent(d);
    expect(d.questions[1]!.id).toBe(11);
    expect(d.answers.slice(0, 2)).toEqual([2, null]);
    expect(d.pool!.map((q) => q.id)).toEqual([12, 2]);
    expect(shuffleCurrent({ ...d, pool: [] })).toEqual({ ...d, pool: [] });
  });
  it('a pick from the bank replaces the current question and leaves the pool without it', () => {
    let d = withQuestions(emptyDraft, 'friends', bank(13));
    d = replaceCurrent(d, d.pool![2]!);
    expect(d.questions[0]!.id).toBe(13);
    expect(d.pool!.map((q) => q.id)).toEqual([11, 12, 1]);
  });
  it('an edited question becomes the person\'s own (sent as a custom question) and keeps the chosen answer', () => {
    let d = withQuestions(emptyDraft, 'friends', bank(10));
    d = answer(d, 3);
    d = editCurrent(d, '  Sevimli taoming?  ', [' Osh', 'Somsa ', 'Manti', "Lag'mon"]);
    expect(d.questions[0]).toEqual({ id: 0, body: 'Sevimli taoming?', options: ['Osh', 'Somsa', 'Manti', "Lag'mon"], own: true });
    expect(d.answers[0]).toBe(3);
    for (let i = 0; i < 10; i++) { d = { ...d, index: i }; d = answer(d, 0); }
    expect(toRequest({ ...d, title: 'Archam' })!.questions[0]).toEqual({ body: 'Sevimli taoming?', options: ['Osh', 'Somsa', 'Manti', "Lag'mon"], correct: 0 });
  });
  it('a saved draft with a broken pool is not resumed', () => {
    saveDraft({ ...withQuestions(emptyDraft, 'friends', bank(10)), pool: [{ id: 'x' } as never] });
    expect(loadDraft()).toEqual(emptyDraft);
  });
});

describe('the review before the tree is made', () => {
  const done = (): Draft => ({ ...withQuestions(emptyDraft, 'friends', Array.from({ length: 11 }, (_, i) => ({ id: i + 1, body: `Q${i + 1}?`, options: ['a', 'b', 'c', 'd'] }))), answers: Array(QUESTION_COUNT).fill(1), index: QUESTION_COUNT });
  it('an answer opened from the review returns to the review, from "next" and from "back"', () => {
    const open = fixAnswer(done(), 3);
    expect(open).toMatchObject({ index: 3, fixing: true });
    const changed = next(answer(open, 2));
    expect(changed.index).toBe(QUESTION_COUNT);
    expect(changed.fixing).toBeUndefined();
    expect(changed.answers[3]).toBe(2);
    expect(back(open).index).toBe(QUESTION_COUNT);
    expect(back(done()).index).toBe(QUESTION_COUNT - 1);
  });
  it('a question replaced there has no answer: "next" waits for one, "back" shows the review and the tree cannot be made', () => {
    const swapped = shuffleCurrent(fixAnswer(done(), 3));
    expect(next(swapped)).toBe(swapped);
    expect(toRequest({ ...back(swapped), title: 'x' })).toBeNull();
  });
  it('a playful question hangs the emoji of the answer; a draft with broken emojis is not resumed', () => {
    const q = { id: 1, body: 'Anvar?', options: ['a', 'b', 'c', 'd'], emojis: ['🍎', '🍊', '🍋', '🍇'] };
    expect(ornamentOf(q, 0, 2)).toBe('🍋');
    saveDraft({ ...done(), questions: done().questions.map(() => q) });
    expect(loadDraft().questions[0]!.emojis).toEqual(q.emojis);
    saveDraft({ ...done(), questions: done().questions.map(() => ({ ...q, emojis: ['🍎'] })) });
    expect(loadDraft()).toEqual(emptyDraft);
  });
  it('another answer hangs another ornament', () => {
    for (let q = 0; q < QUESTION_COUNT; q++) expect(new Set([0, 1, 2, 3].map((a) => ornamentOf(done().questions[q]!, q, a))).size).toBe(4);
  });
});


describe('quick mode (idea 1)', () => {
  const quick: Question[] = Array.from({ length: 12 }, (_, i) => ({ id: 500 + i, body: `Tez ${i + 1}?`, options: ['Choy', 'Kofe'], emojis: ['🍵', '☕'] }));
  const filled = () => { let d = withQuestions(emptyDraft, 'quick', quick); for (let i = 0; i < 8; i++) d = next(answer(d, i % 2)); return d; };
  it('takes 8 questions and keeps the rest for swapping; the 8th answer opens the review', () => {
    const d = withQuestions(emptyDraft, 'quick', quick);
    expect(d.questions).toHaveLength(8);
    expect(d.pool).toHaveLength(4);
    const f = filled();
    expect(f.index).toBe(8);
    expect(isComplete(f)).toBe(true);
    expect(toRequest({ ...f, title: 'Tez' })).toMatchObject({ topic: 'quick', questions: quick.slice(0, 8).map((q, i) => ({ questionId: q.id, correct: i % 2 })) });
  });
  it('a reload resumes a quick draft; negative: a quick draft with four-option questions or 10 questions is dropped', () => {
    saveDraft(filled());
    expect(loadDraft().topic).toBe('quick');
    saveDraft({ ...withQuestions(emptyDraft, 'friends', qs), topic: 'quick' });
    expect(loadDraft()).toEqual(emptyDraft);
  });
});
