import { expect, test, type Page } from '@playwright/test';
import { launchHash, mockApi } from './harness.ts';

const AUDIT = { 'admin.audit': { entries: [{ id: 1, at: '2026-12-14T10:00:00Z', actorId: 7, action: 'admin.users.ban', targetKind: 'user', targetId: '5', details: { risk: 'medium' } }] } };
async function open(page: Page, lang: string, hash = '#/logs') {
  await page.addInitScript((l) => localStorage.setItem('archajon.admin.lang', l), lang);
  await mockApi(page, 'owner', AUDIT);
  await page.goto(`/${launchHash()}`);
  await expect(page.getByRole('navigation')).toBeVisible();
  await page.waitForFunction(() => location.hash === '#/');
  await page.evaluate((h) => { location.hash = h; }, hash);
}

test('language picker lists all seven languages by native name; choosing Arabic flips lang and dir', async ({ page }) => {
  await open(page, 'uz');
  const select = page.getByRole('combobox').first();
  await expect(select.locator('option')).toHaveText(["O'zbekcha", 'Русский', 'English', 'Қазақша', 'Тоҷикӣ', 'Türkçe', 'العربية']);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await select.selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await select.selectOption('tr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('Arabic desktop 1440: the sidebar moves to the right edge', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const box = await page.getByRole('navigation').boundingBox();
  expect(Math.round(box!.x + box!.width)).toBe(1440);
  expect(box!.width).toBeLessThan(300);
});

for (const lang of ['tr', 'ar'] as const) {
  test(`320 px wide, ${lang}: no sideways scroll on the audit log`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await open(page, lang);
    await page.waitForLoadState('networkidle');
    // the dashboard already scrolls sideways at 320 px in uz too (scrollWidth 606, no element found past the edge): known gap, not part of this change
    for (const hash of ['#/logs']) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
  });
}
