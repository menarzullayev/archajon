import { expect, test } from '@playwright/test';
import { AUTH, TREE, TREE_ID, launchHash, mockApi, onboarded } from './harness.ts';

// Idea 1, quick mode: 8 "this or that" questions with two picture cards; a tap answers and the next opens by itself; scores show the true total.
const NO_TREE = { status: 404, json: { error: 'NOT_FOUND' } };
const QUICK = Array.from({ length: 12 }, (_, i) => ({ id: 500 + i, body: `Tez savol ${i + 1}?`, options: ['Choy', 'Kofe'], emojis: ['🍵', '☕'] }));

test('making a quick tree: its own card, 8 taps with no "next" button, the review, and 8 answers sent', async ({ page }) => {
  await onboarded(page);
  const asked: string[] = [];
  const seen = await mockApi(page, { ...AUTH, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: QUICK } }, 'POST /v1/trees': { status: 201, json: { id: TREE_ID } } });
  page.on('request', (r) => { if (r.url().includes('/v1/questions')) asked.push(new URL(r.url()).searchParams.get('topic') ?? ''); });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  await expect(page.getByTestId('topic-quick')).toContainText('8 ta savol · 90 soniya');
  await page.getByTestId('topic-quick').click();
  for (let n = 1; n <= 8; n++) {
    await expect(page.getByRole('heading', { name: `Savol ${n} / 8` })).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Keyingi|Tayyor)$/ })).toHaveCount(0);
    await page.getByRole('radio', { name: n % 2 ? 'Choy' : 'Kofe' }).click();
  }
  await expect(page.locator('[data-name="create.review-item-button"]')).toHaveCount(8);
  await page.getByRole('button', { name: 'Archani yaratish' }).click();
  await expect.poll(() => seen.posts.find((p) => p.path.endsWith('/v1/trees'))?.body).toMatchObject({ topic: 'quick', questions: QUICK.slice(0, 8).map((q, i) => ({ questionId: q.id, correct: (i + 1) % 2 ? 0 : 1 })) });
  expect(asked).toContain('quick');
  expect(seen.posts.some((p) => p.path.endsWith('/draft-progress'))).toBe(false);   // the bot's "N left" is for classic trees
});

test('answering a quick tree: two cards, 8 taps, the result says 7/8', async ({ page }) => {
  await onboarded(page);
  const seen = await mockApi(page, {
    ...AUTH, 'GET /v1/trees/me': NO_TREE,
    [`GET /v1/trees/${TREE_ID}`]: { json: { ...TREE, topic: 'quick', isOwner: false } },
    [`GET /v1/trees/${TREE_ID}/quiz`]: { json: { treeId: TREE_ID, title: 'x', alreadyGuessed: false, questions: QUICK.slice(0, 8).map((q, i) => ({ position: i + 1, ...q })) } },
    'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } },
    [`POST /v1/trees/${TREE_ID}/guess`]: { status: 201, json: { score: 7, correctAnswers: [], level: 'plain', guessCount: 3 } },
  });
  await page.goto(`/${launchHash(`tree_${TREE_ID}`)}`);
  await page.getByRole('button', { name: 'Boshlash' }).click();
  for (let n = 1; n <= 8; n++) {
    await expect(page.getByRole('heading', { name: `Savol ${n} / 8` })).toBeVisible();
    await page.getByRole('radio', { name: 'Kofe' }).click();
  }
  await page.getByRole('button', { name: 'Sharimni osish' }).click();
  await page.getByRole('button', { name: 'Ochish' }).click();
  await expect(page.getByRole('heading', { name: 'Natija: 7 / 8' })).toBeVisible();
  expect(seen.posts.find((p) => p.path.endsWith('/guess'))!.body).toEqual({ answers: Array(8).fill(1), displayName: 'Dilnoza' });
});
