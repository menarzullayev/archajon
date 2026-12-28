import { describe, expect, it } from 'vitest';
import { COMPAT_CATEGORIES, COMPAT_QUESTION_COUNT, LANGS, compatItem, compatScale, compatScore, compatShareText, compatUi } from '@archajon/shared';

const same = Array(10).fill(1);

describe('compatScore', () => {
  it('identical sheets score 100 and every question is "same"', () => {
    expect(compatScore(same, same)).toMatchObject({ score: 100, labels: Array(10).fill('same') });
  });
  it('opposite poles on every question score 0 and every question is "apart"', () => {
    expect(compatScore(Array(10).fill(0), Array(10).fill(3))).toMatchObject({ score: 0, labels: Array(10).fill('apart') });
  });
  it('next door (one step) is "close" and worth 2 of 3 points', () => {
    const r = compatScore(Array(10).fill(1), Array(10).fill(2));
    expect(r.labels).toEqual(Array(10).fill('close'));
    expect(r.score).toBe(67);                       // 20 of 30 points
  });
  it('one question two steps apart costs only that question', () => {
    const b = [...same]; b[0] = 3;                 // 1 vs 3: two steps apart on question 1
    const r = compatScore(same, b);
    expect(r.labels[0]).toBe('apart');
    expect(r.labels.slice(1).every((l) => l === 'same')).toBe(true);
    expect(r.score).toBe(93);                       // 28 of 30 points
  });
  it('is symmetric: swapping the two people gives the same score and labels', () => {
    const a = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1];
    const b = [3, 1, 0, 2, 1, 1, 2, 0, 3, 0];
    expect(compatScore(a, b)).toEqual(compatScore(b, a));
  });
  it('idea 48: four categories cover the ten questions once each; each is its own share of the 3/2/1/0 points', () => {
    expect(Object.values(COMPAT_CATEGORIES).flat().sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(compatScore(same, same).categories).toEqual([{ key: 'rhythm', score: 100 }, { key: 'talk', score: 100 }, { key: 'home', score: 100 }, { key: 'choices', score: 100 }]);
    const r = compatScore([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 3, 0, 0, 0, 0]);
    expect(r.categories).toEqual([{ key: 'rhythm', score: 100 }, { key: 'talk', score: 100 }, { key: 'home', score: 100 }, { key: 'choices', score: 50 }]);   // 3 of 6 points
    expect(r.score).toBe(90);
  });
  it('every language names the four categories and their heading', () => {
    for (const l of LANGS) { const ui = compatUi(l); for (const k of ['byCategory', 'catRhythm', 'catTalk', 'catHome', 'catChoices'] as const) expect(ui[k], `${l}.${k}`).toBeTruthy(); }
  });
  it('refuses a sheet that is not exactly ten answers', () => {
    expect(() => compatScore([1, 2], same)).toThrow(RangeError);
    expect(() => compatScore(same, Array(11).fill(0))).toThrow(RangeError);
    expect(COMPAT_QUESTION_COUNT).toBe(10);
  });
});

describe('compat copy', () => {
  it('every language has ten questions with two poles each, and two scale words', () => {
    for (const lang of LANGS) {
      for (let p = 1; p <= 10; p++) {
        const item = compatItem(lang, p);
        expect(item.title.length).toBeGreaterThan(3);
        expect(item.a.length).toBeGreaterThan(1);
        expect(item.b.length).toBeGreaterThan(1);
      }
      const [definitely, rather] = compatScale(lang);
      expect(definitely).not.toBe('');
      expect(rather).not.toBe('');
    }
  });
  it('an unknown language falls back to Uzbek, the product default', () => {
    expect(compatItem('xx' as never, 1)).toEqual(compatItem('uz', 1));
  });
  it('positions outside 1..10 are refused', () => {
    expect(() => compatItem('en', 0)).toThrow(RangeError);
    expect(() => compatItem('en', 11)).toThrow(RangeError);
  });
  it('the share text carries the score and the count of same answers in every language', () => {
    for (const lang of LANGS) {
      const text = compatShareText(lang, 80, 7);
      expect(text).toContain('80');
      expect(text).toContain('7/10');
    }
  });
});
