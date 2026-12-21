import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SCREENS, SHEETS, chooseLook } from './screens.ts';

// Visual regression (Playwright screenshots, motion frozen by reducedMotion) + axe accessibility on every key screen,
// in dark and light, Uzbek, Russian (the long-text stress test), Turkish and Arabic (right to left: dir/lang on the root, mirrored layout). Baselines: e2e/visual.spec.ts-snapshots/.
// Update after an intended design change: pnpm --filter @archajon/miniapp e2e -- visual --update-snapshots
test.use({ reducedMotion: 'reduce' });

const LOOKS = [['dark', 'uz'], ['light', 'uz'], ['dark', 'ru'], ['light', 'ru'], ['dark', 'tr'], ['light', 'tr'], ['dark', 'ar'], ['light', 'ar']] as const;

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}
/** Elements that stick out of the viewport horizontally (long ru/en text must wrap or truncate, never scroll sideways).
 *  Cards inside a deliberate horizontal scroller (workshop) are clipped by it, so they are not a sideways scroll of the page. */
const overflowing = (page: Page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  const inScroller = (e: Element) => {
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };
  return [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > w + 1 || r.left < -1) && !e.closest('svg') && !e.closest('.truncate') && !e.closest('[aria-hidden=true]') && !inScroller(e); }).map((e) => `${e.tagName}.${(e as HTMLElement).className}`.slice(0, 80));
});

for (const [theme, lang] of LOOKS) {
  test.describe(`${theme}-${lang}`, () => {
    // idea 46: a tree scene in the light look is the daylight scene (the dark look keeps the night); its light run is in Uzbek and Arabic (right to left), CI speed
    for (const screen of SCREENS.filter((s) => (!s.freshLang || lang === 'uz') && !(s.night && theme === 'light' && lang !== 'uz' && lang !== 'ar'))) {
      test(screen.name, async ({ page }) => {
        await chooseLook(page, theme, lang, !screen.freshLang);
        await screen.open(page);
        await settle(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        if (screen.night) await expect(page.locator('html')).toHaveAttribute('data-daylight', theme === 'light' ? 'day' : 'night');
        if (!screen.freshLang) { await expect(page.locator('html')).toHaveAttribute('lang', lang); await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr'); }
        expect(await overflowing(page)).toEqual([]);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
        await expect(page).toHaveScreenshot(`${screen.name}-${theme}-${lang}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
      });
    }
  });
}

for (const lang of ['ru', 'tr', 'ar'] as const) test.describe(`320 px wide phone, ${lang}`, () => {
  test.use({ viewport: { width: 320, height: 640 } });
  // the densest screens: long Russian text must wrap or truncate, never scroll sideways
  for (const name of ['home-tree', 'board', 'store', 'create-question', 'create-topics', 'guess-name', 'consent', 'gate-sheet', 'profile', 'letters', 'ai-hub', 'wallet', 'transactions', 'tree-settings', 'share-sheet', 'tasks', 'workshop']) {
    test(name, async ({ page }) => {
      await chooseLook(page, 'dark', lang);
      await SCREENS.find((s) => s.name === name)!.open(page);
      await settle(page);
      expect(await overflowing(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }
});

// The two W5 sheets (guess delete confirm, AI report) must not scroll sideways at 320 px, also in the long-text and right-to-left looks.
for (const lang of ['ru', 'tr', 'ar'] as const) test.describe(`320 px sheets, ${lang}`, () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const name of ['guess-delete', 'ai-report']) test(name, async ({ page }) => {
    await chooseLook(page, 'dark', lang);
    await SHEETS.find((x) => x.name === name)!.open(page);
    await settle(page);
    expect(await overflowing(page)).toEqual([]);
  });
});

// Real-phone finding: "Maktublar" was cut to "Maktub…". No tab label may be clipped or wrapped in any of the seven languages at 320 px.
for (const lang of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) test(`tab bar labels fit at 320 px, ${lang}`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await chooseLook(page, 'dark', lang);
  await SCREENS.find((s) => s.name === 'home-tree')!.open(page);
  await settle(page);
  const labels = await page.locator('[data-nav-label]').evaluateAll((els) => els.map((e) => ({ text: e.textContent, clipped: e.scrollWidth > e.clientWidth, lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)) })));
  expect(labels).toHaveLength(5);
  expect(labels.filter((l) => l.clipped || l.lines > 1)).toEqual([]);
});

// The two bottom sheets (Radix Dialog): axe + snapshot while open, dark and light.
for (const theme of ['dark', 'light'] as const) {
  test(`sheet: bauble detail (${theme})`, async ({ page }) => {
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

// The picker offers all seven languages by their own names; Arabic flips the whole page to right to left.
test('settings language list: seven native names, choosing Arabic sets lang=ar dir=rtl', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await SCREENS.find((s) => s.name === 'settings')!.open(page);
  await expect(page.locator('[data-name="settings.language-list"] [role="radio"]')).toHaveText(["O'zbekcha", 'Русский', 'English', 'Қазақша', 'Тоҷикӣ', 'Türkçe', 'العربية'].map((n) => new RegExp(n)));
  await page.getByRole('radio', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => getComputedStyle(document.body).direction)).toBe('rtl');
  expect(await page.evaluate(() => localStorage.getItem('archajon.lang'))).toBe('ar');
});
