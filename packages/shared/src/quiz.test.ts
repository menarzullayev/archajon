import { describe, expect, it } from 'vitest';
import { highScoreLine, questionsFor, scoreShare } from './quiz.js';

describe('quiz sizes and the high-score line (idea 1)', () => {
  it('70 % rounded up: 7 of 10, 6 of 8', () => {
    expect(highScoreLine(10)).toBe(7);
    expect(highScoreLine(8)).toBe(6);
    expect(highScoreLine(8) - 1).toBe(5); // 5 of 8 = 62.5 % is below the line
  });
  it('quick trees have 8 questions, the rest 10', () => {
    expect(questionsFor('quick')).toBe(8);
    expect(questionsFor('friends')).toBe(10);
  });
  it('8/8 ranks above 9/10', () => expect(scoreShare(8, 8)).toBeGreaterThan(scoreShare(9, 10)));
});
