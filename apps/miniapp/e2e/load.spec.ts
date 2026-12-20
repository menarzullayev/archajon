import { expect, test } from '@playwright/test';
import { SCREENS, chooseLook } from './screens.ts';

// decision 88: the home UI never waits for the 3D scene; the glowing tree loads after the first paint.
test('home renders before the 3D chunks resolve', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  // the glow chunks never arrive in this test
  await page.route(/\/assets\/(glowScene|sceneKit)-[^/]+\.js$/, () => {});
  await SCREENS.find((s) => s.name === 'home-tree')!.open(page);
  await expect(page.locator('[data-name="shell.tab-bar"]')).toBeVisible();
  await expect(page.getByTestId('tree')).toBeVisible();
});
