import { expect, test } from '@playwright/test';
import { AUTH, TREE, TREE_ID, bank, launchHash, mockApi, onboarded } from './harness.ts';

// Idea 43: "Archalarim": the list, the switch, and the topic picker that knows which topics already have a tree.
const SECOND = TREE_ID.replace('1111', '2222');
test('home -> Archalarim -> another tree becomes current; a topic with a tree cannot be picked again', async ({ page }) => {
  await onboarded(page);
  let current = TREE_ID;
  const row = (id: string, topic: string, title: string) => ({ id, title, topic, level: 'plain', visibility: 'link', guessCount: 2, createdAt: '2026-12-20T09:00:00Z', current: current === id });
  const seen = await mockApi(page, {
    ...AUTH, 'GET /v1/questions': { json: { questions: bank } },
    'GET /v1/trees/me': () => ({ json: { ...TREE, id: current, title: current === SECOND ? 'Oilam archasi' : TREE.title } }),
    'GET /v1/me/trees': () => ({ json: { trees: [row(TREE_ID, 'friends', TREE.title), row(SECOND, 'family', 'Oilam archasi'), row(SECOND.replace('2222', '3333'), 'quick', 'Tezkor archam')] } }),
    'PUT /v1/me/current-tree': () => { current = SECOND; return { json: { id: SECOND } }; },
  });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Archalarim' }).click();
  await expect(page.locator('[data-name="my-trees.item-button"]')).toHaveCount(3);
  // idea 1: a quick tree shows its bolt and the topic name "Tezkor", never a missing picture
  const quickRow = page.locator('[data-name="my-trees.item-button"]').filter({ hasText: 'Tezkor archam' });
  await expect(quickRow.locator('[data-name="my-trees.item-quick-icon"]')).toBeVisible();
  await expect(quickRow).toContainText('Tezkor ·');
  await expect(quickRow.locator('img')).toHaveCount(0);
  await expect(page.locator('[data-name="my-trees.item-button"][aria-current=true]')).toContainText(TREE.title);
  await page.getByRole('button', { name: /Oilam archasi/ }).click();
  await expect(page.getByRole('heading', { name: 'Oilam archasi' })).toBeVisible();
  expect(seen.posts.find((p) => p.path === '/v1/me/current-tree')!.body).toEqual({ treeId: SECOND });
  await page.getByRole('button', { name: 'Archalarim' }).click();
  await page.getByRole('button', { name: 'Yangi archa yasash' }).click();
  const topics = page.getByTestId('topic-list').locator('button');
  await expect(page.locator('[data-name="create.topic-taken-badge"]')).toHaveCount(2);
  await expect(page.getByTestId('topic-quick')).toBeDisabled();   // the quick tree exists: its card carries "Bor"
  await expect(page.locator('[data-name="create.quick-taken-badge"]')).toHaveText('Bor');
  await expect(topics.nth(1)).toBeDisabled();   // friends
  await expect(topics.nth(3)).toBeDisabled();   // family
  await expect(topics.first()).toBeEnabled();   // playful is still free
});
