import { expect, test } from '@playwright/test';
import { AUTH, TREE, TREE_ID, launchHash, mockApi, onboarded } from './harness.ts';
import { chooseLook } from './screens.ts';

// Owner decision 33: the tree owner sees the tier moment once when their tree has crossed a decoration tier since the last visit.
const OWNED = { ...AUTH, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/stats': { json: { players: 12480, days: 13 } } };
const friends = (n: number) => Array.from({ length: n }, (_, i) => ({ displayName: `Do'st ${i + 1}`, score: 10 - (i % 11), slot: i }));
const SEEN_KEY = `archajon.tierSeen.${TREE_ID}`;

test('owner tree with 16 friends and lastSeen 5: the "15 do\'st" card shows once, closing and reloading does not show it again', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await page.addInitScript((key) => { if (!localStorage.getItem(key)) localStorage.setItem(key, '5'); }, SEEN_KEY);
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: { ...TREE, guessCount: 16, ornaments: friends(16) } } });
  await page.goto(`/${launchHash()}`);
  const card = page.getByTestId('tier-moment');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('tier-number')).toHaveText('15');
  await expect(page.getByTestId('tier-text')).toContainText("15 do'st");
  await expect(page.getByRole('button', { name: /Story/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('tier-moment-card.png') });
  await page.getByRole('button', { name: 'Yopish' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('tree-ribbon')).toHaveText('Sen (Anvar)');
  await expect(page.getByTestId('tier-moment')).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), SEEN_KEY)).toBe('15');
});
