import { describe, expect, it } from 'vitest';
import { cardLink } from './share.ts';

describe('video tile (idea 23)', () => {
  it('opens the bot\'s card / video flow; nothing without a bot name', () => {
    expect(cardLink('archajon_game')).toBe('https://t.me/archajon_game?start=card');
    expect(cardLink('')).toBeNull();
  });
});
