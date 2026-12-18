import { expect, test } from '@playwright/test';
import { SCREENS, chooseLook } from './screens.ts';

const result = SCREENS.find((s) => s.name === 'guess-result')!;

test.describe('motion on', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('result screen: confetti flies, the page slides in and the tree builds up (glowing scene, or the flat tree growing in)', async ({ page }) => {
    await chooseLook(page, 'dark', 'uz');
    await result.open(page);
    expect(await page.locator('.confetti-piece').first().evaluate((e) => getComputedStyle(e).animationName)).toBe('confetti-burst');
    expect(await page.locator('.page-in').first().evaluate((e) => getComputedStyle(e).animationName)).toBe('page-in');
    // with WebGL2 the tree is the glowing particle scene (2026-12-19), else the flat tree grows in and its baubles hang
    if ((await page.getByTestId('tree').first().getAttribute('data-glow')) === '1') {
      await expect(page.locator('.glow-host canvas').first()).toBeVisible();
    } else {
      expect(await page.locator('.grow-in').first().evaluate((e) => getComputedStyle(e).animationName)).toBe('grow-in');
      expect(await page.locator('.bauble-hang').first().evaluate((e) => getComputedStyle(e).animationName)).toBe('bauble-hang');
    }
  });
});

test.describe('prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('every animation is off and the decorative confetti is not rendered', async ({ page }) => {
    await chooseLook(page, 'dark', 'uz');
    await result.open(page);
    const names = await page.evaluate(() => [...document.querySelectorAll('.grow-in, .page-in, .bauble-hang, .star-breathe, .confetti-piece')].map((e) => getComputedStyle(e).animationName));
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names)).toEqual(new Set(['none']));
    expect(await page.locator('.confetti-piece').first().evaluate((e) => getComputedStyle(e).display)).toBe('none');
  });
});
