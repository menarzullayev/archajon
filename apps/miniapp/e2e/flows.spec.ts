import { expect, test } from '@playwright/test';
import { AUTH, TREE, TREE_ID, bank, launchHash, mockApi, onboarded } from './harness.ts';

const NO_TREE = { status: 404, json: { error: 'NOT_FOUND' } };

test.beforeEach(async ({ page }) => { await onboarded(page); });

test('create flow: topic, 10 questions, resume after reload, name, tree appears on home', async ({ page }) => {
  // ~100 actions with two reloads: on a CI runner each takes 0.3-2.5 s, so the last click came at 29.8 s of the 30 s budget (trace, main run 50797304648); locally 7.7 s; not a hang
  test.slow();
  let created = false;
  const seen = await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': () => (created ? { json: { ...TREE, guessCount: 0, ornaments: [] } } : NO_TREE), // a fresh tree has no guesses yet, which is when the ready screen shows
    'GET /v1/questions': { json: { questions: bank } },
    'POST /v1/trees': () => { created = true; return { status: 201, json: { id: TREE_ID } }; },
  });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  await page.getByTestId('topic-list').getByRole('button', { name: /^Do'stlar/ }).click();
  await expect(page.getByRole('heading', { name: 'Savol 1 / 10' })).toBeFocused(); // focus moves to the new screen's title
  await page.getByRole('radio', { name: 'b' }).click();
  await page.getByRole('button', { name: /^(Keyingi|Tayyor)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Savol 2 / 10' })).toBeVisible();

  await page.reload(); // the Mini App is closed and reopened: the draft is still there
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  await expect(page.getByRole('heading', { name: 'Savol 2 / 10' })).toBeVisible();
  for (let n = 2; n <= 10; n++) {
    await expect(page.getByRole('progressbar', { name: `Savol ${n} / 10` })).toBeVisible();
    await page.getByRole('radio', { name: 'c' }).click();
    await page.getByRole('button', { name: /^(Keyingi|Tayyor)$/ }).click();
  }
  // the review: every answer is listed, one is changed, and the draft comes back to the review even after a reload
  await expect(page.getByRole('heading', { name: 'Tekshirib chiq' })).toBeVisible();
  const rows = page.locator('[data-name="create.review-item-button"]');
  await expect(rows).toHaveCount(10);
  await rows.nth(3).click();
  await expect(page.getByRole('heading', { name: 'Savol 4 / 10' })).toBeFocused();
  await page.reload();
  await page.getByRole('button', { name: /^Davom ettirish|Archamni yasash/ }).click();
  await page.getByRole('radio', { name: 'd' }).click();
  await page.getByRole('button', { name: 'Tayyor, tekshiruvga qaytish' }).click();
  await expect(page.locator('[data-name="create.review-item-answer"]').nth(3)).toHaveText('d');
  await expect(page.getByLabel('Archa nomi')).toHaveValue('Anvarning archasi'); // a ready name: the tree is one tap away
  await page.getByLabel('Archa nomi').fill('');
  await expect(page.getByRole('button', { name: 'Archani yaratish' })).toBeDisabled();
  await page.getByLabel('Archa nomi').fill('Anvarning archasi');
  await page.getByRole('button', { name: 'Archani yaratish' }).click();
  await expect(page.getByRole('heading', { name: 'Archang tayyor!' })).toBeVisible(); // Stitch 18
  await expect(page.getByTestId('tree').locator('canvas, svg').first()).toBeVisible(); // WebGL tree or the 2D fallback
  await page.getByRole('button', { name: "Archamni ko'rish" }).click();
  await expect(page.getByRole('heading', { name: 'Anvarning archasi' })).toBeVisible();
  const post = seen.posts.find((p) => p.path === '/v1/trees')!.body as { questions: { questionId: number; correct: number }[] };
  expect(post).toMatchObject({ title: 'Anvarning archasi', topic: 'friends' });
  expect(post.questions.map((q) => q.correct)).toEqual([1, 2, 2, 3, 2, 2, 2, 2, 2, 2]);
});

test('decision 83: home with a saved draft shows "Davom ettirish · 3/10" and opens the saved question', async ({ page }) => {
  await mockApi(page, {
    ...AUTH,
    'GET /v1/trees/me': NO_TREE,
    'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false, draftAnswered: 3, invitedBy: null, hidePhoto: false, look: {} } },
    'GET /v1/questions': { json: { questions: bank } },
  });
  await page.goto(`/${launchHash()}`);
  await page.evaluate((draft) => localStorage.setItem('archajon.draft', JSON.stringify(draft)), { topic: 'friends', questions: bank, answers: [1, 2, null, null, null, null, null, null, null, null], index: 2, title: '' });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Archamni yasash' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Davom ettirish · 3/10' }).click();
  await expect(page.getByRole('heading', { name: 'Savol 3 / 10' })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: 'Anvar archasiga xush kelibsan!' })).toBeVisible();
  await page.getByRole('button', { name: 'Boshlash' }).click();
  for (let n = 1; n <= 10; n++) {
    await expect(page.getByRole('heading', { name: `Savol ${n} / 10` })).toBeVisible();
    await page.getByRole('radio', { name: 'd' }).click();
    await page.getByRole('button', { name: /^(Keyingi|Tayyor)$/ }).click();
  }
  await expect(page.getByLabel('Shar ustidagi isming')).toHaveValue('Dilnoza');
  await page.getByRole('checkbox', { name: 'Ismimni yashirish' }).click();
  await page.getByRole('button', { name: 'Sharimni osish' }).click();
  await expect(page.getByRole('heading', { name: "Senga sovg'a bor!" })).toBeFocused();
  await expect(page.getByText('8/10')).toHaveCount(0); // the score stays a surprise until the box is opened
  await page.getByRole('button', { name: 'Ochish' }).click();
  await expect(page.getByRole('heading', { name: 'Natija: 8 / 10' })).toBeVisible();
  expect(seen.posts.find((p) => p.path.endsWith('/guess'))!.body).toEqual({ answers: Array(10).fill(3), displayName: 'Anonim' });
  // straight to making a tree, not to the home screen first
  await page.getByRole('button', { name: 'Men ham archa yasayman' }).click();
  await expect(page.getByTestId('topic-list')).toBeVisible();
});

