import { expect, test } from '@playwright/test';
import { AUTH, launchHash, mockApi, onboarded } from './harness.ts';
import { chooseLook } from './screens.ts';

// Idea 5: the first opening. `?opening=1` shows it on demand (e2e builds otherwise skip every splash).
const API = (players: number | null) => ({ ...AUTH, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/stats': { json: { players, days: 13 } }, 'GET /v1/feed/recent': { json: { events: [] } }, 'GET /v1/trees/me': { status: 404, json: { error: 'NOT_FOUND' } } });
const film = '[data-name="opening.screen"]';

test('the film: "this is you", the people around, one tree; it ends on the home screen and shows no number while the real one is small', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await onboarded(page); await mockApi(page, API(null));
  await page.goto(`/?opening=1${launchHash()}`);
  await expect(page.getByText('Bitta chiroq. Bu — sen.')).toBeVisible();
  await expect(page.getByText('Birga — bitta katta archa.')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('[data-name="opening.number"]')).toHaveCount(0);
  await expect(page.getByTestId('night-home')).toBeVisible({ timeout: 8000 });
  await expect(page.locator(film)).toHaveCount(0);
});

test('a real number above the threshold is counted up to exactly that number; the film can be skipped', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the still picture shows the end state at once
  await onboarded(page); await mockApi(page, API(12480));
  await page.goto(`/?opening=1${launchHash()}`);
  await expect(page.locator('[data-name="opening.number"]')).toHaveText(/^12\s480$/);
  await page.getByRole('button', { name: "O'tkazib yuborish" }).click();
  await expect(page.getByTestId('night-home')).toBeVisible();
});

for (const lang of ['uz', 'ru', 'ar'] as const) test(`the texts and the skip button fit a small phone, ${lang}`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  await chooseLook(page, 'dark', lang); await onboarded(page); await mockApi(page, API(1_234_567));
  await page.goto(`/?opening=1${launchHash()}`);
  await expect(page.locator('[data-name="opening.number"]')).toBeVisible();
  for (const name of ['skip-button', 'number', 'caption']) {
    const el = page.locator(`[data-name="opening.${name}"]`); const b = (await el.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(320); expect(b.y + b.height).toBeLessThanOrEqual(568);
    expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  }
});
