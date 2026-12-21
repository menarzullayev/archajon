import { describe, expect, it } from 'vitest';
import { startParamOf } from './index.ts';

describe('launch parameter (both Telegram sources)', () => {
  it('reads start_param from initData (main-app links)', () => {
    expect(startParamOf(new URLSearchParams('user=1&start_param=tree_x'), '')).toBe('tree_x');
  });
  it('falls back to ?startapp= of the page (web_app buttons), when initData has none', () => {
    expect(startParamOf(new URLSearchParams('user=1&start_param='), '?startapp=p_abc')).toBe('p_abc');
    expect(startParamOf(null, '?startapp=g_-100')).toBe('g_-100');
  });
  it('prefers initData when both are present, and is null when neither is', () => {
    expect(startParamOf(new URLSearchParams('start_param=a'), '?startapp=b')).toBe('a');
    expect(startParamOf(new URLSearchParams('user=1'), '')).toBeNull();
    expect(startParamOf(null, '')).toBeNull();
  });
});