test('share sheet shows the t.me link and copies it; profile lists friends best first', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE } });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Ulashish' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox', { name: 'Havolani nusxalash' })).toHaveValue(`https://t.me/archajon_test_bot?startapp=tree_${TREE_ID}`);
  await dialog.getByRole('button', { name: 'Havolani nusxalash' }).last().click(); // the tile and the field's copy button both copy: use the button next to the link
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
  await expect(skeleton.locator('div').first()).toHaveCSS('animation-name', 'none'); // prefers-reduced-motion; retried, one skeleton may be replacing another
  await page.getByRole('link', { name: 'Reyting' }).click();
  await expect(page.getByText(/· Sen/)).toBeVisible();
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
const toHistory = async (page: import('@playwright/test').Page) => { await page.goto(`/${launchHash()}`); await page.locator('nav a').nth(4).click(); await page.locator('main').getByRole('button', { name: /^Hamyon/ }).click(); await page.getByRole('button', { name: 'Hamyon tarixi' }).click(); }; // profile row 'Hamyon' -> wallet -> history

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
  await expect(page.getByText('Xush kelibsan bonusi')).toBeVisible();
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

// ARCHA.51c retention: daily gift, daily tasks, referral numbers. The server decides the day and the progress; these specs prove what the screen sends and shows.
import { DAILY, REFERRALS } from './harness.ts';
const homeWithTasks = (extra: Record<string, { status?: number; json: unknown; delayMs?: number } | (() => { status?: number; json: unknown; delayMs?: number })> = {}) => ({
  ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/daily': { json: DAILY }, 'GET /v1/me/referrals': { json: REFERRALS }, 'GET /v1/me/balance': { json: { balance: 3 } }, ...extra,
});

