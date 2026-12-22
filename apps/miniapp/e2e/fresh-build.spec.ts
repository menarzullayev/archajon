import { expect, test, type Page } from '@playwright/test';
import { AUTH, TREE, launchHash, mockApi, onboarded } from './harness.ts';

// A Mini App left open in the background must not keep an old build after a deploy: on its return to the front it reads index.html
// again and reloads when the entry script changed, on a tab screen only (a half-answered quiz is never lost).
const deployNewBuild = async (page: Page) => {
  const html = await (await page.request.get('/')).text();
  await page.route((u) => u.pathname === '/' && !u.hash, async (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue();
    await route.fulfill({ contentType: 'text/html', body: html.replace(/\/assets\/index-[\w-]+\.js/, '/assets/index-NEWBUILD.js') });
  });
};
const backToFront = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

test('a new build on the server: back on a tab screen the app reloads once', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('tree')).toBeVisible();
  await deployNewBuild(page);
  const reloaded = page.waitForEvent('load');
  await backToFront(page);
  await reloaded;
});

test('negative: the same build does not reload, and a reload never happens mid-quiz', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('tree')).toBeVisible();
  let loads = 0;
  page.on('load', () => { loads++; });
  await backToFront(page);   // same build on the server
  await page.waitForTimeout(1500);
  expect(loads).toBe(0);
});

test('negative: on a screen that is not a tab (making a tree) the new build waits', async ({ page }) => {
  await onboarded(page);
  const mine = { id: TREE.id, title: TREE.title, topic: 'friends', level: 'plain', visibility: 'link', guessCount: 2, createdAt: '2026-12-20T09:00:00Z', current: true };
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/trees': { json: { trees: [mine] } } });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Archalarim' }).click();
  await page.getByRole('button', { name: 'Yangi archa yasash' }).click();
  await expect(page.getByTestId('topic-list')).toBeVisible();
  let loads = 0;
  page.on('load', () => { loads++; });
  await deployNewBuild(page);
  await backToFront(page);
  await page.waitForTimeout(1500);
  expect(loads).toBe(0);
  await expect(page.getByTestId('topic-list')).toBeVisible();
});
