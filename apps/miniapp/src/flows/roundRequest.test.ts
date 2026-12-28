import { describe, expect, it } from 'vitest';
import { emptyDraft, toRoundRequest, type Draft } from './draft.ts';

// idea 49: a new round's request carries the questions only (the series has the title and the topic)
const q = (i: number) => ({ id: 100 + i, body: `Savol ${i + 1} qanday?`, options: ['a', 'b', 'c', 'd'], emojis: null, own: false });
const full = (): Draft => ({ ...emptyDraft, topic: 'friends', questions: Array.from({ length: 10 }, (_, i) => q(i)) as Draft['questions'], answers: Array.from({ length: 10 }, () => 1), index: 10, title: '' });

describe('round request (idea 49)', () => {
  it('a complete draft becomes the questions: built-in ones by id with the correct option, no title', () => {
    const r = toRoundRequest(full());
    expect(r).not.toBeNull();
    expect(r).toEqual({ questions: Array.from({ length: 10 }, (_, i) => ({ questionId: 100 + i, correct: 1 })) });
    expect(r).not.toHaveProperty('title');
  });
  it('an incomplete draft gives no request', () => {
    const d = full();
    expect(toRoundRequest({ ...d, answers: d.answers.slice(0, 9) })).toBeNull();
  });
});
