import { expect, test } from '@playwright/test';
import { AUTH, TREE_ID, launchHash, mockApi, onboarded } from './harness.ts';
import { MORE_SCREENS, SCREENS, chooseLook } from './screens.ts';

// Idea 45: wherever a Mini App text puts a suffix on a person's name, the name is in its own colour (.name-mark), so "narzullayev.me-ning" reads right.
const screen = (name: string) => [...SCREENS, ...MORE_SCREENS].find((s) => s.name === name)!;

test('the letter title ("{name}dan") marks the author', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await screen('letter-view').open(page);
  await expect(page.locator('h1 .name-mark').first()).toBeVisible();
});

test('the gift box hint marks the tree owner', async ({ page }) => {
  await chooseLook(page, 'dark', 'tg');
  await screen('guess-gift-box').open(page);
  await expect(page.locator('[data-name="guess-gift-box.hint"] .name-mark')).toHaveCount(1);
});

test('the invited banner\'s button ("Avval {name}ni top") marks the inviter', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, {
    ...AUTH, 'GET /v1/trees/me': { status: 404, json: { error: 'NOT_FOUND' } },
    'GET /v1/me': { json: { id: 7, firstName: 'Anvar', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false, draftAnswered: null, invitedBy: { name: 'narzullayev.me', treeId: TREE_ID }, hidePhoto: false, look: {} } },
  });
  await page.goto(`/${launchHash()}`);
  const open = page.getByTestId('invited-open');
  await expect(open.locator('.name-mark')).toHaveText('narzullayev.me');
  await expect(open).toContainText("narzullayev.me-ni top");
});
