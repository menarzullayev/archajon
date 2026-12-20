import { describe, expect, it } from 'vitest';
import { nextPosition, parseCompatParam } from './compat.ts';

describe('parseCompatParam', () => {
  it('reads moslik_<uuid> and lowercases it', () => {
    expect(parseCompatParam('moslik_0F0E0D0C-0B0A-4908-8706-050403020100')).toBe('0f0e0d0c-0b0a-4908-8706-050403020100');
  });
  it('refuses anything else: other links, a missing id, a bad uuid', () => {
    for (const p of [null, undefined, '', 'tree_0f0e0d0c-0b0a-4908-8706-050403020100', 'moslik_', 'moslik_not-a-uuid', 'moslik_0f0e0d0c-0b0a-4908-8706-050403020100x']) {
      expect(parseCompatParam(p)).toBeNull();
    }
  });
});

describe('nextPosition', () => {
  it('asks the first unanswered question, and null when all ten are in', () => {
    expect(nextPosition([])).toBe(1);
    expect(nextPosition([{ position: 1 }, { position: 2 }, { position: 4 }])).toBe(3);
    expect(nextPosition(Array.from({ length: 10 }, (_, i) => ({ position: i + 1 })))).toBeNull();
  });
});
