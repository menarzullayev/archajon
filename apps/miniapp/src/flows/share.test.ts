// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const mk = <T extends (...a: never[]) => unknown>(f: T) => Object.assign(vi.fn(f), { isAvailable: vi.fn(() => true) });
  return { shareURL: mk((_u: string, _t?: string) => undefined), shareStory: mk((_m: string, _o?: unknown) => undefined), openInvoice: mk(async (_l: string, _t: string) => 'paid') };
});
vi.mock('@telegram-apps/sdk', () => sdk);
vi.mock('../config.ts', () => ({ BOT_USERNAME: 'archajon_bot', STORY_MEDIA_URL: 'https://cdn.test/s.png' }));
const { canShareStory, copyText, payInvoice, shareToChat, shareToStory, treeLink } = await import('./share.ts');

beforeEach(() => { for (const f of Object.values(sdk)) { f.mockClear(); f.isAvailable.mockReturnValue(true); } });

describe('share', () => {
  it('builds the same t.me startapp link the bot uses, or none without a bot name', () => {
    expect(treeLink('abc')).toBe('https://t.me/archajon_bot?startapp=tree_abc');
    expect(treeLink('abc', '')).toBeNull();
  });
  it('uses Telegram share and story when the client has them, else reports unavailable', () => {
    expect(shareToChat('L', 'T')).toBe('shared');
    expect(sdk.shareURL).toHaveBeenCalledWith('L', 'T');
    expect(canShareStory()).toBe(true);
    expect(shareToStory('L', 'T')).toBe('shared');
    expect(sdk.shareStory).toHaveBeenCalledWith('https://cdn.test/s.png', { text: 'T', widgetLink: { url: 'L' } });
    sdk.shareURL.isAvailable.mockReturnValue(false); sdk.shareStory.isAvailable.mockReturnValue(false);
    expect(shareToChat('L', 'T')).toBe('unavailable');
    expect(shareToStory('L', 'T')).toBe('unavailable');
  });
  it('copyText reports false when the clipboard is blocked', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true });
    expect(await copyText('x')).toBe(false);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    expect(await copyText('x')).toBe(true);
  });
});

describe('payInvoice (openInvoice from the SDK)', () => {
  it.each(['paid', 'cancelled', 'pending'] as const)('passes %s through', async (s) => {
    sdk.openInvoice.mockResolvedValueOnce(s);
    expect(await payInvoice('https://t.me/$abc')).toBe(s);
    expect(sdk.openInvoice).toHaveBeenCalledWith('https://t.me/$abc', 'url');
  });
  it('maps "failed", unknown status, a throw and an unsupported client to failed', async () => {
    sdk.openInvoice.mockResolvedValueOnce('failed');
    expect(await payInvoice('l')).toBe('failed');
    sdk.openInvoice.mockResolvedValueOnce('weird');
    expect(await payInvoice('l')).toBe('failed');
    sdk.openInvoice.mockRejectedValueOnce(new Error('x'));
    expect(await payInvoice('l')).toBe('failed');
    sdk.openInvoice.isAvailable.mockReturnValue(false);
    expect(await payInvoice('l')).toBe('failed');
    expect(sdk.openInvoice).toHaveBeenCalledTimes(3);
  });
});
