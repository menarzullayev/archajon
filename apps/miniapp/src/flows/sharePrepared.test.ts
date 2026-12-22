import { beforeEach, describe, expect, it, vi } from 'vitest';

// idea 12: the prepared share is used only where Telegram offers it; otherwise the caller falls back to the chat share
const sdk = vi.hoisted(() => ({ available: false, shared: vi.fn((_id: string) => Promise.resolve()) }));
vi.mock('@telegram-apps/sdk', () => ({
  openInvoice: vi.fn(),
  openTelegramLink: vi.fn(),
  shareStory: Object.assign(vi.fn(), { isAvailable: () => false }),
  shareURL: Object.assign(vi.fn(), { isAvailable: () => false }),
  shareMessage: Object.assign((id: string) => sdk.shared(id), { isAvailable: () => sdk.available }),
}));

import { sharePrepared } from './share.ts';

describe('prepared share (idea 12)', () => {
  beforeEach(() => { sdk.shared.mockClear(); sdk.available = false; });
  it('not offered by the client: false and nothing is shared', () => {
    expect(sharePrepared('prepared-1')).toBe(false);
    expect(sdk.shared).not.toHaveBeenCalled();
  });
  it('offered: the prepared message id goes to Telegram\'s share', () => {
    sdk.available = true;
    expect(sharePrepared('prepared-1')).toBe(true);
    expect(sdk.shared).toHaveBeenCalledWith('prepared-1');
  });
});
