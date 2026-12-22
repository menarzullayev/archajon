import { expect, test } from '@playwright/test';
import { launchHash, mockApi, TOKEN } from './harness.ts';

const tg = `/${launchHash()}`;
/** Telegram launch params live in the hash: load once (the SDK keeps them), then move the hash router. */
async function go(page: import('@playwright/test').Page, hash: string) {
  await page.goto(tg);
  await expect(nav(page)).toBeVisible();
  await page.waitForFunction(() => location.hash === '#/');   // the launch hash has been replaced by the router's own
  await page.evaluate((h) => { location.hash = h; }, hash);
}
const nav = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Admin bo\'limlari' });

test('role gating: support gets read-only Finance and no logs/roles; a typed URL a role lacks is refused', async ({ page }) => {
  const refund = { id: 3, telegramChargeId: 'ch_3', userId: 1, reason: null, status: 'requested', decidedBy: null, createdAt: '2026-12-14T10:00:00Z' };
  await mockApi(page, 'support', { 'system.status': { services: {}, failedSchedules: [], schedules: [], backups: [] }, 'finance.refunds_list': { requests: [refund] } });
  await page.goto(tg);
  await expect(nav(page).getByRole('link')).toHaveText(['Bosh', 'Foydalanuvchilar', 'Moliya', 'Kontent', 'Moderatsiya', 'Support', 'Tizim']);
  await expect(nav(page).getByRole('link', { name: 'Jurnallar' })).toHaveCount(0);
  await expect(nav(page).getByRole('link', { name: 'Rollar' })).toHaveCount(0);
  await nav(page).getByRole('link', { name: 'Moliya' }).click();
  await expect(page.getByText('ch_3')).toBeVisible();                                     // support may list refunds...
  await expect(page.getByRole('button', { name: 'Tasdiqlash' })).toHaveCount(0);          // ...but the approve/reject buttons are not even rendered
  await expect(page.getByRole('tab')).toHaveText(['Qaytarishlar']);
  await go(page, '#/logs');
  await expect(page.getByText('Bu bo\'lim sizning rolingizga ochiq emas.')).toBeVisible();
});

test('role gating: a viewer sees no Users section and is refused on /users', async ({ page }) => {
  await mockApi(page, 'viewer', { 'system.status': { services: {}, failedSchedules: [], schedules: [], backups: [] }, 'extras.owner_stats': { live: { users: 1, newToday: 0, banned: 0, trees: 0 }, rollups: [], funnel: [] } });
  await go(page, '#/users');
  await expect(nav(page).getByRole('link', { name: 'Foydalanuvchilar' })).toHaveCount(0);
  await expect(page.getByText('Bu bo\'lim sizning rolingizga ochiq emas.')).toBeVisible();
});

test('role gating: the owner sees all nine sections', async ({ page }) => {
  await mockApi(page, 'owner', { 'system.status': { services: {}, failedSchedules: [], schedules: [], backups: [] }, 'extras.owner_stats': { live: { users: 1, newToday: 0, banned: 0, trees: 0 }, rollups: [], funnel: [] } });
  await page.goto(tg);
  await expect(nav(page).getByRole('link')).toHaveCount(10);   // + Hodisalar (the owner's incident center)
});

test('finance: a high-risk refund approval needs a reason, then prepare, then the second step', async ({ page }) => {
  const refund = { id: 41, telegramChargeId: 'ch_1', userId: 9, reason: 'wrong pack', status: 'requested', decidedBy: null, createdAt: '2026-12-14T10:00:00Z' };
  const calls = await mockApi(page, 'finance', { 'finance.refunds_list': { requests: [refund] }, 'finance.refund_approve': { id: 41, status: 'refund_pending' } });
  await go(page, '#/finance');
  await expect(page.getByText('ch_1')).toBeVisible();
  await page.getByRole('button', { name: 'Tasdiqlash' }).first().click();
  const prepare = page.getByRole('button', { name: 'Tasdiqlashga tayyorlash' });
  await expect(prepare).toBeDisabled();
  await page.getByLabel('Sabab (3–300 belgi)').fill('unused pack, in 7 days');
  await prepare.click();
  await expect(page.getByRole('heading', { name: '2-bosqich: tasdiqlang' })).toBeVisible();
  expect(calls.actions.filter((a) => a['name'] === 'finance.refund_approve')).toHaveLength(1);
  expect(calls.actions.some((a) => a['confirm'])).toBe(false);   // nothing was executed yet
  await page.getByRole('button', { name: 'Bajarish' }).click();
  await expect(page.getByText('Bajarildi')).toBeVisible();
  expect(calls.actions.filter((a) => a['confirm'])).toEqual([{ confirm: TOKEN }]);
  expect(calls.actions.find((a) => a['name'] === 'finance.refund_approve')).toEqual({ name: 'finance.refund_approve', input: { id: 41 }, reason: 'unused pack, in 7 days' });
});

