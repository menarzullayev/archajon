import { describe, expect, it } from 'vitest';
import { greetingLink } from './share.ts';

describe('greeting tile (idea 15)', () => {
  it('opens the greeting entry of the Mini App; nothing without a bot name', () => {
    expect(greetingLink('archajon_game')).toBe('https://t.me/archajon_game?startapp=letters');
    expect(greetingLink('')).toBeNull();
  });
});
