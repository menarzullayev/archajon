import { expect, test } from '@playwright/test';
import { AUTH, launchHash, mockApi, onboarded } from './harness.ts';

// Owner decision 45: the splash's real animation path. Other specs set __ARCHAJON_E2E__ so the splash opens /home as soon as
// boot is done; forcing ?splash=3 turns the concept animation back on to prove the rotation still plays with motion.
test.use({ reducedMotion: 'no-preference' });

test('forced ?splash=3 plays the real concept animation before opening /home', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, {
    ...AUTH,
    'GET /v1/me/balance': { json: { balance: 15 } },
    'GET /v1/stats': { json: { players: 12480, days: 13 } },
    'GET /v1/feed/recent': { json: { events: [] } },
    'GET /v1/trees/me': { status: 404, json: { error: 'NOT_FOUND' } },
  });
  await page.goto(`/?splash=3${launchHash()}`);
  await expect(page.locator('.sp-stage')).toBeVisible();
  await expect(page.getByTestId('night-home')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.sp-stage')).toHaveCount(0);
});
