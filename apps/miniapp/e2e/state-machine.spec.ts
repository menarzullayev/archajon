import { expect, test } from '@playwright/test';
import { AUTH, DAILY, TREE, launchHash, mockApi, onboarded } from './harness.ts';
import { chooseLook } from './screens.ts';

// State-machine checks (TEST2): the sheet must show what the server says after each action, not what the client hoped for.
// Each mock keeps its own state, so a stale refetch would show up as a wrong count on screen.
const OWNED = { ...AUTH, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/stats': { json: { players: 12480, days: 13 } }, 'GET /v1/me/daily': { json: DAILY } };
const items = (read: boolean) => [
  { id: 'e1', kind: 'new_letter', at: new Date(Date.now() - 3_600_000).toISOString(), read, actionStatus: 'none', treeId: TREE.id },
  { id: 'e2', kind: 'friend_guessed', at: new Date(Date.now() - 120_000).toISOString(), read, actionStatus: 'none', name: 'Dilnoza', score: 9, treeId: TREE.id },
];

test('mark all read: one request, the count leaves the bell, and a reload still shows nothing unread', async ({ page }) => {
  let read = false;   // the server's state: the mock answers from it, so a refetch after the POST can only show the new truth
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  const seen = await mockApi(page, {
    ...OWNED,
    'GET /v1/trees/me': { json: TREE },
    'GET /v1/me/notifications': () => ({ json: { unread: read ? 0 : 2, items: items(read) } }),
    'POST /v1/me/notifications/read': () => { read = true; return { json: { ok: true } }; },
  });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('hud-inbox')).toHaveAccessibleName(/\(2\)/);
  await page.getByTestId('hud-inbox').click();
  await page.locator('[data-name="hud.inbox-mark-all"]').click();
  await expect.poll(() => seen.posts.filter((p) => p.path === '/v1/me/notifications/read').length).toBe(1);
  await expect(page.getByTestId('hud-inbox')).not.toHaveAccessibleName(/\(2\)/);
  // a fresh load asks the server again and must agree with the sheet
  await page.reload();
  await expect(page.getByTestId('hud-inbox')).not.toHaveAccessibleName(/\(\d+\)/);
  expect(seen.posts.filter((p) => p.path === '/v1/me/notifications/read')).toHaveLength(1);
});

test('blocked autoplay: the music chip shows, a tap plays, and the chip goes away when the sound is on', async ({ page }) => {
  // Headless Chromium allows audio, so the browser refusal is simulated: resume() is refused until the test allows it.
  await page.addInitScript(() => {
    (window as unknown as { __audioAllowed: boolean }).__audioAllowed = false;
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function (this: AudioContext) {
      return (window as unknown as { __audioAllowed: boolean }).__audioAllowed
        ? resume.call(this)
        : Promise.reject(new DOMException('autoplay refused', 'NotAllowedError'));
    };
  });
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await page.addInitScript(() => localStorage.setItem('archajon.muted', '0'));   // the person chose music on (after the e2e defaults)
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: TREE } });
  await page.goto(`/${launchHash()}`);
  const chip = page.locator('[data-name="shell.music-chip"]');
  await expect(chip).toBeInViewport();   // a chip below the fold cannot be tapped
  await page.evaluate(() => { (window as unknown as { __audioAllowed: boolean }).__audioAllowed = true; });
  await chip.click();
  await expect(chip).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('archajon.muted'))).toBe('0');
});
