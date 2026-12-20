import { expect, test } from '@playwright/test';
import { TREE, launchHash, onboarded } from './harness.ts';

// owner decision 96: a session that ran out (15 minutes) renews by itself; the open tab loads again without a reopen.
const ME = { id: 7, firstName: 'Anvar', username: 'anvar', region: 'samarqand', languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true };
const BOARD = { category: 'points', period: 'today', computedAt: '2026-12-20T10:05:00Z', me: { rank: 1, score: 2, treeId: TREE.id, title: 'Anvarning archasi', listed: true },
  entries: [{ rank: 1, treeId: TREE.id, title: 'Anvarning archasi', level: 'plain', ownerName: 'Dilnoza', guessCount: 2, isMe: true }] };

test('an expired session renews by itself: the open screen loads again, no sign-out message', async ({ page }) => {
  await onboarded(page);
  let issued = 0;
  let expired = false;
  await page.route('**/v1/**', async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (path === '/v1/auth') { issued += 1; return r.fulfill({ json: { token: `sess.${issued}`, expiresIn: 900, user: { ...ME, languageChosen: true, isNew: false }, restricted: false } }); }
    if (expired && req.headers()['authorization'] === 'Bearer sess.1') return r.fulfill({ status: 401, json: { error: 'UNAUTHORIZED' } });
    if (path === '/v1/me') return r.fulfill({ json: ME });
    if (path === '/v1/trees/me') return r.fulfill({ json: TREE });
    if (path === '/v1/leaderboard') return r.fulfill({ json: BOARD });
    if (path === '/v1/me/consents') return r.fulfill({ json: { required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: null, privacy: null, marketing: null }, accepted: true, age: { band: '18plus', allowed: true } } });
    return r.fulfill({ status: 404, json: { error: 'NOT_FOUND' } });
  });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('tree').waitFor();
  expired = true;                                   // the 15-minute token runs out
  await page.locator('nav a').nth(1).click();       // the next request is refused
  await expect(page.getByRole('heading', { name: "Sening o'rning" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Kirish uchun ilovani qayta och.')).toHaveCount(0);
  expect(issued).toBe(2);                           // exactly one renewal
});
