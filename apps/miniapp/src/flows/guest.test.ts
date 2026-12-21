import { describe, expect, it } from 'vitest';
import { parseGuestParam } from './guest.ts';

describe('guest deep link (idea 31)', () => {
  const token = 'A'.repeat(59);
  it('reads p_<59 characters> and rejects everything else', () => {
    expect(parseGuestParam(`p_${token}`)).toBe(token);
    for (const bad of [null, undefined, '', 'p_', `p_${'A'.repeat(58)}`, `p_${token}x`, `g_${token}`, `p_${token}/..`, `p_${token.slice(0, 58)}+`]) {
      expect(parseGuestParam(bad)).toBeNull();
    }
  });
});
