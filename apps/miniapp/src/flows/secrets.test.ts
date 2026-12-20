import { describe, expect, it } from 'vitest';
import { parseGroupParam } from './secrets.ts';

describe('parseGroupParam', () => {
  it('reads g_<chatId> for a group (negative numbers too: group chats are negative)', () => {
    expect(parseGroupParam('g_-1001234567890')).toBe('-1001234567890');
    expect(parseGroupParam('g_-9000000000002001')).toBe('-9000000000002001');
  });
  it('refuses anything else', () => {
    for (const p of [null, undefined, '', 'g_', 'g_abc', 'g_1.5', 'sir_-1001', 'moslik', 'g_-100 1']) expect(parseGroupParam(p)).toBeNull();
  });
});