test('tasks: Home shows the gift button, one tap opens the screen with gift, three tasks and counts-only referral numbers', async ({ page }) => {
  await mockApi(page, homeWithTasks());
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('home-tasks').click();
  await expect(page.getByRole('heading', { name: 'Vazifalar', level: 1 })).toBeVisible();
  await expect(page.getByTestId('daily-gift')).toContainText('Ketma-ket kunlar: 2');
  await expect(page.getByTestId('daily-gift')).toContainText('3-kunda +1 qo\'shimcha ball');
  await expect(page.getByTestId('task-guess_1')).toHaveAttribute('data-state', 'claimable');
  await expect(page.getByTestId('task-friends_guessed_3')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('task-wish_1')).toHaveAttribute('data-state', 'claimed');
  await expect(page.getByTestId('task-guess_1')).toContainText("1 ta do'stingning archangdagi savollarga javob ber");
  await expect(page.getByTestId('task-guess_1')).toContainText('Qanday bajaraman?');
  await expect(page.getByTestId('task-guess_1').getByRole('button', { name: "Do'stlar archasini ko'rish" })).toBeVisible();
  const ref = page.getByTestId('referrals');
  await expect(ref).toContainText('12'); await expect(ref).toContainText('5'); await expect(ref).toContainText('Faqat sonlar');
  await expect(ref).toContainText('Archangdagi savollarga javob berganlar');
  await expect(ref.getByRole('button', { name: "Do'stni taklif qilish" })).toBeVisible();
  await expect(ref.locator('[data-name="tasks.invite-reward"]')).toContainText('1 ball');
});

test('gift: one claim sends one POST even on a double tap, shows the points and the claimed state', async ({ page }) => {
  let claimed = false;
  const seen = await mockApi(page, homeWithTasks({
    'GET /v1/me/daily': () => ({ json: claimed ? { ...DAILY, gift: { ...DAILY.gift, claimed: true, claimable: false, streak: 3 } } : DAILY }),
    'POST /v1/me/daily/gift': () => { claimed = true; return { status: 201, delayMs: 300, json: { points: 2, bonus: 1, streak: 3, day: '2026-12-15', paid: true, balance: 5 } }; },
  }));
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('home-tasks').click();
  const btn = page.getByRole('button', { name: "Sovg'ani olish" });
  await btn.dblclick();
  await expect(page.getByText('+2 ball! Ketma-ket kunlar: 3').first()).toBeVisible();
  await expect(page.getByTestId('daily-gift')).toContainText('✓ Olingan');
  expect(seen.posts.filter((p) => p.path === '/v1/me/daily/gift')).toHaveLength(1);
});

test('gift: already claimed (409) and too soon after a zone change (429) show a plain message and refresh the state; no balance is invented', async ({ page }) => {
  let answer = { status: 409, json: { error: 'ALREADY_CLAIMED' } as unknown };
  const seen = await mockApi(page, homeWithTasks({ 'POST /v1/me/daily/gift': () => answer }));
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('home-tasks').click();
  await page.getByRole('button', { name: "Sovg'ani olish" }).click();
  await expect(page.getByText('Bu allaqachon bajarilgan.').first()).toBeVisible();
  answer = { status: 429, json: { error: 'CLAIM_TOO_SOON' } };
  await page.getByRole('button', { name: "Sovg'ani olish" }).click();
  await expect(page.getByText('So\'rovlar juda tez-tez yuborilyapti. Birozdan keyin urinib ko\'r.').first()).toBeVisible();
  expect(seen.posts.filter((p) => p.path === '/v1/me/daily/gift')).toHaveLength(2);
});

test('gift: without a tree the screen asks for one instead of offering a claim that would fail', async ({ page }) => {
  await mockApi(page, homeWithTasks({ 'GET /v1/me/daily': { json: { ...DAILY, gift: { ...DAILY.gift, claimable: false, needsTree: true } } } }));
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('home-tasks').click();
  await expect(page.getByText('Sovg\'a olish uchun avval archa yarat.')).toBeVisible();
  await expect(page.getByRole('button', { name: "Sovg'ani olish" })).toHaveCount(0);
});

