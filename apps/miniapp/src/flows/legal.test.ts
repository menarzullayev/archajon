// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ openLink: Object.assign(vi.fn(), { isAvailable: vi.fn() }) }));
vi.mock('@telegram-apps/sdk', () => sdk);
const { legalUrl, openLegal } = await import('./legal.ts');

beforeEach(() => { sdk.openLink.mockReset(); sdk.openLink.isAvailable.mockReset(); });
afterEach(() => vi.restoreAllMocks());

describe('legal links', () => {
  it('are absolute URLs of the published page in the language, on the API origin', () => {
    expect(legalUrl('privacy', 'ru')).toBe(`${window.location.origin}/privacy/ru`);
    expect(legalUrl('terms', 'ar')).toBe(`${window.location.origin}/terms/ar`);
  });
  it('open with Telegram openLink when it is available', () => {
    const win = vi.spyOn(window, 'open').mockReturnValue(null);
    sdk.openLink.isAvailable.mockReturnValue(true);
    openLegal('terms', 'kk');
    expect(sdk.openLink).toHaveBeenCalledWith(`${window.location.origin}/terms/kk`);
    expect(win).not.toHaveBeenCalled();
  });
  it('fall back to a new tab in a plain browser, or when openLink throws', () => {
    const win = vi.spyOn(window, 'open').mockReturnValue(null);
    sdk.openLink.isAvailable.mockReturnValue(false);
    openLegal('privacy', 'tr');
    sdk.openLink.isAvailable.mockImplementation(() => { throw new Error('not in Telegram'); });
    openLegal('privacy', 'tg');
    expect(win.mock.calls.map((c) => c[0])).toEqual([`${window.location.origin}/privacy/tr`, `${window.location.origin}/privacy/tg`]);
    expect(sdk.openLink).not.toHaveBeenCalled();
  });
});
