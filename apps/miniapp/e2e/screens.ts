import type { Page } from '@playwright/test';
import { AUTH, TREE, TREE_ID, bank, launchHash, mockApi, onboarded } from './harness.ts';

// The screen catalogue used by the visual-regression and accessibility specs: how to reach each key screen with the mocked Telegram + API.
const NO_TREE = { status: 404, json: { error: 'NOT_FOUND' } };
const LONG_TREE = { ...TREE, title: 'Новогодняя ёлка Александры Константиновны', ownerName: 'Александра', guessCount: 5,
  ornaments: [{ displayName: 'Dilnoza', score: 9, slot: 0 }, { displayName: 'Александра-Константиновна', score: 10, slot: 1 }, { displayName: 'Jasur', score: 7, slot: 2 }, { displayName: 'Malika', score: 5, slot: 3 }, { displayName: 'Anonim', score: 3, slot: 4 }] };
const BOARD = { scope: 'day', computedAt: null, entries: [
  { rank: 1, treeId: TREE_ID, title: 'Новогодняя ёлка Александры Константиновны', level: 'plain', ownerName: 'Александра', guessCount: 12, isMe: false },
  { rank: 2, treeId: TREE_ID.replace('1111', '2222'), title: 'Anvarning archasi', level: 'plain', ownerName: 'Anvar', guessCount: 9, isMe: true },
  { rank: 3, treeId: TREE_ID.replace('1111', '3333'), title: 'Sevaraning archasi', level: 'plain', ownerName: 'Sevara', guessCount: 7, isMe: false },
  { rank: 4, treeId: TREE_ID.replace('1111', '4444'), title: 'Tree four', level: 'plain', ownerName: 'Jasur', guessCount: 3, isMe: false }] };
const QUIZ = { treeId: TREE_ID, title: 'x', alreadyGuessed: false, questions: bank.map((q) => ({ position: q.id - 1, ...q })) };
const OWNED = { ...AUTH, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/leaderboard': { json: BOARD } };

const accent = (page: Page) => page.locator('button[data-variant=accent]');
async function answerQuestions(page: Page, n: number) {
  for (let i = 0; i < n; i++) { await page.getByRole('radio').first().click(); await accent(page).click(); }
}

/** `freshLang`: the language step must still be pending (no stored language), so only the Uzbek look exists for it. */
export interface ShotScreen { name: string; open: (page: Page) => Promise<void>; freshLang?: boolean }
export const SCREENS: ShotScreen[] = [
  { name: 'language', freshLang: true, open: async (p) => { await mockApi(p, { ...AUTH, 'GET /v1/trees/me': NO_TREE }); await p.goto(`/${launchHash()}`); await p.getByRole('radio').first().waitFor(); } },
  { name: 'consent', open: async (p) => { await mockApi(p, { ...AUTH, 'GET /v1/trees/me': NO_TREE }); await p.goto(`/${launchHash()}`); await p.getByRole('checkbox').first().waitFor(); } },
  { name: 'home-empty', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE }); await p.goto(`/${launchHash()}`); await accent(p).waitFor(); } },
  { name: 'home-tree', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); } },
  { name: 'create-question', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank } } }); await p.goto(`/${launchHash()}`); await accent(p).click(); await p.locator('button[data-variant=ghost]').first().click(); await answerQuestions(p, 2); await p.getByRole('radio').first().waitFor(); } },
  { name: 'create-preview', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank } } }); await p.goto(`/${launchHash()}`); await accent(p).click(); await p.locator('button[data-variant=ghost]').first().click(); await answerQuestions(p, 10); await p.locator('input').waitFor(); } },
  { name: 'guess-name', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, [`GET /v1/trees/${TREE_ID}`]: { json: { ...LONG_TREE, isOwner: false } }, [`GET /v1/trees/${TREE_ID}/quiz`]: { json: QUIZ }, 'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } } }); await p.goto(`/${launchHash(`tree_${TREE_ID}`)}`); await accent(p).click(); await answerQuestions(p, 10); await p.locator('input').waitFor(); } },
  { name: 'guess-result', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, [`GET /v1/trees/${TREE_ID}`]: { json: { ...LONG_TREE, isOwner: false } }, [`GET /v1/trees/${TREE_ID}/quiz`]: { json: QUIZ }, 'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } }, [`POST /v1/trees/${TREE_ID}/guess`]: { status: 201, json: { score: 9, correctAnswers: [], level: 'plain', guessCount: 5 } } }); await p.goto(`/${launchHash(`tree_${TREE_ID}`)}`); await accent(p).click(); await answerQuestions(p, 10); await accent(p).click(); await p.getByTestId('confetti').waitFor({ state: 'attached' }); } },
  { name: 'board', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('nav a').nth(1).click(); await p.getByRole('listitem').first().waitFor(); } },
  { name: 'store', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('nav a').nth(2).click(); await p.getByRole('listitem').first().waitFor(); } },
  { name: 'maintenance', open: async (p) => { await onboarded(p); await mockApi(p, { ...AUTH, 'GET /v1/trees/me': { status: 503, json: { error: 'NOT_CONFIGURED' } } }); await p.goto(`/${launchHash()}`); await accent(p).waitFor(); } },
];

/** Theme + language for one run; an init script, so it applies before the app reads storage. */
export async function chooseLook(page: Page, theme: 'dark' | 'light', lang: 'uz' | 'ru' | 'en', storeLang = true) {
  await page.addInitScript(([th, lg, st]) => { localStorage.setItem('archajon.theme', th!); if (st === '1') localStorage.setItem('archajon.lang', lg!); }, [theme, lang, storeLang ? '1' : '0']);
}
