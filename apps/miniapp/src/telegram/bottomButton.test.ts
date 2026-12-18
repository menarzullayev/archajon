import { beforeEach, describe, expect, it } from 'vitest';
import { nativeButtonAvailable, nativeButtonChosen, setNativeButtonChosen } from './bottomButton.ts';

beforeEach(() => localStorage.clear());

describe('Telegram bottom button choice (Settings)', () => {
  it('is off until the person turns it on, and off again', () => {
    expect(nativeButtonChosen()).toBe(false);
    setNativeButtonChosen(true);
    expect(nativeButtonChosen()).toBe(true);
    setNativeButtonChosen(false);
    expect(nativeButtonChosen()).toBe(false);
  });
  it('is not available outside Telegram, so the screen keeps its own button', () => {
    expect(nativeButtonAvailable()).toBe(false);
  });
});
