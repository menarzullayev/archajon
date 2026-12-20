import { expect, test, type Page } from '@playwright/test';
import { e2eMode } from './harness.ts';
import { SCREENS, chooseLook } from './screens.ts';

// A mocked Telegram launch: the SDK reads the signed initData from the URL hash. The API is mocked too, so this only
// proves the boot -> onboarding -> home path of the Mini App, not the real signature check (services/api tests cover that).
const INIT_DATA = 'query_id=AAH&user=%7B%22id%22%3A7%2C%22first_name%22%3A%22Anvar%22%2C%22language_code%22%3A%22uz%22%7D&auth_date=1700000000&signature=c2ln&hash=00';
const HASH = `#tgWebAppData=${encodeURIComponent(INIT_DATA)}&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=${encodeURIComponent(JSON.stringify({ bg_color: '#ffffff' }))}`;
const TREE = { id: '11111111-1111-4111-8111-111111111111', title: 'Anvarning archasi', topic: 'friends', level: 'plain', ownerName: 'Anvar', isOwner: true, guessCount: 3,
  ornaments: [{ displayName: 'Dilnoza', score: 9, slot: 0 }, { displayName: 'Jasur', score: 7, slot: 1 }, { displayName: 'Malika', score: 5, slot: 2 }] };

/** `open`: the server already has the person's terms and age (a returning person); otherwise the gate is closed until the age is declared. */
async function mockApi(page: Page, open: boolean, account: { code: string; chosen: boolean } = { code: 'uz', chosen: false }) {
  const seen: { authBody?: unknown; treeAuth?: string | undefined; treeCalls: number } = { treeCalls: 0 };
  let accepted = open;
  await page.route('**/v1/auth', async (r) => { seen.authBody = r.request().postDataJSON(); await r.fulfill({ json: { token: 'sess.sig', expiresIn: 3600, user: { id: 7, firstName: 'Anvar', languageCode: account.code, languageChosen: account.chosen, region: null, isNew: !open } } }); });
  // FLOWS-2: consent and age are recorded on the server; onboarding v2 asks for them when the person acts, not before the first screen
  await page.route('**/v1/me/consents', (r) => r.fulfill(r.request().method() === 'GET'
    ? { json: { required: { terms: 'v1', privacy: 'v1', marketing: 'v1' }, consents: { terms: null, privacy: null, marketing: null }, accepted, age: accepted ? { band: '18plus', allowed: true } : { band: null, allowed: false } } }
    : { status: 201, json: { id: 1, created: true } }));
  await page.route('**/v1/me/age', async (r) => { accepted = true; await r.fulfill({ json: { band: '18plus', allowed: true, blocked: false } }); });
  await page.route('**/v1/me', (r) => r.fulfill({ json: { id: 7, firstName: 'Anvar', username: null, region: null, languageCode: 'uz', hasTree: open } }));
  await page.route('**/v1/stats', (r) => r.fulfill({ json: { players: 12480, days: 13 } }));
  await page.route('**/v1/questions**', (r) => r.fulfill({ json: { questions: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, body: `Savol ${i + 1}?`, options: ['a', 'b', 'c', 'd'] })) } }));
  await page.route('**/v1/trees/me', async (r) => { seen.treeCalls += 1; seen.treeAuth = r.request().headers()['authorization']; await r.fulfill(open ? { json: TREE } : { status: 404, json: { error: 'NOT_FOUND' } }); });
  return seen;
}

test.beforeEach(async ({ page }) => { await e2eMode(page); });

