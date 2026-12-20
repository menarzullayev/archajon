import { expect, test, type Locator, type Page } from '@playwright/test';
import { SCREENS, chooseLook } from './screens.ts';

// decision 85: Arabic mirrors the whole Mini App. Positions are read from the page: in a right-to-left flex row the first child sits on the right.
// The 3D tree canvas is not mirrored and is not checked here.
test.use({ reducedMotion: 'reduce' });

const screen = (name: string) => SCREENS.find((s) => s.name === name)!;
const centerX = async (loc: Locator) => { const b = await loc.boundingBox(); if (!b) throw new Error('no box'); return b.x + b.width / 2; };

test.describe('Arabic is a full right-to-left app', () => {
  test.beforeEach(async ({ page }) => { await chooseLook(page, 'dark', 'ar'); });

  test('settings: root direction, language rows and theme segments mirror', async ({ page }) => {
    await screen('settings').open(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('[data-name="settings.language-list"]')).toHaveAttribute('dir', 'rtl');
    // the checked language: the flag leads (right), the check mark sits on the left
    const row = page.locator('[data-name="settings.language-ar"]');
    expect(await centerX(row.locator(':scope > *').first())).toBeGreaterThan(await centerX(row.locator(':scope > *').last()));
    // the theme segments (dark first in the DOM): the first segment sits on the right
    const seg = page.locator('[data-name="settings.theme-toggle"] [role="radio"]');
    expect(await seg.count()).toBe(2);
    expect(await centerX(seg.first())).toBeGreaterThan(await centerX(seg.last()));
    await expect(page).toHaveScreenshot('rtl-settings-ar.png', { fullPage: true, maxDiffPixelRatio: 0.02 });
  });

  test('board: the tab bar and the period segments mirror', async ({ page }) => {
    await screen('board').open(page);
    await expect(page.locator('[data-name="board.periods"]')).toHaveAttribute('dir', 'rtl');
    // the tab bar (the board is a tab): the first tab is on the right
    expect(await centerX(page.locator('nav a').first())).toBeGreaterThan(await centerX(page.locator('nav a').last()));
    const periods = page.locator('[data-name="board.periods"] [role="radio"]');
    expect(await periods.count()).toBeGreaterThan(1);
    expect(await centerX(periods.first())).toBeGreaterThan(await centerX(periods.last()));
    await expect(page).toHaveScreenshot('rtl-board-ar.png', { fullPage: true, maxDiffPixelRatio: 0.02 });
  });

  test('region: the country rows mirror (flag on the right)', async ({ page }) => {
    await screen('region').open(page);
    await expect(page.locator('[data-name="region.country-uz"]')).toBeVisible();
    const row = page.locator('[data-name="region.country-uz"]');
    // the leading badge is the first child: on the right in Arabic, the picked-mark (last child) on the left
    expect(await centerX(row.locator(':scope > *').first())).toBeGreaterThan(await centerX(row.locator(':scope > *').last()));
    await expect(page).toHaveScreenshot('rtl-region-ar.png', { fullPage: true, maxDiffPixelRatio: 0.02 });
  });
});
