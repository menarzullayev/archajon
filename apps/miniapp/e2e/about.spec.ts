import { expect, test } from '@playwright/test';
import { SCREENS, chooseLook } from './screens.ts';

// decision 88: Ilova haqida shows the logo, the brand line, the build's version, Yordam, the legal pages and the news channel; inner screens have Back.
test.describe('Ilova haqida', () => {
  test.beforeEach(async ({ page }) => { await chooseLook(page, 'dark', 'uz'); });

  test('logo, brand line, build version and the links', async ({ page }) => {
    await SCREENS.find((s) => s.name === 'about')!.open(page);
    await expect(page.locator('[data-name="about.logo"] svg')).toBeVisible();
    await expect(page.locator('[data-name="about.version"]')).toHaveText(/^Versiya \S+$/);
    await expect(page.getByText("Archajon — Yangi yil o'yini. Do'stlaring seni qanchalik yaxshi biladi?")).toBeVisible();
    await expect(page.locator('[data-name="legal.privacy-link"]')).toBeVisible();
    await expect(page.locator('[data-name="legal.terms-link"]')).toBeVisible();
  });

  test('Yordam opens the help screen', async ({ page }) => {
    await SCREENS.find((s) => s.name === 'about')!.open(page);
    await page.locator('[data-name="about.help-row"]').click();
    await expect(page.getByRole('heading', { name: 'Yordam' })).toBeVisible();
  });

  test('Yangiliklar kanali opens t.me/archajon_news in a new tab (plain browser)', async ({ page }) => {
    await SCREENS.find((s) => s.name === 'about')!.open(page);
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('[data-name="about.news-row"]').click()]);
    expect(popup.url()).toBe('https://t.me/archajon_news');
  });
});
