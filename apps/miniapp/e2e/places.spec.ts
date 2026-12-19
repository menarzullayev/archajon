import { expect, test, type Page } from '@playwright/test';
import { AUTH, TREE, launchHash, mockApi, onboarded } from './harness.ts';
import { chooseLook } from './screens.ts';

// Owner decisions 11-17 (2026-12-19): the owner's name on a gold ribbon under the star, 15 glass "?" places that grow to 25 and 40,
// the best guesser highest, a tap on a place explains it (first screen) or opens sharing (own tree).
const OWNED = { ...AUTH, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/stats': { json: { players: 12480, days: 13 } } };
const friends = (n: number) => Array.from({ length: n }, (_, i) => ({ displayName: `Do'st ${i + 1}`, score: 10 - (i % 11), slot: i }));
const glowOn = async (page: Page) => (await page.getByTestId('tree').first().getAttribute('data-glow')) === '1';
/** The places show once the star has lit (after the intro) and while they face the camera. */
const shownPlaces = (page: Page) => page.locator('.orn-place:not(.hidden)');
/** A real tap lands on the place: nothing of the page covers its centre (dispatchEvent alone would not prove that). */
const tappable = (page: Page) => page.locator('.orn-place:not(.hidden)').first().evaluate((el) => {
  const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el;
});

test('first screen: the ribbon under the star says "Sen (name)", 0 / 15, a tap on a "?" explains it and flashes the button', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { status: 404, json: { error: 'NOT_FOUND' } } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('night-home')).toBeVisible();
  await expect(page.getByTestId('tree-ribbon')).toHaveText('Sen (Anvar)');
  await expect(page.getByTestId('places-count')).toHaveText("0 / 15 do'st", { timeout: 15_000 });
  test.skip(!(await glowOn(page)), 'the glass places live in the 3D scene (no WebGL2 here)');
  await expect(page.locator('.orn-place')).toHaveCount(15);
  await expect(shownPlaces(page).first()).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: test.info().outputPath('first-screen.png') });
  expect(await tappable(page)).toBe(true);
  await shownPlaces(page).first().dispatchEvent('click');   // the tree keeps turning, so the place never stands still for a normal click
  await expect(page.getByRole('status')).toContainText("Bu joy — do'stingniki");
  await expect(page.locator('.cta-flash')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('first-screen-hint.png') });
});

test('own tree: friends hang by score, the count grows 15 -> 25, a tap on a "?" opens sharing', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: { ...TREE, guessCount: 16, ornaments: friends(16) } } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('tree-ribbon')).toHaveText('Sen (Anvar)');
  await expect(page.getByTestId('places-count')).toHaveText("16 / 25 do'st");
  test.skip(!(await glowOn(page)), 'the glass places live in the 3D scene (no WebGL2 here)');
  await expect(page.locator('.orn-place')).toHaveCount(25 - 16);
  await expect(page.locator('.orn-label')).toHaveCount(16);
  await expect(shownPlaces(page).first()).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: test.info().outputPath('own-tree.png') });
  expect(await tappable(page)).toBe(true);
  await shownPlaces(page).first().dispatchEvent('click');   // the tree keeps turning, so the place never stands still for a normal click
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a full tree: 40 friends dress it completely and the count says so', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: { ...TREE, guessCount: 43, ornaments: friends(43) } } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('places-count')).toHaveText("43 do'st — archa to'liq bezandi!");
  test.skip(!(await glowOn(page)), 'the baubles live in the 3D scene (no WebGL2 here)');
  await expect(page.locator('.orn-place')).toHaveCount(0);
  await expect(page.locator('.orn-label')).toHaveCount(40);
});
