import { expect, test, type Page } from '@playwright/test';

// A mocked Telegram launch: the SDK reads the signed initData from the URL hash. The API is mocked too, so this only
// proves the boot -> onboarding -> home path of the Mini App, not the real signature check (services/api tests cover that).
const INIT_DATA = 'query_id=AAH&user=%7B%22id%22%3A7%2C%22first_name%22%3A%22Anvar%22%2C%22language_code%22%3A%22uz%22%7D&auth_date=1700000000&signature=c2ln&hash=00';
const HASH = `#tgWebAppData=${encodeURIComponent(INIT_DATA)}&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=${encodeURIComponent(JSON.stringify({ bg_color: '#ffffff' }))}`;
const TREE = { id: '11111111-1111-4111-8111-111111111111', title: 'Anvarning archasi', topic: 'friends', level: 'plain', ownerName: 'Anvar', isOwner: true, guessCount: 3,
  ornaments: [{ displayName: 'Dilnoza', score: 9, slot: 0 }, { displayName: 'Jasur', score: 7, slot: 1 }, { displayName: 'Malika', score: 5, slot: 2 }] };

async function mockApi(page: Page) {
  const seen: { authBody?: unknown; treeAuth?: string | undefined } = {};
  await page.route('**/v1/auth', async (r) => { seen.authBody = r.request().postDataJSON(); await r.fulfill({ json: { token: 'sess.sig', expiresIn: 3600, user: { id: 7, firstName: 'Anvar', languageCode: 'uz', region: null, isNew: true } } }); });
  // FLOWS-2: consent and age are recorded on the server now
  await page.route('**/v1/me/consents', (r) => r.fulfill(r.request().method() === 'GET'
    ? { json: { required: { terms: 'v1', privacy: 'v1', marketing: 'v1' }, consents: { terms: null, privacy: null, marketing: null }, accepted: false, age: { band: null, allowed: false } } }
    : { status: 201, json: { id: 1, created: true } }));
  await page.route('**/v1/me/age', (r) => r.fulfill({ json: { band: '18plus', allowed: true, blocked: false } }));
  await page.route('**/v1/trees/me', async (r) => { seen.treeAuth = r.request().headers()['authorization']; await r.fulfill({ json: TREE }); });
  return seen;
}

test('boots in mocked Telegram, walks language -> consent -> age and shows the tree from the API', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const seen = await mockApi(page);
  await page.goto(`/${HASH}`);

  await expect(page.getByRole('heading', { name: 'Tilni tanlang' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light'); // Telegram reported a white background
  await expect(page.getByRole('button', { name: /^Til: UZ$/ })).toBeVisible(); // the language switcher (pill + sheet) is always there
  const mute = page.getByRole('switch', { name: 'Ovozni o\'chirish' });
  await expect(mute).toBeVisible();
  await mute.click();
  await expect(page.getByRole('switch', { name: 'Ovozni yoqish' })).toBeVisible();

  await page.getByRole('button', { name: 'Davom etish' }).click();
  await expect(page.getByRole('heading', { name: 'Davom etishdan oldin' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Davom etish' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /Maxfiylik siyosati/ }).click();
  await page.getByRole('checkbox', { name: /Foydalanish shartlari/ }).click();
  await page.getByRole('button', { name: 'Davom etish' }).click();

  await page.getByRole('radio', { name: '18 va undan katta' }).click();
  await page.getByRole('button', { name: 'Davom etish' }).click();

  await expect(page.getByRole('heading', { name: 'Anvarning archasi' })).toBeVisible();
  await expect(page.getByTestId('tree')).toBeVisible();
  await expect(page.getByTestId('tree').locator('canvas, svg').first()).toBeVisible(); // WebGL scene, or the 2D fallback without WebGL
  await expect(page.getByText('3 ta shar')).toBeVisible();
  await expect(page.getByText('Dilnoza · 9')).toBeVisible();

  expect(seen.authBody).toEqual({ initData: INIT_DATA });
  expect(seen.treeAuth).toBe('Bearer sess.sig');
  expect(errors).toEqual([]);
});

test('outside Telegram (no launch params) the user sees the open-in-Telegram message, not a crash', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Davom etish' }).click(); // language; consent needs a session, so the open-in-Telegram message replaces it
  await expect(page.getByText(/Telegram ichida oching/)).toBeVisible();
});
