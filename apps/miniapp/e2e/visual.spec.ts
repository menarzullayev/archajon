import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SCREENS, SHEETS, chooseLook } from './screens.ts';

// Visual regression (Playwright screenshots, motion frozen by reducedMotion) + axe accessibility on every key screen,
// in dark and light, Uzbek and Russian (Russian is the long-text stress test). Baselines: e2e/visual.spec.ts-snapshots/.
// Update after an intended design change: pnpm --filter @archajon/miniapp e2e -- visual --update-snapshots
test.use({ reducedMotion: 'reduce' });

const LOOKS = [['dark', 'uz'], ['light', 'uz'], ['dark', 'ru'], ['light', 'ru']] as const;

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}
/** Elements that stick out of the viewport horizontally (long ru/en text must wrap or truncate, never scroll sideways). */
const overflowing = (page: Page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  return [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > w + 1 || r.left < -1) && !e.closest('svg') && !e.closest('.truncate') && !e.closest('[aria-hidden=true]'); }).map((e) => `${e.tagName}.${(e as HTMLElement).className}`.slice(0, 80));
});

for (const [theme, lang] of LOOKS) {
  test.describe(`${theme}-${lang}`, () => {
    for (const screen of SCREENS.filter((s) => !s.freshLang || lang === 'uz')) {
      test(screen.name, async ({ page }) => {
        await chooseLook(page, theme, lang, !screen.freshLang);
        await screen.open(page);
        await settle(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await overflowing(page)).toEqual([]);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
        await expect(page).toHaveScreenshot(`${screen.name}-${theme}-${lang}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
      });
    }
  });
}

test.describe('320 px wide phone, Russian', () => {
  test.use({ viewport: { width: 320, height: 640 } });
  // the densest screens: long Russian text must wrap or truncate, never scroll sideways
  for (const name of ['home-tree', 'board', 'store', 'create-question', 'guess-name', 'consent', 'profile', 'letters', 'ai-hub', 'wallet', 'tree-settings']) {
    test(name, async ({ page }) => {
      await chooseLook(page, 'dark', 'ru');
      await SCREENS.find((s) => s.name === name)!.open(page);
      await settle(page);
      expect(await overflowing(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }
});

// The two bottom sheets (Radix Dialog): axe + snapshot while open, dark and light.
for (const theme of ['dark', 'light'] as const) {
  test(`sheets: language and bauble detail (${theme})`, async ({ page }) => {
    await chooseLook(page, theme, 'uz');
    await SCREENS.find((s) => s.name === 'home-tree')!.open(page);
    await page.getByRole('button', { name: /Александра-Константиновна/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await settle(page);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    await expect(page).toHaveScreenshot(`sheet-bauble-${theme}-uz.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: /^Til: UZ$/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await settle(page);
    const axe2 = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe2.violations.map((v) => v.id)).toEqual([]);
    await expect(page).toHaveScreenshot(`sheet-language-${theme}-uz.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
    await page.getByRole('radio', { name: 'Русский' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  });
}

// The sheets of the later screens (purchase 44, share 19, own question 16, delete confirmation 23): axe + snapshot, dark/light, uz/ru.
for (const [theme, lang] of LOOKS) {
  for (const sheet of SHEETS) {
    test(`sheet ${sheet.name} (${theme}-${lang})`, async ({ page }) => {
      await chooseLook(page, theme, lang);
      await sheet.open(page);
      await settle(page);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(axe.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      await expect(page).toHaveScreenshot(`sheet-${sheet.name}-${theme}-${lang}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
    });
  }
}
