/** Questions on a classic tree. */
export const QUESTIONS_PER_TREE = 10;
/** Quick mode (idea 1): a tree of "this or that" questions with two picture options. */
export const QUICK_TOPIC = 'quick';
export const QUICK_QUESTIONS = 8;
export const QUICK_OPTIONS = 2;
export const questionsFor = (topic: string): number => (topic === QUICK_TOPIC ? QUICK_QUESTIONS : QUESTIONS_PER_TREE);
export const optionsFor = (topic: string): number => (topic === QUICK_TOPIC ? QUICK_OPTIONS : 4);
/** A guess is a high score from 70 % of the questions, rounded up: 7 of 10, 6 of 8. Mirrors core.high_score_line (migration 0104). */
export const highScoreLine = (questions: number): number => Math.ceil(0.7 * questions - 1e-9);
/** Scores of trees with different question counts compare by fraction, so 8/8 is not ranked below 9/10. */
export const scoreShare = (score: number, questions: number): number => (questions > 0 ? score / questions : 0);
