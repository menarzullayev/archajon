import { describe, expect, it } from 'vitest';
import { assertBotUsername } from '../build-guard.ts';

describe('production build guard (VITE_BOT_USERNAME)', () => {
  it('fails a production build without the bot username', () => {
    expect(() => assertBotUsername('production', {})).toThrow(/VITE_BOT_USERNAME/);
    expect(() => assertBotUsername('production', { VITE_BOT_USERNAME: '' })).toThrow(/VITE_BOT_USERNAME/);
    expect(() => assertBotUsername('production', { VITE_BOT_USERNAME: '   ' })).toThrow(/VITE_BOT_USERNAME/);
  });

  it('refuses a value that is not a Telegram username (with @ or spaces)', () => {
    expect(() => assertBotUsername('production', { VITE_BOT_USERNAME: '@archajon_game' })).toThrow();
    expect(() => assertBotUsername('production', { VITE_BOT_USERNAME: 'arch ajon' })).toThrow();
    expect(() => assertBotUsername('production', { VITE_BOT_USERNAME: 'ab' })).toThrow();
  });

  it('passes a production build with the username', () => {
    expect(() => assertBotUsername('production', { VITE_BOT_USERNAME: 'archajon_game' })).not.toThrow();
  });

  it('does not block dev or test builds', () => {
    expect(() => assertBotUsername('development', {})).not.toThrow();
    expect(() => assertBotUsername('test', {})).not.toThrow();
  });
});
