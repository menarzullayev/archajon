// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/index.tsx';
import { TierMoment } from './TierMoment.tsx';

const share = vi.hoisted(() => ({
  treeLink: vi.fn((id: string) => `https://t.me/archajon_test_bot?startapp=tree_${id}`),
  shareToStory: vi.fn(() => 'shared' as const),
  saveImage: vi.fn(async () => 'downloaded' as const),
}));
vi.mock('../../flows/share.ts', () => share);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('archajon.lang', 'uz');
  Object.values(share).forEach((f) => f.mockClear());
});
afterEach(() => cleanup());

const show = (tier: 5 | 15 | 25 | 40, onClose = vi.fn()) => {
  render(<I18nProvider><TierMoment tier={tier} treeId="tree-1" ownerName="Anvar" title="Anvarning archasi" onClose={onClose} /></I18nProvider>);
  return onClose;
};

describe('tier moment card (owner decision 33)', () => {
  it('shows the big number and the right line for each tier', () => {
    const expected: Record<number, string> = {
      5: "5 do'st! Archang chiroqlar bilan yondi ✨",
      15: "15 do'st! Archang qor bilan qoplandi ❄️",
      25: "25 do'st! Archang yulduzi porladi ⭐",
      40: "40 do'st! Archang to'liq bezandi 🎄✨",
    };
    for (const tier of [5, 15, 25, 40] as const) {
      show(tier);
      expect(screen.getByTestId('tier-number').textContent).toBe(String(tier));
      expect(screen.getByTestId('tier-text').textContent).toBe(expected[tier]!);
      cleanup();
    }
  });

  it('the Story button calls the existing share function with the tree link and the tier line', () => {
    show(15);
    fireEvent.click(screen.getByRole('button', { name: /Story/ }));
    expect(share.shareToStory).toHaveBeenCalledTimes(1);
    expect(share.shareToStory).toHaveBeenCalledWith('https://t.me/archajon_test_bot?startapp=tree_tree-1', "15 do'st! Archang qor bilan qoplandi ❄️");
  });

  it('the Close button dismisses the card', () => {
    const onClose = show(5);
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
