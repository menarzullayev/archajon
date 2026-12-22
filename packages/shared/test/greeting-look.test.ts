// The greeting look (ARCHA.64 look step, PR 1): three looks from the tree presets, the default for old greetings, labels in seven languages.
import { describe, expect, it } from 'vitest';
import { DEFAULT_GREETING_LOOK, GREETING_LOOKS, LANGS, isGreetingLook, t } from '../src/index.js';

describe('greeting look', () => {
  it('three looks, night by default; anything else is refused', () => {
    expect([...GREETING_LOOKS]).toEqual(['night', 'real', 'aurora']);
    expect(DEFAULT_GREETING_LOOK).toBe('night');
    expect(isGreetingLook('real')).toBe(true);
    expect(isGreetingLook('uzbekistan')).toBe(false);
    expect(isGreetingLook(undefined)).toBe(false);
  });
  it.each(LANGS)('%s: the question and the three labels are real texts, the labels differ', (l) => {
    expect(t(l, 'grLookAsk').trim().length).toBeGreaterThan(3);
    const labels = GREETING_LOOKS.map((x) => t(l, `grLook_${x}`));
    for (const x of labels) expect(x.trim().length).toBeGreaterThan(2);
    expect(new Set(labels).size).toBe(3);
  });
});
