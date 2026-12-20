import { expect, test } from '@playwright/test';
import { SCREENS, chooseLook } from './screens.ts';

// decision 89: the Yordam page has two bot buttons (opened as t.me links with the support payloads), six questions that open and close,
// the privacy and data buttons, and the note on reporting. The e2e build uses the test bot username (playwright.config.ts).
test.describe('Yordam (decision 89)', () => {
  test.beforeEach(async ({ page }) => {
    await chooseLook(page, 'dark', 'uz');
    await SCREENS.find((s) => s.name === 'about')!.open(page);
    await page.locator('[data-name="about.help-row"]').click();
    await expect(page.getByRole('heading', { name: 'Yordam' })).toBeVisible();
  });

  test('renders the intro, the two buttons, six closed questions and the report note', async ({ page }) => {
    await expect(page.getByText("Savoling bormi? Javobini shu yerdan top yoki botda yordam so'ra.")).toBeVisible();
    await expect(page.getByRole('button', { name: '💬 Botda yordam olish' })).toBeVisible();
    await expect(page.getByRole('button', { name: "⭐ To'lov bo'yicha yordam" })).toBeVisible();
    for (let n = 1; n <= 6; n++) await expect(page.locator(`[data-name="help.faq-${n}-question"]`)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-name="help.report-body"]')).toContainText('«Shikoyat qilish»');
  });

  test('a question opens its answer and a second press closes it', async ({ page }) => {
    const q = page.locator('[data-name="help.faq-3-question"]');
    await q.click();
    await expect(q).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-name="help.faq-3-answer"]')).toContainText('1 ball');
    await q.click();
    await expect(q).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-name="help.faq-3-answer"]')).toBeHidden();
  });

  test('the bot buttons open the bot on the feedback and paysupport payloads (plain browser: a new tab)', async ({ page }) => {
    const [feedback] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: '💬 Botda yordam olish' }).click()]);
    expect(feedback.url()).toBe('https://t.me/archajon_test_bot?start=feedback');
    const [pay] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: "⭐ To'lov bo'yicha yordam" }).click()]);
    expect(pay.url()).toBe('https://t.me/archajon_test_bot?start=paysupport');
  });

  test('the data answer leads to the data screen', async ({ page }) => {
    await page.locator('[data-name="help.faq-6-question"]').click();
    await page.getByRole('button', { name: "Ma'lumotlarimga o'tish" }).click();
    await expect(page.getByRole('heading', { name: "Ma'lumotlarim" })).toBeVisible();
  });
});