test('task: claim sends the code once, ledger down (paid:false) says the points will arrive, a task that is not complete has no button', async ({ page }) => {
  let claimed = false;
  const seen = await mockApi(page, homeWithTasks({
    'GET /v1/me/daily': () => ({ json: claimed ? { ...DAILY, tasks: DAILY.tasks.map((t) => (t.code === 'guess_1' ? { ...t, state: 'claimed' } : t)) } : DAILY }),
    'POST /v1/me/daily/tasks/claim': () => { claimed = true; return { status: 201, delayMs: 300, json: { points: 1, code: 'guess_1', day: '2026-12-15', paid: false, balance: null } }; },
  }));
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('home-tasks').click();
  await expect(page.getByTestId('task-friends_guessed_3').getByRole('button', { name: '+1 ballni olish' })).toHaveCount(0);
  await page.getByTestId('task-guess_1').getByRole('button', { name: '+1 ballni olish' }).dblclick();
  await expect(page.getByText('Sovg\'a saqlandi, ball tez orada qo\'shiladi.').first()).toBeVisible();
  await expect(page.getByTestId('task-guess_1')).toHaveAttribute('data-state', 'claimed');
  expect(seen.posts.filter((p) => p.path === '/v1/me/daily/tasks/claim').map((p) => p.body)).toEqual([{ code: 'guess_1' }]);
});

test('task: a server that says the task is incomplete (409) or not today\'s (404) is shown as an error, not as a success', async ({ page }) => {
  await mockApi(page, homeWithTasks({ 'POST /v1/me/daily/tasks/claim': { status: 409, json: { error: 'TASK_INCOMPLETE' } } }));
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('home-tasks').click();
  await page.getByTestId('task-guess_1').getByRole('button', { name: '+1 ballni olish' }).click();
  await expect(page.getByText('Hali tayyor emas. Keyinroq qayta urinib ko\'r.').first()).toBeVisible();
  await expect(page.getByTestId('task-guess_1')).toHaveAttribute('data-state', 'claimable');
});

test('tasks: loading shows the skeleton, a failing server shows the error state with retry that recovers', async ({ page }) => {
  let fail = true;
  await mockApi(page, homeWithTasks({ 'GET /v1/me/daily': () => (fail ? { status: 500, delayMs: 200, json: { error: 'INTERNAL' } } : { json: DAILY }) }));
  await page.goto(`/${launchHash()}`);
  await page.getByTestId('home-tasks').click();
  await expect(page.getByRole('status', { name: 'Yuklanmoqda' }).first()).toBeVisible();
  const retry = page.getByRole('button', { name: /Qayta/ });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  await expect(page.getByTestId('daily-gift')).toBeVisible();
});

test('guess result: the streak and today\'s task progress appear from the server (API-GAPS 12/14)', async ({ page }) => {
  await mockApi(page, {
    ...AUTH, 'GET /v1/trees/me': NO_TREE, 'GET /v1/me/daily': { json: DAILY },
    [`GET /v1/trees/${TREE_ID}`]: { json: { ...TREE, isOwner: false } },
    [`GET /v1/trees/${TREE_ID}/quiz`]: { json: { treeId: TREE_ID, title: 'x', alreadyGuessed: false, questions: bank.map((q) => ({ position: q.id - 1, ...q })) } },
    'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } },
    [`POST /v1/trees/${TREE_ID}/guess`]: { status: 201, json: { score: 8, correctAnswers: [], level: 'plain', guessCount: 3 } },
  });
  await page.goto(`/${launchHash(`tree_${TREE_ID}`)}`);
  await page.getByRole('button', { name: 'Boshlash' }).click();
  for (let n = 1; n <= 10; n++) { await page.getByRole('radio', { name: 'd' }).click(); await page.getByRole('button', { name: /^(Keyingi|Tayyor)$/ }).click(); }
  await page.getByRole('button', { name: 'Sharimni osish' }).click();
  await page.getByRole('button', { name: 'Ochish' }).click();
  await expect(page.getByText('Ketma-ket kunlar: 2')).toBeVisible();
  await expect(page.getByTestId('result-tasks')).toContainText('Bugungi vazifalar: 2/3');
});

const BOARD_ME = { category: 'points', period: 'today', computedAt: '2026-12-15T10:05:00Z', me: { rank: 12, score: 3, treeId: TREE_ID, title: 'Anvarning archasi', listed: true },
  entries: [{ rank: 1, treeId: TREE_ID.replace('1111', '2222'), title: 'Sevaraning archasi', level: 'plain', ownerName: 'Sevara', guessCount: 9, isMe: false }] };

