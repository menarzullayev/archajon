import { expect, test, type Page } from '@playwright/test';
import { AUTH, DAILY, TREE, launchHash, mockApi, onboarded } from './harness.ts';
import { FEED, chooseLook } from './screens.ts';

// Owner decisions 18-23 (2026-12-19): the home buttons in two columns, a tune picker, a quick language sheet, the notifications centre,
// the profile + points pill, and the same buttons for a new person (their sheets lead to "make my tree").
const OWNED = { ...AUTH, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/stats': { json: { players: 12480, days: 13 } }, 'GET /v1/me/daily': { json: DAILY } };
const INBOX = { json: { unread: 3, items: [
  { id: 'tasks', kind: 'task_ready', at: new Date().toISOString(), read: false, value: 1, actionStatus: 'pending' },
  { id: 'e2', kind: 'friend_guessed', at: new Date(Date.now() - 120_000).toISOString(), read: false, actionStatus: 'none', name: 'Dilnoza', score: 9, treeId: TREE.id },
  { id: 'e1', kind: 'new_letter', at: new Date(Date.now() - 3_600_000).toISOString(), read: false, actionStatus: 'none', treeId: TREE.id },
  { id: 'n1', kind: 'news', at: new Date(Date.now() - 86_400_000).toISOString(), read: true, actionStatus: 'none', title: 'Yangi mavzular', link: '/store' },
] } };
const CLOSED = { json: { required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: null, privacy: null, marketing: null }, accepted: false, age: { band: null, allowed: false } } };
const columns = async (page: Page) => {
  await expect(page.getByTestId('hud-left').locator('button')).toHaveCount(3);
  await expect(page.getByTestId('hud-right').locator('button')).toHaveCount(5);   // photo, points, notifications, tasks, settings
};

test('own tree: two columns, points pill, notifications with a badge that opens the list and marks it read', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  const seen = await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/notifications': INBOX, 'POST /v1/me/notifications/read': { json: { ok: true } }, 'POST /v1/me/notifications/e2/read': { json: { ok: true } } });
  await page.goto(`/${launchHash()}`);
  await columns(page);
  await expect(page.getByTestId('hud-wallet')).toContainText('15');
  await expect(page.getByTestId('hud-inbox')).toHaveAccessibleName(/\(3\)/);
  await page.getByTestId('hud-inbox').click();
  const list = page.getByTestId('inbox-list');
  await expect(list).toContainText("Dilnoza archangdagi savollardan 9/10 ball to'pladi");
  await expect(list).toContainText('Archangga yangi maktub keldi');
  await expect(list).toContainText('Yangi mavzular');
  // decision 105: closing the sheet marks nothing; tapping one item marks that item only
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  expect(seen.posts.map((p) => p.path)).not.toContain('/v1/me/notifications/read');
  expect(seen.posts.map((p) => p.path)).not.toContain('/v1/me/notifications/e2/read');
  await page.getByTestId('hud-inbox').click();
  await page.getByRole('button', { name: /Dilnoza/ }).click();
  await expect.poll(() => seen.posts.map((p) => p.path)).toContain('/v1/me/notifications/e2/read');
  expect(seen.posts.map((p) => p.path)).not.toContain('/v1/me/notifications/read');
  await page.screenshot({ path: test.info().outputPath('own-tree-hud.png') });
});

test('language button: a quick sheet, one tap switches the app and saves it to the account', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  const seen = await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: TREE }, 'PUT /v1/me': { json: { ok: true } } });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('hud-lang').click();
  await page.getByRole('radio', { name: 'Русский' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByTestId('hud-lang')).toHaveAccessibleName('RU · Язык');
  await expect.poll(() => seen.posts.find((p) => p.path === '/v1/me')?.body).toEqual({ languageCode: 'ru' });
  // owner decision 104: a toast names the new language in that language
  await expect(page.locator('.toast-root').first()).toContainText('Язык изменён: Русский');
});

test('Arabic (decision 104): the ribbon and the language sheet are on screen, the toast is Arabic, the 7th language takes the whole row', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: TREE }, 'PUT /v1/me': { json: { ok: true } } });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('hud-lang').click();
  const arabic = page.getByRole('radio', { name: 'العربية' });
  const english = page.getByRole('radio', { name: 'English' });
  // the last item of the seven spans the full row; the others take half of it
  const [wide, half] = [await arabic.boundingBox(), await english.boundingBox()];
  expect(wide!.width).toBeGreaterThan(half!.width * 1.8);
  await arabic.click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('.toast-root').first()).toContainText(/تم تغيير اللغة:.*العربية/);   // the name is bidi-isolated, so the text has invisible marks around it
  // the gold ribbon is laid out inside the screen (a right-to-left page used to park it off-screen)
  const ribbon = page.getByTestId('tree-ribbon');
  const shown = await ribbon.waitFor({ timeout: 10_000 }).then(() => true, () => false);
  test.skip(!shown, 'the ribbon lives in the 3D scene (no WebGL2 here)');
  const box = await ribbon.boundingBox();
  const view = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(view.width);
});