test('a new person: the first screen with the numbers straight away, the terms and age only at "make my tree"', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const seen = await mockApi(page, false);
  await page.goto(`/${HASH}`);

  // onboarding v2: no language screen either; the Telegram language is uz here, so the first screen is Uzbek
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); // Telegram reported a white background, but the night scene is the default for everyone (2026-12-19)
  await expect(page.locator('html')).toHaveAttribute('lang', 'uz');
  // the sound effects button (owner decision 19): one tap mutes them and the choice is kept
  const fx = page.getByRole('button', { name: 'Ovoz effektlari' });
  await expect(fx).toBeVisible();
  await fx.click();
  expect(await page.evaluate(() => localStorage.getItem('archajon.sfxMuted'))).toBe('1');

  // no consent or age screen in between: the person sees the tree and the numbers first
  await expect(page.getByRole('heading', { name: "Do'stlaring seni qanchalik biladi?" })).toBeVisible();
  await expect(page.getByText(/12\s480 kishi o'ynadi/)).toBeVisible();
  await expect(page.getByRole('timer')).toHaveAttribute('aria-label', /^Yangi yilgacha: \d+ kun \d+ soat \d+ daqiqa \d+ soniya$/);
  expect(seen.treeCalls).toBe(0);   // the gated route was never called

  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Davom etish', exact: true })).toBeDisabled();
  await sheet.getByRole('checkbox', { name: /Maxfiylik siyosati/ }).click();
  await sheet.getByRole('checkbox', { name: /Foydalanish shartlari/ }).click();
  await sheet.getByRole('radio', { name: '18 yosh va undan katta' }).click();
  await sheet.getByRole('button', { name: 'Davom etish', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Qaysi mavzuda archa yasaymiz?' })).toBeVisible();   // the create flow starts

  expect(seen.authBody).toEqual({ initData: INIT_DATA });
  expect(errors).toEqual([]);
});

test('a returning person (terms and age already on the server): the tree from the API, no gate', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const seen = await mockApi(page, true);
  await page.addInitScript(() => localStorage.setItem('archajon.lang', 'uz'));
  await page.goto(`/${HASH}`);

  await expect(page.getByRole('heading', { name: 'Anvarning archasi' })).toBeVisible();
  await expect(page.getByTestId('tree')).toBeVisible();
  await expect(page.getByTestId('tree').locator('canvas, svg').first()).toBeVisible(); // WebGL scene, or the 2D fallback without WebGL
  await expect(page.getByText('3 ta shar')).toBeVisible();
  await expect(page.getByText('Dilnoza · 9')).toBeVisible();

  expect(seen.treeAuth).toBe('Bearer sess.sig');
  expect(errors).toEqual([]);
});

test('a person without the terms opens the Rating tab: one clean block (no second title, no filters), the tab bar stays, one button opens the gate', async ({ page }) => {
  await mockApi(page, false);
  await page.goto(`/${HASH}`);
  await expect(page.getByRole('heading', { name: "Do'stlaring seni qanchalik biladi?" })).toBeVisible();
  await page.getByRole('link', { name: 'Reyting' }).click();
  await expect(page.getByRole('heading', { name: 'Davom etishdan oldin' })).toHaveCount(1);
  await expect(page.getByRole('tab', { name: 'Bugun' })).toHaveCount(0);   // the filters of the Rating screen are not drawn behind the wall
  await expect(page.getByRole('navigation', { name: "Asosiy bo'limlar" })).toBeVisible();
  await page.getByRole('button', { name: 'Davom etish', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();   // the gate sheet
});

test('the terms and age sheet fits a phone screen without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await mockApi(page, false);
  await page.goto(`/${HASH}`);
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('radio', { name: '18 yosh va undan katta' })).toBeVisible();
  const scrolls = await sheet.evaluate((el) => [...el.querySelectorAll('*')].some((n) => n instanceof HTMLElement && getComputedStyle(n).overflowY === 'auto' && n.scrollHeight > n.clientHeight + 1));
  expect(scrolls).toBe(false);
});

for (const lang of ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) {
  test(`the first screen fits a short phone (360x650, Telegram header shown) without scrolling, the question on one line: ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 650 });
    await chooseLook(page, 'dark', lang);
    await SCREENS.find((s) => s.name === 'home-empty')!.open(page);
    await expect(page.getByTestId('night-home')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
    // the question always stays on one line (owner 2026-12-19): its font shrinks instead of wrapping
    expect(await page.locator('h1').evaluate((h) => Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)))).toBe(1);
  });
}

test('a wide window (Telegram Web full screen): the sky and the tab bar reach both edges, nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await chooseLook(page, 'dark', 'uz');
  await SCREENS.find((s) => s.name === 'home-tree')!.open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  const sky = await page.locator('.night-sky').boundingBox();
  expect(sky).toMatchObject({ x: 0, width: 1280 });
  const bar = await page.locator('nav').evaluate((n) => { const r = getComputedStyle(n, '::before'); return [r.left, r.right]; });
  expect(bar.every((v) => parseFloat(v) < -400)).toBe(true);   // the frosted bar's background spans past the 448 px column
});

/** The same launch with another Telegram app language. */
const hashFor = (code: string) => `#tgWebAppData=${encodeURIComponent(INIT_DATA.replace('%22uz%22', `%22${code}%22`))}&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=${encodeURIComponent(JSON.stringify({ bg_color: '#ffffff' }))}`;

test('language: nobody chose -> Uzbek (not the Telegram language); the account language (chosen in the bot) wins', async ({ page, context }) => {
  await mockApi(page, false, { code: 'uz', chosen: false });
  await page.goto(`/${hashFor('ru')}`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'uz');   // Russian Telegram, nothing chosen: Uzbek (owner decision Q-N5), no language screen
  await expect(page.getByRole('heading', { name: "Do'stlaring seni qanchalik biladi?" })).toBeVisible();

  const second = await context.newPage();
  await mockApi(second, false, { code: 'tr', chosen: true });
  await second.goto(`/${hashFor('ru')}`);
  await expect(second.locator('html')).toHaveAttribute('lang', 'tr');   // the bot chose Turkish: Telegram's Russian is not used
});

test('outside Telegram (no launch params) the user sees the open-in-Telegram message, not a crash', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/Telegram ichida och/)).toBeVisible();
});