test('leaderboard: period and category are separate filters, own rank stays pinned, the how-it-counts sheet opens', async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/leaderboard': { json: BOARD_ME } });
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/v1/leaderboard')) asked.push(new URL(r.url()).search); });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('link', { name: 'Reyting' }).click();
  const mine = page.getByTestId('my-rank');
  await expect(mine).toHaveText("12-o'rin · 3 ta shar");
  await page.getByRole('radio', { name: 'Hafta' }).click();
  await page.getByRole('radio', { name: "Sovg'alar" }).click();
  await expect.poll(() => asked.at(-1)).toBe('?category=gifts&period=week&limit=50');
  await expect(page.getByRole('radio', { name: 'Hafta' })).toBeChecked();   // changing the category keeps the period
  await expect(mine).toBeInViewport();                                       // pinned: visible without scrolling the list
  await page.getByRole('button', { name: 'Ballar qanday hisoblanadi' }).click();
  await expect(page.getByRole('dialog')).toContainText('(1, 2, 2, 4)');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('leaderboard negative: a user without a tree is told how to join, and a failed load offers a retry', async ({ page }) => {
  let fail = true;
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/leaderboard': () => (fail ? { status: 409, json: { error: 'REGION_REQUIRED' } } : { json: { ...BOARD_ME, me: { rank: null, score: 0, treeId: null, title: null, listed: false } } }) });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('link', { name: 'Reyting' }).click();
  await expect(page.getByRole('button', { name: 'Qayta urinish' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Qayta urinish' }).click();
  await expect(page.getByTestId('my-rank')).toHaveText('Reytingga kirish uchun archa yarat');
});

test('share sheet: QR code, channel post, and a story picture that is a real 1080x1920 PNG', async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE } });
  await page.addInitScript(() => { (window as unknown as { __opened: string[] }).__opened = []; window.open = ((u: string) => { (window as unknown as { __opened: string[] }).__opened.push(u); return {} as Window; }) as typeof window.open; });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Do\'stlarga yuborish' }).first().click();
  const qr = page.getByRole('img', { name: 'Archa havolasining QR-kodi' });
  await expect(qr).toBeVisible();
  expect(((await qr.locator('path').getAttribute('d')) ?? '').length).toBeGreaterThan(200);
  await page.getByRole('button', { name: 'Kanalimga joylash' }).click();
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  expect(opened[0]).toContain('https://t.me/share/url?url=' + encodeURIComponent(`https://t.me/archajon_test_bot?startapp=tree_${TREE_ID}`));
  await page.getByRole('button', { name: 'Hikoya uchun rasm' }).click();
  const pic = page.getByRole('img', { name: 'Hikoya uchun rasm' });
  await expect(pic).toBeVisible();
  const head = await pic.evaluate(async (img) => { const b = new Uint8Array(await (await fetch((img as HTMLImageElement).src)).arrayBuffer()); const v = new DataView(b.buffer); return { sig: [...b.slice(0, 8)], w: v.getUint32(16), h: v.getUint32(20), size: b.length }; });
  expect(head.sig).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect([head.w, head.h]).toEqual([1080, 1920]);
  expect(head.size).toBeGreaterThan(5000);
  await expect(page.getByText('Telegram uni u yerga o\'zi joylay olmaydi.', { exact: false })).toBeVisible();   // the honest limit is on screen
});

test('share picture negative: no canvas -> an error message, no broken image', async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE } });
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Do\'stlarga yuborish' }).first().click();
  await page.getByRole('button', { name: 'Hikoya uchun rasm' }).click();
  await expect(page.getByText('Rasm yaratib bo\'lmadi').first()).toBeVisible();
  await expect(page.getByRole('img', { name: 'Hikoya uchun rasm' })).toHaveCount(0);
});

