// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { applyTextSize, readTextSize, setTextSize, TEXT_SIZE_KEY } from './textSize.ts';

afterEach(() => { localStorage.clear(); delete document.documentElement.dataset.textSize; });

describe('idea 53: text size', () => {
  it('normal by default: nothing stored, no attribute on <html>', () => {
    expect(readTextSize()).toBe('normal');
    applyTextSize();
    expect(document.documentElement.dataset.textSize).toBeUndefined();
  });
  it('large is stored and applied at once; normal clears both', () => {
    setTextSize('large');
    expect(localStorage.getItem(TEXT_SIZE_KEY)).toBe('large');
    expect(document.documentElement.dataset.textSize).toBe('large');
    setTextSize('normal');
    expect(localStorage.getItem(TEXT_SIZE_KEY)).toBeNull();
    expect(document.documentElement.dataset.textSize).toBeUndefined();
  });
  it('negative: an unknown stored value is normal', () => {
    expect(readTextSize('huge')).toBe('normal');
    expect(readTextSize(null)).toBe('normal');
  });
});
