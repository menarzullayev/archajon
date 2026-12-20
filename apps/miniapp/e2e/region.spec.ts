import { expect, test } from '@playwright/test';
import { AUTH, TREE, launchHash, mockApi, onboarded } from './harness.ts';

// decision 86: pick a region -> Tayyor saves it -> back on Profil. Tayyor waits for a region in Uzbekistan.
const ME_NO_REGION = { id: 7, firstName: 'Anvar', username: 'anvar', region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true };

test('region: Tayyor waits for a region, saves the pick and returns to Profil', async ({ page }) => {
  await onboarded(page);
  const seen = await mockApi(page, {
    ...AUTH,
    'GET /v1/me': { json: ME_NO_REGION },
    'GET /v1/trees/me': { json: TREE },
    'PUT /v1/me': { json: { region: 'samarqand', languageCode: 'uz', timezone: 'Asia/Tashkent' } },
  });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('tree').waitFor();
  await page.locator('nav a').nth(4).click();
  await page.locator('[data-name="profile.region-row"]').click();
  await page.locator('[data-name="region.screen"]').waitFor();

  const done = page.locator('[data-name="region.done-button"]');
  await expect(done).toBeDisabled();
  await page.locator('[data-name="region.region-samarqand"]').click();
  await expect(done).toBeEnabled();
  await done.click();

  // back on the Profil tab: the region page is gone and the profile rows are shown
  await expect(page.locator('[data-name="region.screen"]')).toHaveCount(0);
  await expect(page.locator('[data-name="profile.region-row"]')).toBeVisible();
  expect(seen.posts.filter((p) => p.path === '/v1/me').map((p) => p.body)).toEqual([{ region: 'samarqand' }]);
});