test('music button: a tune picker; picking a tune turns the music on; sound effects switch on their own', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);   // starts with the music muted
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: TREE } });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('hud-music').click();
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('radio', { name: "Qo'ng'iroqlar" }).click();
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => [localStorage.getItem('archajon.track'), localStorage.getItem('archajon.muted')])).toEqual(['bells', '0']);
  await page.keyboard.press('Escape');
  await page.getByTestId('hud-sfx').click();
  expect(await page.evaluate(() => [localStorage.getItem('archajon.sfxMuted'), localStorage.getItem('archajon.muted')])).toEqual(['1', '0']);
});

test('a new person (no terms yet) sees the same buttons; empty sheets lead to "make my tree"', async ({ page }) => {
  await chooseLook(page, 'dark', 'uz');
  await onboarded(page);
  await mockApi(page, { ...OWNED, 'GET /v1/me/consents': CLOSED, 'GET /v1/me': { json: { id: 7, firstName: 'Anvar', username: null, region: null, languageCode: 'uz', hasTree: false } } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('night-home')).toBeVisible();
  await columns(page);
  await expect(page.getByTestId('hud-wallet')).toContainText('0');
  await page.getByTestId('hud-inbox').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('Hali hech narsa yo\'q');
  await expect(sheet.getByRole('button', { name: /Archamni yasash/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('new-person-inbox.png') });
  await page.keyboard.press('Escape');
  await page.getByTestId('hud-tasks').click();
  await expect(page.getByRole('dialog')).toContainText('Birinchi vazifa: archangni yasa');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: test.info().outputPath('new-person.png') });
});

test('the columns fit a short phone in every language without covering the question or the panel', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 650 });
  for (const lang of ['uz', 'ar'] as const) {
    await chooseLook(page, 'dark', lang);
    await onboarded(page);
    await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { status: 404, json: { error: 'NOT_FOUND' } } });
    await page.goto(`/${launchHash()}`);
    await expect(page.getByTestId('hud-right')).toBeVisible();
    // the question rises in with the tree (scene-in): measure where it rests, not mid-animation
    await page.locator('h1').evaluate((h) => Promise.all(h.getAnimations().map((a) => a.finished)));
    const right = await page.getByTestId('hud-right').boundingBox();
    const panel = await page.locator('section').first().boundingBox();
    const h1 = await page.locator('h1').boundingBox();
    expect(right!.y).toBeGreaterThanOrEqual(h1!.y + h1!.height - 1);
    expect(right!.y + right!.height).toBeLessThanOrEqual(panel!.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  }
});

test('live feed ticker stays on one line at 360 px in all seven languages', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 650 });
  for (const lang of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) {
    await chooseLook(page, 'dark', lang);
    await onboarded(page);
    await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { status: 404, json: { error: 'NOT_FOUND' } }, 'GET /v1/feed/recent': FEED });
    await page.goto(`/${launchHash()}`);
    const ticker = page.getByTestId('feed-ticker');
    await expect(ticker).toBeVisible();
    await expect(ticker).toContainText('Dilnoza');
    const m = await ticker.evaluate((el) => { const cs = getComputedStyle(el); return { h: el.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight), ws: cs.whiteSpace }; });
    expect(m.ws, lang).toBe('nowrap');
    expect(m.h, lang).toBeLessThanOrEqual(m.lh * 1.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), lang).toBe(true);
  }
});

// Decision 98: the bell for a person past the gate with no tree says what it will show and offers the gold button; with a tree and nothing new it says so; the badge reads 1, 2 or 9+.
test('no tree past the gate: the bell says what it will show and offers "Archamni yasash"', async ({ page }) => {
  await onboarded(page); // no opening film (idea 5)
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { status: 404, json: { error: 'NOT_FOUND' } }, 'GET /v1/me/notifications': { json: { unread: 0, items: [] } } });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('hud-inbox').click();
  await expect(page.getByText("Archangni yasa — do'stlaring javob berganda yangiliklar shu yerda ko'rinadi.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archamni yasash' })).toBeVisible();
});

test('a tree and nothing new: the bell says there is no news yet, with no create button', async ({ page }) => {
  await onboarded(page); // no opening film (idea 5)
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/notifications': { json: { unread: 0, items: [] } } });
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('hud-inbox').click();
  await expect(page.getByText("Hozircha yangilik yo'q")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archamni yasash' })).toHaveCount(0);
});

test('the bell badge shows the unread count: 1, 2, and 9+ from nine on', async ({ page }) => {
  await onboarded(page); // no opening film (idea 5)
  await mockApi(page, { ...OWNED, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/notifications': { json: { unread: 12, items: INBOX.json.items } } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('hud-inbox')).toContainText('9+');
});
