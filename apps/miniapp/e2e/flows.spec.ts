import { expect, test } from '@playwright/test';
import { AUTH, TREE, TREE_ID, bank, launchHash, mockApi, onboarded } from './harness.ts';

const NO_TREE = { status: 404, json: { error: 'NOT_FOUND' } };

test.beforeEach(async ({ page }) => { await onboarded(page); });

test('create flow: topic, 10 questions, resume after reload, name, tree appears on home', async ({ page }) => {
  let created = false;
  const seen = await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': () => (created ? { json: TREE } : NO_TREE),
    'GET /v1/questions': { json: { questions: bank } },
    'POST /v1/trees': () => { created = true; return { status: 201, json: { id: TREE_ID } }; },
  });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  await page.getByRole('button', { name: "Do'stlar" }).click();
  await expect(page.getByRole('heading', { name: 'Savol 1 / 10' })).toBeFocused(); // focus moves to the new screen's title
  await page.getByRole('radio', { name: 'b' }).click();
  await page.getByRole('button', { name: 'Keyingi' }).click();
  await expect(page.getByRole('heading', { name: 'Savol 2 / 10' })).toBeVisible();

  await page.reload(); // the Mini App is closed and reopened: the draft is still there
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  await expect(page.getByRole('heading', { name: 'Savol 2 / 10' })).toBeVisible();
  for (let n = 2; n <= 10; n++) {
    await expect(page.getByRole('progressbar', { name: `Savol ${n} / 10` })).toBeVisible();
    await page.getByRole('radio', { name: 'c' }).click();
    await page.getByRole('button', { name: 'Keyingi' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Archang tayyor' })).toBeVisible();
  await expect(page.getByTestId('tree').locator('canvas, svg').first()).toBeVisible(); // WebGL tree or the 2D fallback
  await expect(page.getByRole('button', { name: 'Archani yaratish' })).toBeDisabled();
  await page.getByLabel('Archa nomi').fill('Anvarning archasi');
  await page.getByRole('button', { name: 'Archani yaratish' }).click();
  await expect(page.getByRole('heading', { name: 'Anvarning archasi' })).toBeVisible();
  const post = seen.posts.find((p) => p.path === '/v1/trees')!.body as { questions: { questionId: number; correct: number }[] };
  expect(post).toMatchObject({ title: 'Anvarning archasi', topic: 'friends' });
  expect(post.questions.map((q) => q.correct)).toEqual([1, ...Array(9).fill(2)]);
});

test('guess flow from a friend deep link: greeting, questions, hidden name, result', async ({ page }) => {
  const seen = await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': NO_TREE,
    [`GET /v1/trees/${TREE_ID}`]: { json: { ...TREE, isOwner: false } },
    [`GET /v1/trees/${TREE_ID}/quiz`]: { json: { treeId: TREE_ID, title: 'x', alreadyGuessed: false, questions: bank.map((q) => ({ position: q.id - 1, ...q })) } },
    'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } },
    [`POST /v1/trees/${TREE_ID}/guess`]: { status: 201, json: { score: 8, correctAnswers: [], level: 'plain', guessCount: 3 } },
  });
  await page.goto(`/${launchHash(`tree_${TREE_ID}`)}`);
  await expect(page.getByRole('heading', { name: 'Anvarning archasiga xush kelibsiz!' })).toBeVisible();
  await page.getByRole('button', { name: 'Boshlash' }).click();
  for (let n = 1; n <= 10; n++) {
    await expect(page.getByRole('heading', { name: `Savol ${n} / 10` })).toBeVisible();
    await page.getByRole('radio', { name: 'd' }).click();
    await page.getByRole('button', { name: 'Keyingi' }).click();
  }
  await expect(page.getByLabel('Shar ustidagi ismingiz')).toHaveValue('Dilnoza');
  await page.getByRole('checkbox', { name: 'Ismimni yashirish' }).click();
  await page.getByRole('button', { name: 'Sharimni osish' }).click();
  await expect(page.getByRole('heading', { name: 'Natija: 8 / 10' })).toBeVisible();
  expect(seen.posts.find((p) => p.path.endsWith('/guess'))!.body).toEqual({ answers: Array(10).fill(3), displayName: 'Anonim' });
});

test('share sheet shows the t.me link and copies it; profile lists friends best first', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE } });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: "Do'stlarga yuborish" }).first().click();
  await expect(page.getByLabel('Havolani nusxalash').first()).toHaveValue(`https://t.me/archajon_test_bot?startapp=tree_${TREE_ID}`);
  await page.getByRole('button', { name: 'Havolani nusxalash' }).click();
  await expect(page.getByText('Nusxalandi').first()).toBeVisible(); // Radix also keeps a hidden live-region copy for screen readers
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://t.me/archajon_test_bot?startapp=tree_${TREE_ID}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Yopish' }).click(); // Escape would first dismiss the toast that has focus
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const friends = await page.getByRole('listitem').allTextContents();
  expect(friends.indexOf('Dilnoza · 9')).toBeLessThan(friends.indexOf('Jasur · 7'));
});

