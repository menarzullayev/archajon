import { expect, test } from '@playwright/test';
import { AUTH, TREE, launchHash, mockApi, onboarded } from './harness.ts';

// decision 93: Profil > Til opens Sozlamalar already scrolled to the language list (it is far down the page at the top).
const ME = { id: 7, firstName: 'Anvar', username: 'anvar', region: 'samarqand', languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true };

test('Profil Til opens Sozlamalar scrolled to the language list', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/me': { json: ME }, 'GET /v1/trees/me': { json: TREE } });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('tree').waitFor();
  await page.locator('nav a').nth(4).click();
  await page.locator('[data-name="profile.language-row"]').click();
  await page.locator('#settings-language').waitFor();
  await expect.poll(async () => page.locator('#settings-language').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(150);
});
