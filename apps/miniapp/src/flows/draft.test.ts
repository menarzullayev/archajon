// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { answer, back, clearDraft, emptyDraft, isComplete, loadDraft, next, saveDraft, titleOk, toRequest, withQuestions, type Question } from './draft.ts';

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