test('store: buys a Stars pack through openInvoice and the balance updates', async ({ page }) => {
  // The mocked Telegram app answers web_app_open_invoice with invoice_closed(paid), like the real client does.
  await page.addInitScript(() => {
    (window as unknown as { TelegramWebviewProxy: unknown }).TelegramWebviewProxy = {
      postEvent(name: string, data: string) {
        if (name !== 'web_app_open_invoice') return;
        const { slug } = JSON.parse(data) as { slug: string };
        setTimeout(() => window.dispatchEvent(new MessageEvent('message', { source: window, data: JSON.stringify({ eventType: 'invoice_closed', eventData: { slug, status: 'paid' } }) })), 30);
      },
    };
  });
  let balance = 5;
  const seen = await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': { json: TREE },
    'GET /v1/me/balance': () => ({ json: { balance } }),
    'POST /v1/invoices': () => { balance = 10; return { status: 201, json: { invoiceId: 'i1', link: 'https://t.me/$AbCdEf123', stars: 19, expiresAt: '2030-01-01T00:00:00Z' } }; },
  });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('link', { name: 'Ballar' }).click();
  await expect(page.getByText('5 ball', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: /Sotib olish: 5 ball/ }).click();
  await page.getByRole('button', { name: /^To'lash:/ }).click();
  await expect(page.getByText("To'lov qabul qilindi").first()).toBeVisible();
  await expect(page.locator('p', { hasText: /^10 ball$/ })).toBeVisible();
  expect(seen.posts.find((p) => p.path === '/v1/invoices')!.body).toEqual({ itemId: 'pack_5' });
});

test('leaderboard, offline banner, maintenance screen and the loading skeleton', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': { json: TREE, delayMs: 800 },
    'GET /v1/leaderboard': { json: { scope: 'day', computedAt: null, entries: [{ rank: 1, treeId: TREE_ID, title: 'Anvarning archasi', level: 'plain', ownerName: 'Anvar', guessCount: 2, isMe: true }] } },
  });
  await page.goto(`/${launchHash()}`);
  const skeleton = page.getByRole('status', { name: 'Yuklanmoqda…' });
  await expect(skeleton).toBeVisible();
  expect(await skeleton.locator('div').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none'); // prefers-reduced-motion
  await page.getByRole('link', { name: 'Reyting' }).click();
  await expect(page.getByText(/· Siz/)).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole('alert')).toHaveText("Internet yo'q");
  await context.setOffline(false);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('maintenance: a 503 from the API shows the maintenance screen with a retry', async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { status: 503, json: { error: 'NOT_CONFIGURED' } } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByRole('heading', { name: 'Texnik ishlar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Qayta urinish' })).toBeVisible();
});

const TX = (id: number, delta: number, reason: string, chargeId: string | null = null) => ({ id, delta, balanceAfter: 10, reason, chargeId, createdAt: '2026-12-15T10:00:00Z' });
const toHistory = async (page: import('@playwright/test').Page) => { await page.goto(`/${launchHash()}`); await page.locator('nav a').nth(4).click(); await page.locator('main ul button').nth(0).click(); await page.getByRole('button', { name: 'Hamyon tarixi' }).click(); };

test('wallet history: rows with points, Stars and a short payment reference; "show more" loads the next page', async ({ page }) => {
  let second = false;
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/balance': { json: { balance: 40 } },
    'GET /v1/me/transactions': () => (second ? { json: { transactions: [TX(1, 5, 'signup_bonus')], nextCursor: null } } : { json: { transactions: [TX(3, 25, 'purchase_pack', 'ch_ABCDEFGHIJ123456'), TX(2, -3, 'spend_ai_image')], nextCursor: 2 } }) });
  await toHistory(page);
  await expect(page.getByText('+25 ball')).toBeVisible();
  await expect(page.getByText('82 ⭐')).toBeVisible();
  await expect(page.getByText("To'lov №123456")).toBeVisible();
  await expect(page.locator('body')).not.toContainText('ABCDEFGHIJ');
  second = true;
  await page.getByRole('button', { name: "Yana ko'rsatish" }).click();
  await expect(page.getByText('Xush kelibsiz bonusi')).toBeVisible();
  await expect(page.getByRole('button', { name: "Yana ko'rsatish" })).toHaveCount(0);
});

