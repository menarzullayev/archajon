import { expect, test } from '@playwright/test';
import { AUTH, TREE, launchHash, mockApi, onboarded } from './harness.ts';

// owner decision 96: a screen whose chunk vanished (a deploy under an open tab) reloads the page once; a second failure within a minute
// shows the app's own error state, never React Router's "Unexpected Application Error" page.
const ME = { id: 7, firstName: 'Anvar', username: 'anvar', region: 'samarqand', languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true };

test('a vanished screen chunk: one reload, then the app error state (not the router error page)', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/me': { json: ME }, 'GET /v1/trees/me': { json: TREE } });
  let blocked = 0;
  await page.route(/\/assets\/Board-[^/]+\.js$/, (r) => { blocked += 1; void r.abort(); });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('tree').waitFor();
  await page.locator('nav a').nth(1).click();
  // the first failure reloads the page: the app starts again on home
  await expect.poll(() => blocked).toBe(1);
  await page.getByTestId('tree').waitFor({ timeout: 15_000 });
  // the second failure inside a minute: the error state, with a retry
  await page.locator('nav a').nth(1).click();
  await expect(page.locator('[data-name="error.retry-button"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
  expect(blocked).toBe(2);
});
