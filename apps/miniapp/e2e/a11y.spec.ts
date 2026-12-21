import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MORE_SCREENS, SCREENS, SHEETS, chooseLook, type ShotScreen } from './screens.ts';

// TEST10-a11y-gate (owner decision 107): axe on every screen and sheet of the Mini App; a serious or critical issue fails the build.
// All axe rules run, not only the WCAG 2.1 set of visual.spec.ts, plus the WCAG 2.2 target size (24 px), which axe leaves off by default.
async function serious(page: Page): Promise<string[]> {
  const axe = await new AxeBuilder({ page }).options({ rules: { 'target-size': { enabled: true } } }).analyze();
  // a control half under the pinned tab bar or footer only needs a scroll; what really covers a control is layout.spec.ts's job
  const underBar = (n: { any: { data?: { messageKey?: string } | null }[] }) => n.any.some((c) => c.data?.messageKey === 'partiallyObscured');
  return axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ v, nodes: v.id === 'target-size' ? v.nodes.filter((n) => !underBar(n)) : v.nodes })).filter(({ nodes }) => nodes.length > 0)
    .map(({ v, nodes }) => `${v.impact} ${v.id}: ${nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}
async function settle(page: Page, pending = false) {
  await page.evaluate(() => document.fonts.ready);
  if (!pending) await page.waitForLoadState('networkidle');
}
const home = SCREENS.find((s) => s.name === 'home-tree')!;
/** The sheets behind the round buttons of the home screen. */
const HUD: ShotScreen[] = ['hud-music', 'hud-lang', 'hud-inbox', 'hud-tasks'].map((id) => ({ name: `sheet ${id}`, open: async (p) => { await home.open(p); await p.getByTestId(id).click(); await p.locator('[role=dialog], [data-name="tasks.screen"]').first().waitFor(); } }));
const ALL: ShotScreen[] = [...SCREENS, ...MORE_SCREENS, ...HUD, ...SHEETS.map((x): ShotScreen => ({ ...x, name: `sheet ${x.name}` }))];

test('the gate itself sees a serious issue', async ({ page }) => {
  await page.setContent('<html lang="uz"><title>x</title><main><h1>x</h1><button></button><p style="color:#777;background:#666">pale words</p><a href="#a" style="display:inline-block;width:8px;height:8px" aria-label="a"></a><a href="#b" style="display:inline-block;width:8px;height:8px" aria-label="b"></a></main></html>');
  const found = (await serious(page)).join('\n');
  expect(found).toContain('critical button-name');
  expect(found).toContain('serious color-contrast');
  expect(found).toContain('serious target-size');
});

for (const [theme, lang] of [['dark', 'uz'], ['light', 'uz'], ['dark', 'ar']] as const) {
  test.describe(`a11y, ${theme}-${lang}`, () => {
    test.use({ reducedMotion: 'reduce' });
    // the light and Arabic looks of SCREENS and SHEETS already go through axe in visual.spec.ts: here only the screens it does not have
    for (const s of theme === 'dark' && lang === 'uz' ? ALL : [...MORE_SCREENS, ...HUD]) test(s.name, async ({ page }) => {
      await chooseLook(page, theme, lang);
      await s.open(page);
      await settle(page, s.pending);
      expect(await serious(page)).toEqual([]);
    });
  });
}

// motion on: the 3D tree adds its own HTML (name tags, the "?" buttons)
test.describe('a11y, 3D tree', () => {
  test.use({ reducedMotion: 'no-preference' });
  for (const name of ['home-empty', 'home-tree', 'guess-intro']) test(name, async ({ page }) => {
    await chooseLook(page, 'dark', 'uz');
    await ALL.find((s) => s.name === name)!.open(page);
    await expect(page.getByTestId('tree').first()).toHaveAttribute('data-glow', '1');
    await expect(page.locator('.glow-labels').first()).toBeAttached();
    await page.waitForTimeout(3500); // the build-up and the greeting are over
    expect(await serious(page)).toEqual([]);
  });
});
