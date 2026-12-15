import { describe, expect, it } from 'vitest';
import { asLevel, nextLevel } from './levels.ts';
import { answer, emptyDraft, ownOk, toRequest, withOwn, withQuestions, type Question } from './draft.ts';

describe('levels', () => {
  it('next level and how many friends are missing, null at the top', () => {
    expect(nextLevel(0)).toEqual({ level: 'silver', need: 3 });
    expect(nextLevel(3)).toEqual({ level: 'gold', need: 7 });
    expect(nextLevel(24)).toEqual({ level: 'diamond', need: 1 });
    expect(nextLevel(25)).toBeNull();
  });
  it('an unknown level from the API falls back to plain', () => { expect(asLevel('gold')).toBe('gold'); expect(asLevel('mythic')).toBe('plain'); });
});

describe('own question', () => {
  const qs: Question[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, body: `Savol ${i + 1}?`, options: ['a', 'b', 'c', 'd'] }));
  it('mirrors the API rules: body 5-200, four distinct non-empty options', () => {
    expect(ownOk('Qaysi rangni yaxshi ko\'raman?', ['qizil', 'ko\'k', 'yashil', 'sariq'])).toBe(true);
    expect(ownOk('Qisqa', ['a', 'b', 'c', 'd'])).toBe(true);
    expect(ownOk('Yoq', ['a', 'b', 'c', 'd'])).toBe(false); // body too short
    expect(ownOk('Savol matni', ['a', 'b', 'c', ''])).toBe(false);
    expect(ownOk('Savol matni', ['a', 'A', 'c', 'd'])).toBe(false); // duplicate ignoring case
    expect(ownOk('x'.repeat(201), ['a', 'b', 'c', 'd'])).toBe(false);
    expect(ownOk('Savol matni', ['a', 'b', 'c', 'd'.repeat(101)])).toBe(false);
  });
  it('replaces the current question and is sent as {body, options, correct}; the others stay ids', () => {
    let d = answer(withQuestions(emptyDraft, 'friends', qs), 0);
    d = { ...d, index: 1 };
    d = withOwn(d, { body: ' Mening savolim? ', options: ['a1', 'b1', 'c1', 'd1'], correct: 2 });
    expect(d.questions[1]).toMatchObject({ id: 0, body: 'Mening savolim?', own: true });
    expect(d.answers[1]).toBe(2);
    const full = { ...d, title: 'Archam', answers: d.answers.map((a) => a ?? 0) };
    const req = toRequest(full)!;
    expect(req.questions[0]).toEqual({ questionId: 1, correct: 0 });
    expect(req.questions[1]).toEqual({ body: 'Mening savolim?', options: ['a1', 'b1', 'c1', 'd1'], correct: 2 });
  });
});
