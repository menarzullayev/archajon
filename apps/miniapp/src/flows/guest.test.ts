import { describe, expect, it } from 'vitest';
import { claimErrorKey, parseGuestParam } from './guest.ts';

describe('guest deep link (idea 31)', () => {
  const token = 'A'.repeat(59);
  it('reads p_<59 characters> and rejects everything else', () => {
    expect(parseGuestParam(`p_${token}`)).toBe(token);
    for (const bad of [null, undefined, '', 'p_', `p_${'A'.repeat(58)}`, `p_${token}x`, `g_${token}`, `p_${token}/..`, `p_${token.slice(0, 58)}+`]) {
      expect(parseGuestParam(bad)).toBeNull();
    }
  });
});
describe('claim errors (idea 31)', () => {
  it('each refusal has its own text; an unknown code is the generic one', () => {
    expect(claimErrorKey('ALREADY_GUESSED')).toBe('guestAlready');
    expect(claimErrorKey('GUEST_TOKEN_USED')).toBe('guestUsed');
    expect(claimErrorKey('GUEST_TOKEN_INVALID')).toBe('guestInvalid');
    expect(claimErrorKey('TREE_CLOSED')).toBe('guestClosed');
    expect(claimErrorKey('OWN_TREE')).toBe('guestOwn');
    expect(claimErrorKey('SOMETHING_ELSE')).toBe('guestError');
  });
});