for (const [name, reply, expected] of [
  ['an empty list says so', { json: { transactions: [], nextCursor: null } }, "Hali harakat yo'q"],
  ['an API error shows the error state with a retry', { status: 500, json: { error: 'INTERNAL' } }, 'Qayta urinish'],
] as const) test(`wallet history: ${name}`, async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/balance': { json: { balance: 0 } }, 'GET /v1/me/transactions': reply });
  await toHistory(page);
  await expect(page.getByText(expected)).toBeVisible({ timeout: 15_000 }); // a 5xx is retried twice before the error state shows
});

const OWNER = { ...TREE, ornaments: [{ id: 41, displayName: 'Dilnoza', hidden: false, score: 8, slot: 0 }] };
const openBauble = async (page: import('@playwright/test').Page) => { await page.goto(`/${launchHash()}`); await page.getByRole('button', { name: /Dilnoza/ }).click(); await page.getByRole('button', { name: "Sharni o'chirish" }).click(); };

test('owner deletes a guess after a confirm step, then restores it', async ({ page }) => {
  let gone = false;
  const seen = await mockApi(page, { ...AUTH, 'GET /v1/me/balance': { json: { balance: 0 } },
    'GET /v1/trees/me': () => ({ json: gone ? { ...OWNER, ornaments: [] } : OWNER }),
    'DELETE /v1/guesses/41': () => { gone = true; return { json: { deleted: true } }; },
    'POST /v1/guesses/41/restore': () => { gone = false; return { json: { restored: true } }; } });
  await openBauble(page);
  await expect(page.getByText("Dilnoza osgan sharni o'chirasizmi?", { exact: false })).toBeVisible();
  expect(seen.posts.filter((x) => x.path !== '/v1/auth')).toEqual([]);   // nothing sent before the confirm
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  await expect(page.getByText("Dilnoza ning shari o'chirildi")).toBeVisible();
  await expect(page.getByRole('button', { name: /Dilnoza · 8/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Qaytarish' }).click();
  await expect(page.getByText('Shar qaytarildi', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Dilnoza · 8/ })).toBeVisible();
  expect(seen.posts.map((p) => p.path).filter((x) => x !== '/v1/auth')).toEqual(['/v1/guesses/41', '/v1/guesses/41/restore']); // delete then restore
});

for (const [name, code, status, text] of [['a delete', 'FORBIDDEN', 403, "Bu amalga ruxsat yo'q."], ['an expired restore', 'RESTORE_EXPIRED', 410, 'Muddati tugagan.']] as const) test(`guess ${name} shows the API error`, async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/me/balance': { json: { balance: 0 } }, 'GET /v1/trees/me': { json: OWNER },
    'DELETE /v1/guesses/41': code === 'FORBIDDEN' ? { status, json: { error: code } } : { json: { deleted: true } },
    'POST /v1/guesses/41/restore': { status, json: { error: code } } });
  await openBauble(page);
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  if (code === 'RESTORE_EXPIRED') await page.getByRole('button', { name: 'Qaytarish' }).click();
  await expect(page.getByText(text)).toBeVisible();
});

test('AI result: report with a reason; an API error is shown and the sheet stays', async ({ page }) => {
  let fail = true;
  const seen = await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/balance': { json: { balance: 0 } }, 'GET /v1/me': { json: { id: 7, firstName: 'Anvar', username: null, region: null, languageCode: 'uz', hasTree: true } }, 'GET /v1/jobs/j1': { json: { id: 'j1', kind: 'poem', state: 'done', createdAt: '2026-12-14T10:00:00Z', finishedAt: '2026-12-14T10:01:00Z', text: 'Archa yonadi', hasFile: false, refunded: false } },
    'POST /v1/content-reports': () => (fail ? { status: 404, json: { error: 'NOT_FOUND' } } : { status: 201, json: { id: 1, created: true } }) });
  await page.addInitScript(() => localStorage.setItem('archajon.jobs', '["j1"]'));
  await page.goto(`/${launchHash()}`);
  await page.locator('nav a').nth(4).click(); await page.locator('main ul button').nth(1).click(); await page.locator('main > div > button').last().click();
  await page.getByRole('listitem').first().getByRole('button').click();
  await page.getByRole('button', { name: 'Shikoyat qilish' }).click();
  await expect(page.getByRole('button', { name: 'Yuborish' })).toBeDisabled();
  await page.getByRole('radio', { name: 'Boshqa' }).click();
  await page.getByRole('button', { name: 'Yuborish' }).click();
  await expect(page.getByText('Topilmadi.')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Yuborish' }).click();
  await expect(page.getByText('Shikoyat yuborildi', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(seen.posts.at(-1)).toEqual({ path: '/v1/content-reports', body: { targetKind: 'job', jobId: 'j1', lang: 'uz', reason: 'other' } });
});
