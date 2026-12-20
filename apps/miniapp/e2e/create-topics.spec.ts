import { expect, test } from '@playwright/test';
import { AUTH, TREE, TREE_ID, launchHash, mockApi, onboarded } from './harness.ts';
import { chooseLook } from './screens.ts';

// Owner decisions 24-28 (2026-12-19): the topic list on the night scene, new topics, a sample question per row, "another question",
// editing a question, the question bank (strip + full list with a search), "own" opens the editor, questions in the app's language.
const NO_TREE = { status: 404, json: { error: 'NOT_FOUND' } };
const bank30 = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, body: `Bank savoli ${i + 1}?`, options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`] }));

test('topics: 11 rows with emoji, a sample question from the bank and a "Yangi" badge on the 5 new ones; questions come in the app language', async ({ page }) => {
  await chooseLook(page, 'dark', 'kk');
  await onboarded(page);
  const asked: string[] = [];
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank30 } } });
  page.on('request', (r) => { if (r.url().includes('/v1/questions')) asked.push(new URL(r.url()).searchParams.get('lang') ?? ''); });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: /Шыршамды жасау|Archamni yasash|Create/ }).first().click();
  const rows = page.getByTestId('topic-list').locator('button');
  await expect(rows).toHaveCount(11);
  await expect(rows.first()).toContainText('«Bank savoli 1?»');
  await expect(page.getByTestId('topic-list').getByText('Жаңа')).toHaveCount(5);
  expect(asked.length).toBeGreaterThan(0);
  expect(new Set(asked)).toEqual(new Set(['kk']));   // not Uzbek any more for a Kazakh app
  await page.screenshot({ path: test.info().outputPath('topics.png') });
});

test('question step: another question, a pick from the strip, the full bank with a search, an edit sent as the person\'s own', async ({ page }) => {
  // ~45 actions end to end: on a CI runner each takes ~0.6 s, so the POST came at 29.7 s of the 30 s budget (trace, PR #174); not a hang
  test.slow();
  await onboarded(page);
  let posted: unknown = null;
  await mockApi(page, {
    ...AUTH, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank30 } },
    'POST /v1/trees': (() => ({ status: 201, json: { id: TREE_ID } })),
  });
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/v1/trees')) posted = r.postDataJSON(); });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  await page.getByTestId('topic-list').locator('button').first().click();
  const step = page.getByTestId('question-step');
  await expect(step.getByRole('heading', { name: 'Bank savoli 1?' })).toBeVisible();

  await page.getByTestId('q-shuffle').click();
  await expect(step.getByRole('heading', { name: 'Bank savoli 11?' })).toBeVisible();
  await page.getByTestId('q-strip').locator('button').first().click();
  await expect(step.getByRole('heading', { name: 'Bank savoli 12?' })).toBeVisible();
  await page.getByTestId('q-bank-all').click();
  await page.getByRole('dialog').getByRole('textbox').fill('savoli 25');
  await expect(page.getByTestId('q-bank-list').locator('button')).toHaveCount(1);
  await page.getByTestId('q-bank-list').locator('button').click();
  await expect(step.getByRole('heading', { name: 'Bank savoli 25?' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('question-step.png') });

  await page.getByRole('radio').nth(1).click();
  await page.getByTestId('q-edit').click();
  await page.locator('#q-body').fill('Sevimli taoming qaysi?');
  await page.getByRole('textbox', { name: '1-variant' }).fill('Osh');
  await page.screenshot({ path: test.info().outputPath('editor.png') });
  await page.getByRole('button', { name: 'Saqlash' }).click();
  await expect(step.getByRole('heading', { name: 'Sevimli taoming qaysi?' })).toBeVisible();
  for (let i = 0; i < 10; i++) {
    if (i > 0) await page.getByRole('radio').first().click();
    await page.getByRole('button', { name: 'Keyingi' }).click();
  }
  await page.locator('#tree-title').fill('Archam');
  await page.getByRole('button', { name: 'Archani yaratish' }).click();
  await expect.poll(() => posted).not.toBeNull();
  const body = posted as { topic: string; questions: Record<string, unknown>[] };
  expect(body.topic).toBe('friends');
  expect(body.questions[0]).toEqual({ body: 'Sevimli taoming qaysi?', options: ['Osh', 'b24', 'c24', 'd24'], correct: 1 });
  expect(body.questions[1]).toMatchObject({ questionId: 2 });
});

test('"own": the editor opens on every question', async ({ page }) => {
  await onboarded(page);
  await mockApi(page, { ...AUTH, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank30 } } });
  await page.goto(`/${launchHash()}`);
  await page.getByRole('button', { name: 'Archamni yasash' }).click();
  await page.getByTestId('topic-list').locator('button').last().click();
  await expect(page.getByTestId('q-editor')).toBeVisible();
  void TREE;
});
