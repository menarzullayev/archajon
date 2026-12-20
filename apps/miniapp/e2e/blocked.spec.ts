import { expect, test } from '@playwright/test';
import { AUTH, TREE, launchHash, mockApi, onboarded } from './harness.ts';

// Decision 87: the account status page (Profil row "Hisob holati"): active, restricted with the appeal, appeal pending.
test.beforeEach(async ({ page }) => { await onboarded(page); });

test('active account: the status says it is fine, with no talk of rule breaking', async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/moderation': { json: { actions: [] } } });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('tree').waitFor();
  await page.locator('nav a').nth(4).click();
  await page.getByRole('button', { name: 'Hisob holati' }).click();
  await expect(page.getByRole('heading', { name: 'Hisob holati' })).toBeVisible();
  await expect(page.getByText("✅ Hisobing faol. Cheklov yo'q.")).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText(/qoidalar buzilgani/i)).toHaveCount(0);
});

test('restricted account: the limits, the dates and the appeal form that sends the appeal', async ({ page }) => {
  const seen = await mockApi(page, {
    ...AUTH,
    'POST /v1/auth': { json: { token: 'sess.sig', expiresIn: 3600, restricted: true, user: { id: 7, firstName: 'Anvar', languageCode: 'uz', region: null, isNew: false } } },
    'GET /v1/trees/me': { json: TREE },
    'GET /v1/me/moderation': { json: { actions: [{ id: 5, kind: 'ban', targetKind: 'user', reason: 'Spam yuborish', expiresAt: null, createdAt: '2026-12-10T10:00:00Z', appealStatus: null }] } },
    'POST /v1/moderation/5/appeal': { status: 201, json: { id: 9, status: 'open' } },
  });
  await page.goto(`/${launchHash()}`);
  await page.locator('nav a').nth(4).click(); // Profil is an account screen: a restricted person is sent to the status page from there
  await expect(page.getByText("Hisobingga cheklov qo'yilgan")).toBeVisible();
  await expect(page.getByText('Spam yuborish')).toBeVisible();
  await expect(page.getByText('Muddatsiz')).toBeVisible();
  await expect(page.getByText("Hozir faqat apellyatsiya yuborish va shaxsiy ma'lumotlaringni yuklab olish mumkin.")).toBeVisible();
  await page.getByRole('textbox').fill('Men spam yubormaganman');
  await page.getByRole('button', { name: 'Apellyatsiya yuborish' }).click();
  await expect.poll(() => seen.posts.find((p) => p.path === '/v1/moderation/5/appeal')?.body).toEqual({ body: 'Men spam yubormaganman' });
});