test('finance: cancelling the second step sends the token back to the API', async ({ page }) => {
  const calls = await mockApi(page, 'owner', { 'finance.refunds_list': { requests: [{ id: 5, telegramChargeId: 'ch_5', userId: 1, reason: null, status: 'requested', decidedBy: null, createdAt: '2026-12-14T10:00:00Z' }] } });
  await go(page, '#/finance');
  await page.getByRole('button', { name: 'Tasdiqlash' }).first().click();
  await page.getByLabel('Sabab (3–300 belgi)').fill('checked');
  await page.getByRole('button', { name: 'Tasdiqlashga tayyorlash' }).click();
  // the first step keeps its own "Bekor qilish" (close, no API call) while the prepare request is busy: wait for the second step first
  await expect(page.getByRole('button', { name: 'Bajarish' })).toBeVisible();
  await page.getByRole('button', { name: 'Bekor qilish' }).click();
  // the cancel request is sent after the click returns
  await expect.poll(() => calls.actions.filter((a) => a['cancel'])).toEqual([{ cancel: TOKEN }]);
});

test('users: personal data stays masked until "Ko\'rsatish" with a reason (medium risk, reveals)', async ({ page }) => {
  const calls = await mockApi(page, 'support', {
    'users.search': { users: [{ id: 77, name: 'A***', username: 'a***', banned: false }] },
    'users.card': { id: 77, name: 'A***', username: 'a***', language: 'uz', region: 'Toshkent', country: 'UZ', ageBand: '18+', createdAt: '2026-12-01T00:00:00Z', lastSeenAt: null, banned: false, deleted: false, trees: 1, letters: 0, moderationActions: 0, reportsAgainst: 0 },
    'moderation.history': { actions: [] }, 'users.requests': { deletions: [], exports: [] },
    'users.card_show': { id: 77, firstName: 'Anvar', lastName: 'K', username: 'anvar_k', bans: [] },
  });
  await go(page, '#/users');
  await page.getByLabel('Qidirish').fill('77');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  await page.getByRole('button', { name: /#77/ }).click();
  await expect(page.getByText('Shaxsiy ma\'lumot maskalangan.')).toBeVisible();
  await expect(page.getByText('Anvar')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ko\'rsatish' }).click();
  await expect(page.getByText('shaxsiy ma\'lumotni ochadi va ko\'rish jurnaliga yoziladi')).toBeVisible();   // the view-log notice
  await page.getByLabel('Sabab (3–300 belgi)').fill('support ticket 12');
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  await page.getByRole('button', { name: 'Yopish', exact: true }).last().click();
  await expect(page.getByText('Anvar K')).toBeVisible();
  expect(calls.actions.find((a) => a['name'] === 'users.card_show')).toEqual({ name: 'users.card_show', input: { userId: 77 }, reason: 'support ticket 12' });
});

test('list: content reports use the API pagination (limit 20, then 40) and error codes map to text', async ({ page }) => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, targetKind: 'question', questionId: i + 100, textKey: null, lang: 'uz', reason: 'typo', comment: `c${i + 1}`, status: 'new', createdAt: '2026-12-14T10:00:00Z' }));
  const calls = await mockApi(page, 'moderator', { 'content.reports_list': (i: Record<string, any>) => ({ reports: rows(i['limit'] === 20 ? 20 : 31) }) });
  await go(page, '#/content');
  await expect(page.getByText('c20', { exact: true })).toBeVisible();
  await expect(page.getByText('c21', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Yana yuklash' }).click();
  await expect(page.getByText('c31', { exact: true })).toBeVisible();
  expect(calls.actions.filter((a) => a['name'] === 'content.reports_list').map((a) => a['input'])).toEqual([{ status: 'new', limit: 20 }, { status: 'new', limit: 40 }]);
  await expect(page.getByRole('button', { name: 'Yana yuklash' })).toHaveCount(0);
});

test('desktop 1440: sidebar layout and a table (not stacked cards) for the audit log', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, 'owner', { 'admin.audit': { entries: [{ id: 1, at: '2026-12-14T10:00:00Z', actorId: 7, action: 'admin.users.ban', targetKind: 'user', targetId: '5', details: { risk: 'medium' } }] } });
  await go(page, '#/logs');
  await expect(page.getByRole('columnheader', { name: 'Amal' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'admin.users.ban' })).toBeVisible();
  const box = await nav(page).boundingBox();
  expect(box!.x).toBe(0);
  expect(box!.width).toBeLessThan(300);   // a sidebar, not a bottom bar
});
