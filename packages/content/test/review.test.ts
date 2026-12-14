import { describe, expect, it } from 'vitest';
import { LANGS, type Question } from '../src/schema.ts';
import { loadQuestions } from '../src/seed.ts';
import { reviewLang, similarity } from '../src/review.ts';

const q = (id: string, body: string, options = ['a1', 'b2', 'c3', 'd4'], topic: Question['topic'] = 'friends'): Question => ({ id, topic, body, options });

describe('review-report checks (negative cases)', () => {
  it('similarity is 1 for equal text ignoring case/punctuation and low for different text', () => {
    expect(similarity('Do you cycle?', 'do you CYCLE')).toBe(1);
    expect(similarity('Do you cycle?', 'Where is the station')).toBeLessThan(0.5);
  });
  it('flags near-duplicates', () => {
    const f = reviewLang('en', [q('friends-en-001', 'Your friend is an hour late. You...'), q('friends-en-002', 'Your friend is an hour late, you...')]);
    expect(f.some((x) => x.kind === 'near-duplicate')).toBe(true);
  });
  it('flags options equal after normalisation and identical option sets', () => {
    const f = reviewLang('en', [q('friends-en-001', 'First unique body here', ['Yes!', 'yes', 'No', 'Maybe']), q('friends-en-002', 'Second other text', ['A', 'B', 'C', 'D']), q('friends-en-003', 'Third something', ['d', 'c', 'b', 'a'])]);
    expect(f.filter((x) => x.kind === 'option-duplicate' && x.severity === 'error')).toHaveLength(1);
    expect(f.filter((x) => x.kind === 'option-duplicate' && x.severity === 'warn')).toHaveLength(1);
  });
  it('flags uz script mix', () => {
    const f = reviewLang('uz', [q('friends-uz-001', "Do'st привет", ['a', 'b', 'c', 'd']), q('friends-uz-002', 'Soʻz bor', ['a', 'b', 'c', 'd']), q('friends-uz-003', 'Göl bor', ['a', 'b', 'c', 'd'])]);
    expect(f.filter((x) => x.kind === 'uz-script')).toHaveLength(3);
  });
  it('flags topics below the minimum', () => {
    expect(reviewLang('ru', [q('friends-ru-001', 'Один вопрос тут')]).some((x) => x.kind === 'topic-balance')).toBe(true);
  });
});

describe.each(LANGS)('real bank %s', (lang) => {
  it('has no error-level review findings', () => {
    expect(reviewLang(lang, loadQuestions(lang)).filter((f) => f.severity === 'error')).toEqual([]);
  });
});
