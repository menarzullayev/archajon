import { expect, test } from '@playwright/test';
import { AUTH, launchHash, mockApi, onboarded } from './harness.ts';
import { chooseLook } from './screens.ts';

/** The app opens on its first screen; the tabs are reached from there, as a person does. */
async function openTab(page: import('@playwright/test').Page, tab: 'letters' | 'store' | 'profile') {
  await page.goto(`/${launchHash()}`);
  await page.locator('[data-name="shell.tab-bar"]').waitFor();
  await page.locator(`[data-name="shell.tab-${tab}"]`).click();
  await page.locator(`[data-name="${tab}.screen"]`).waitFor();
}

// decision 84 (2026-12-20): the tabs for a person without a tree (Maktublar), the Ballar packs as the bot shows them, the Profil region row.
const NO_TREE = { status: 404, json: { error: 'NOT_FOUND' } };

test('Maktublar without a tree: a kind no-tree state (not an error), two ways to write, the buttons above the tab bar', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me/letters': NO_TREE, 'GET /v1/letters/sent': NO_TREE });
  await openTab(page, 'letters');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Maktublar');
  await expect(page.locator('[data-name="letters.no-tree"]')).toBeVisible();
  await expect(page.getByText("Archangni yarat — do'stlaring senga anonim maktub qoldiradi, ular yangi yil yarim tunida ochiladi.")).toBeVisible();   // decision 97: the merged hint
  await expect(page.getByText('NOT_FOUND')).toHaveCount(0);
  await expect(page.getByText('Topilmadi')).toHaveCount(0);
  await expect(page.getByText('Nimadir xato ketdi')).toHaveCount(0);
  const create = page.getByRole('button', { name: 'Archamni yasash' });
  const link = page.getByRole('button', { name: 'Havola orqali maktub yozish' });
  await expect(create).toBeVisible();
  await expect(link).toBeVisible();
  // the last button is never under the tab bar (the main column has room for it)
  const tabBar = await page.locator('[data-name="shell.tab-bar"]').boundingBox();
  const linkBox = await link.boundingBox();
  expect(tabBar && linkBox && linkBox.y + linkBox.height <= tabBar.y).toBe(true);
});

test('Maktublar with a server error: a human line and a retry under the screen title, no code, nothing cut off', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me/letters': { status: 500, json: { error: 'INTERNAL' } } });
  await openTab(page, 'letters');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Maktublar');
  await expect(page.getByText("Maktublarni yuklab bo'lmadi. Qayta urinib ko'r.")).toBeVisible();
  await expect(page.getByText('INTERNAL')).toHaveCount(0);
  await expect(page.getByText('Nimadir xato ketdi')).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Qayta urinish' });
  await expect(retry).toBeVisible();
  const tabBar = await page.locator('[data-name="shell.tab-bar"]').boundingBox();
  const box = await retry.boundingBox();
  expect(tabBar && box && box.y + box.height <= tabBar.y).toBe(true);
});

test('Ballar: each pack shows its saving per point (the 5-point pack none), the biggest saving is "🔥 Eng tejamkor", prices read "19 ⭐"', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/me/balance': { json: { balance: 15 } } });
  await openTab(page, 'store');
  const packs = page.getByTestId('store.packs').or(page.locator('[data-name="store.packs"]'));
  await expect(packs.locator('[data-name="store.pack-saving"]')).toHaveText(['−8%', '−14%', '−18%', '−23%']);
  await expect(page.locator('[data-name="store.pack-best-badge"]')).toHaveText('🔥 Eng tejamkor');
  await expect(page.getByText('Mashhur')).toHaveCount(0);
  await expect(page.locator('[data-name="store.pack-buy-button"]').filter({ hasText: '19 ⭐' })).toHaveCount(1);
});

test('Profil: the region row says "Tanla" when no region is chosen', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/me': { json: { id: 7, firstName: 'Anvar', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false, invitedBy: null, hidePhoto: false, look: {} } }, 'GET /v1/me/balance': { json: { balance: 15 } } });
  await openTab(page, 'profile');
  await expect(page.locator('[data-name="profile.region-row"]')).toContainText('Tanla');
});
