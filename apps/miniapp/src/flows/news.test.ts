// @vitest-environment jsdom
// decision 88: the About page's news row opens t.me/archajon_news in Telegram; a plain browser opens a new tab.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ available: true, open: vi.fn() }));
vi.mock('@telegram-apps/sdk', () => ({
  openTelegramLink: Object.assign((url: string) => sdk.open(url), { isAvailable: () => sdk.available }),
}));

const { NEWS_CHANNEL_URL, openNewsChannel } = await import('./news.ts');

beforeEach(() => { sdk.available = true; sdk.open.mockClear(); vi.restoreAllMocks(); });

describe('openNewsChannel', () => {
  it('the channel is the Archajon news channel', () => {
    expect(NEWS_CHANNEL_URL).toBe('https://t.me/archajon_news');
  });

  it('inside Telegram it goes through openTelegramLink', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    openNewsChannel();
    expect(sdk.open).toHaveBeenCalledWith('https://t.me/archajon_news');
    expect(open).not.toHaveBeenCalled();
  });

  it('in a plain browser it opens a new tab', () => {
    sdk.available = false;
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    openNewsChannel();
    expect(open).toHaveBeenCalledWith('https://t.me/archajon_news', '_blank', 'noopener');
  });
});