test('home shows the level progress; deleting a tree warns about data loss and cancel deletes nothing', async ({ page }) => {
  const seen = await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, [`DELETE /v1/trees/${TREE_ID}`]: { json: { deleted: true } } });
  await page.goto(`/${launchHash()}`);
  await expect(page.getByTestId('level-progress')).toContainText("Kumush bosqichiga yana 1 do'st");   // TREE has 2 friends: 1 more for Silver (3)
  await expect(page.getByRole('progressbar', { name: 'Archa darajasi progressi' })).toHaveAttribute('aria-valuenow', '2');
  await page.getByRole('button', { name: 'Archa sozlamalari' }).click();
  await page.getByRole('button', { name: "Archani o'chirish" }).click();
  await expect(page.getByRole('alert')).toContainText('Diqqat: 2 ta shar');
  await page.getByRole('button', { name: 'Bekor qilish' }).click(); // the confirm dialog's cancel (coral dialog, Stitch 23)
  expect(seen.posts.filter((p) => p.path.includes('/trees'))).toEqual([]);
  await expect(page.getByRole('heading', { name: 'Archa sozlamalari' })).toBeVisible();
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
  await expect(page.getByText("Dilnoza osgan sharni o'chirasanmi?", { exact: false })).toBeVisible();
  expect(seen.posts.filter((x) => x.path !== '/v1/auth')).toEqual([]);   // nothing sent before the confirm
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  await expect(page.getByText("Dilnoza ning shari o'chirildi")).toBeVisible();
  await expect(page.getByRole('button', { name: /Dilnoza · 8/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Qaytarish' }).click();
  await expect(page.getByText('Shar qaytarildi', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Dilnoza · 8/ })).toBeVisible();
  expect(seen.posts.map((p) => p.path).filter((x) => x !== '/v1/auth')).toEqual(['/v1/guesses/41', '/v1/guesses/41/restore']); // delete then restore
});

for (const [name, code, status, text] of [['a delete', 'FORBIDDEN', 403, "Bu amalni bajarishga ruxsating yo'q."], ['an expired restore', 'RESTORE_EXPIRED', 410, 'Muddati tugagan.']] as const) test(`guess ${name} shows the API error`, async ({ page }) => {
  await mockApi(page, { ...AUTH, 'GET /v1/me/balance': { json: { balance: 0 } }, 'GET /v1/trees/me': { json: OWNER },
    'DELETE /v1/guesses/41': code === 'FORBIDDEN' ? { status, json: { error: code } } : { json: { deleted: true } },
    'POST /v1/guesses/41/restore': { status, json: { error: code } } });
  await openBauble(page);
  await page.getByRole('button', { name: 'Tasdiqlash' }).click();
  if (code === 'RESTORE_EXPIRED') await page.getByRole('button', { name: 'Qaytarish' }).click();
  await expect(page.getByText(text, { exact: true })).toBeVisible();
});

test('AI result: report with a reason; an API error is shown and the sheet stays', async ({ page }) => {
  let fail = true;
  const seen = await mockApi(page, { ...AUTH, 'GET /v1/trees/me': { json: TREE }, 'GET /v1/me/balance': { json: { balance: 0 } }, 'GET /v1/me': { json: { id: 7, firstName: 'Anvar', username: null, region: null, languageCode: 'uz', hasTree: true } }, 'GET /v1/jobs/j1': { json: { id: 'j1', kind: 'poem', state: 'done', createdAt: '2026-12-14T10:00:00Z', finishedAt: '2026-12-14T10:01:00Z', text: 'Archa yonadi', hasFile: false, refunded: false } }, 'GET /v1/jobs': { json: { jobs: [{ id: 'j1', kind: 'poem', state: 'done', createdAt: '2026-12-14T10:00:00Z', finishedAt: '2026-12-14T10:01:00Z', text: 'Archa yonadi', hasFile: false, refunded: false }], nextCursor: null } },
    'POST /v1/content-reports': () => (fail ? { status: 404, json: { error: 'NOT_FOUND' } } : { status: 201, json: { id: 1, created: true } }) });
  await page.addInitScript(() => localStorage.setItem('archajon.jobs', '["j1"]'));
  await page.goto(`/${launchHash()}`);
  await page.locator('nav a').nth(4).click(); await page.locator('main').getByRole('button', { name: /^AI studiya/ }).click(); await page.getByRole('button', { name: 'Yaratilganlar' }).click(); // profile row -> AI hub -> the person's own jobs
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
