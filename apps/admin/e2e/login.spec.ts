import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { launchHash, mockApi } from './harness.ts';

const stats = { live: { users: 120, newToday: 4, banned: 2, trees: 80 }, rollups: [{ day: '2026-12-14', metric: 'dau', dim: '', value: 30 }, { day: '2026-12-15', metric: 'dau', dim: '', value: 41 }], funnel: [] };
const status = { services: { api: true, ledger: true, bot: false }, schedules: [], failedSchedules: [], backups: [] };
const results = { 'extras.owner_stats': stats, 'system.status': status };

test('web: Telegram OIDC code + PKCE round trip signs the owner in', async ({ page }) => {
  let authUrl: URL | null = null;
  await page.route('https://oauth.telegram.org/**', (r) => { authUrl = new URL(r.request().url()); return r.fulfill({ contentType: 'text/html', body: '<p>telegram</p>' }); });
  const calls = await mockApi(page, 'owner', results, { 'POST /v1/auth/oidc': { json: { token: 'sess.sig', expiresIn: 3600, user: { id: 7 } } } });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Admin paneliga kirish' })).toBeVisible();
  await page.getByRole('button', { name: 'Telegram bilan kirish' }).click();
  await expect.poll(() => authUrl?.pathname).toBe('/auth');
  const q = authUrl!.searchParams;
  expect([q.get('client_id'), q.get('response_type'), q.get('code_challenge_method')]).toEqual(['123456', 'code', 'S256']);
  await page.goto(`/?code=one-time&state=${q.get('state')}`);
  await expect(page.getByRole('navigation', { name: 'Admin bo\'limlari' })).toBeVisible();
  await expect(page.getByText('Egasi', { exact: true })).toBeVisible();
  const body = calls.other.find((c) => c.path === '/v1/auth/oidc')!.body as Record<string, string>;
  expect(body['code']).toBe('one-time');
  expect(createHash('sha256').update(body['codeVerifier']!).digest('base64url')).toBe(q.get('code_challenge'));
  expect(body['nonce']).toBe(q.get('nonce'));
  expect(page.url()).not.toContain('code=');   // the one-time code leaves the address bar
});

test('web: a forged state is refused and nothing is sent to the API', async ({ page }) => {
  const calls = await mockApi(page, 'owner', results);
  await page.goto('/?code=x&state=forged');
  await expect(page.getByRole('alert')).toContainText('Kirib bo\'lmadi');
  expect(calls.other.filter((c) => c.path === '/v1/auth/oidc')).toEqual([]);
});

test.describe('inside Telegram', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('initData exchange signs in without a login page, mobile layout', async ({ page }) => {
    const calls = await mockApi(page, 'support', { 'system.status': status });
    await page.goto(`/${launchHash()}`);
    await expect(page.getByRole('navigation', { name: 'Admin bo\'limlari' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Telegram bilan kirish' })).toHaveCount(0);
    const auth = calls.other.find((c) => c.path === '/v1/auth')!.body as { initData: string };
    expect(auth.initData).toContain('hash=00');
    const nav = await page.getByRole('navigation', { name: 'Admin bo\'limlari' }).boundingBox();
    expect(nav!.y).toBeGreaterThan(600);   // bottom bar on a phone
  });
});
