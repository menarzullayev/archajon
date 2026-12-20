import type { Page } from '@playwright/test';
import { DICTS, type Key, type Lang } from '@archajon/shared/i18n';
import { LOOKS, LOOK_CATEGORIES, LOOK_DEFAULTS, lookItemId, ownsLook } from '@archajon/shared/looks';
import { LOOK_PRICES } from '@archajon/shared/prices';
import { AUTH, DAILY, REFERRALS, TREE, TREE_ID, bank, e2eMode, launchHash, mockApi, onboarded } from './harness.ts';

// The screen catalogue used by the visual-regression and accessibility specs: how to reach each key screen with the mocked Telegram + API.
const NO_TREE = { status: 404, json: { error: 'NOT_FOUND' } };
const LONG_TREE = { ...TREE, title: 'Новогодняя ёлка Александры Константиновны', ownerName: 'Александра', guessCount: 5,
  ornaments: [{ displayName: 'Dilnoza', score: 9, slot: 0 }, { displayName: 'Александра-Константиновна', score: 10, slot: 1 }, { displayName: 'Jasur', score: 7, slot: 2 }, { displayName: 'Malika', score: 5, slot: 3 }, { displayName: 'Anonim', score: 3, slot: 4 }] };
const OWNER_TREE = { ...LONG_TREE, ornaments: LONG_TREE.ornaments.map((o, i) => ({ id: 100 + i, ...o })) };
/** The API never sends 5 friends with the plain level (levelFor(5) = silver): the achievements screen gets a consistent plain tree with 2 friends.
 *  A silver tree would open the tier moment on the home screen first. */
const ACH_TREE = { ...LONG_TREE, guessCount: 2 };
const BOARD = { category: 'points', period: 'today', computedAt: '2026-12-15T10:05:00Z', me: { rank: 12, score: 3, treeId: TREE_ID.replace('1111', '2222'), title: 'Anvarning archasi', listed: true }, entries: [
  { rank: 1, treeId: TREE_ID, title: 'Новогодняя ёлка Александры Константиновны', level: 'plain', ownerName: 'Александра', guessCount: 12, isMe: false },
  { rank: 2, treeId: TREE_ID.replace('1111', '2222'), title: 'Anvarning archasi', level: 'plain', ownerName: 'Anvar', guessCount: 9, isMe: true },
  { rank: 3, treeId: TREE_ID.replace('1111', '3333'), title: 'Sevaraning archasi', level: 'plain', ownerName: 'Sevara', guessCount: 7, isMe: false },
  { rank: 4, treeId: TREE_ID.replace('1111', '4444'), title: 'Tree four', level: 'plain', ownerName: 'Jasur', guessCount: 3, isMe: false }] };
const QUIZ = { treeId: TREE_ID, title: 'x', alreadyGuessed: false, questions: bank.map((q) => ({ position: q.id - 1, ...q })) };
export const FEED = { json: { events: [
  { kind: 'tree_created', name: 'Dilnoza', region: 'samarqand', at: '2026-12-20T09:00:00Z' },
  { kind: 'tree_created', name: null, region: null, at: '2026-12-20T08:00:00Z' },
  { kind: 'friends_milestone', name: 'Jasur', region: 'toshkent_sh', count: 5, at: '2026-12-20T07:00:00Z' },
] } };
const lookCatalog = (owned: string[], pro = false) => LOOK_CATEGORIES.flatMap((category) => LOOKS[category].map((i) => {
  const price = i.tier === 'free' ? { stars: 0, points: 0 } : LOOK_PRICES[i.tier];
  return { category, id: i.id, itemId: lookItemId(category, i.id), tier: i.tier, stars: price.stars, points: price.points, owned: ownsLook(owned, pro, category, i.id) };
}));
/** Tree workshop (owner decisions 30, 31): the catalogue with one bought look so the snapshot shows both badges. */
const LOOKS_API = { 'GET /v1/looks': { json: { items: lookCatalog(['look_star_beacon']), look: LOOK_DEFAULTS, pro: false } } };
/** The night globe's dots (owner decision 38): city-level counts per region, the viewer's own region in `me`. */
const PLACES = { json: { places: [{ region: 'toshkent_sh', trees: 120, score: 400 }, { region: 'samarqand', trees: 42, score: 130 }, { region: 'buxoro', trees: 3, score: 5 }], me: { region: 'samarqand' } } };
const OWNED = { ...AUTH, 'GET /v1/jobs/availability': { json: { kinds: { poem: true, ai_image: true, ai_video: true, greeting_video: true } } }, ...LOOKS_API, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/leaderboard': { json: BOARD }, 'GET /v1/stats': { json: { players: 12480, days: 13 } }, 'GET /v1/feed/recent': FEED };
/** Onboarding v2: the server has neither the terms nor an age (a new person); the first screen opens without them. */
const GATE_CLOSED = { json: { required: { terms: '2026-12-16', privacy: '2026-12-16', marketing: 'v1' }, consents: { terms: null, privacy: null, marketing: null }, accepted: false, age: { band: null, allowed: false } } };
const NEWBIE = { json: { id: 7, firstName: 'Anvar', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false } };

const accent = (page: Page) => page.locator('button[data-variant=accent]');
async function answerQuestions(page: Page, n: number) {
  for (let i = 0; i < n; i++) { await page.getByRole('radio').first().click(); await accent(page).click(); }
}

const ME = { id: 7, firstName: 'Anvar', username: 'anvar', region: 'samarqand', languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true };
const JOB = { id: 'j1', kind: 'poem', state: 'done', createdAt: '2026-12-14T10:00:00Z', finishedAt: '2026-12-14T10:01:00Z', text: "Archa yonadi, qor yog'adi,\nYangi yil quvonch olib keladi.", hasFile: false, refunded: false };
const EXTRA: Record<string, { status?: number; json: unknown }> = {
  'GET /v1/me': { json: ME },
  'GET /v1/me/entitlements': { json: { pro: { active: false }, items: [] } },
  'GET /v1/me/export': { json: { exports: [{ id: 'e1', status: 'ready', requestedAt: '2026-12-14T10:00:00Z', readyAt: '2026-12-14T10:05:00Z', expiresAt: null }] } },
  'GET /v1/me/deletion': { json: { status: 'none' } },
  'GET /v1/me/moderation': { json: { actions: [{ id: 1, kind: 'warning', targetKind: 'tree', reason: 'spam', expiresAt: null, createdAt: '2026-12-10T00:00:00Z', appealStatus: null }] } },
  'GET /v1/trees/me/letters': { json: { letters: [{ id: 1, opened: true, body: 'Yangi yil muborak! Sog\'lik va baxt tilayman.', authorName: 'Dilnoza', hintLetter: 'D', createdAt: '2026-12-14T10:00:00Z' }, { id: 2, opened: false, hintLetter: 'J', createdAt: '2026-12-14T11:00:00Z' }] } },
  'GET /v1/jobs/j1': { json: JOB },
  'GET /v1/jobs': { json: { jobs: [JOB], nextCursor: null } }, // the history list (Stitch 63) comes from the API now
  'GET /v1/me/transactions': { json: { transactions: [{ id: 5, delta: 25, balanceAfter: 40, reason: 'purchase_pack', chargeId: 'ch_ABCDEFGHIJ123456', createdAt: '2026-12-15T10:00:00Z' }, { id: 4, delta: -3, balanceAfter: 15, reason: 'spend_ai_image', chargeId: null, createdAt: '2026-12-14T10:00:00Z' }, { id: 3, delta: 5, balanceAfter: 18, reason: 'referral', chargeId: null, createdAt: '2026-12-13T10:00:00Z' }], nextCursor: 3 } },
  'GET /v1/me/payments': { json: { payments: [{ id: 9, stars: 19, points: 5, requested: false, createdAt: '2026-12-15T10:00:00Z' }, { id: 8, stars: 35, points: 10, requested: true, createdAt: '2026-12-14T10:00:00Z' }], nextCursor: null } },
};
/** Home with a tree -> profile tab -> row `row` (index in the list; labels differ per language). */
// the profile page is grouped rows now (Stitch 53): pick a row by its Uzbek label, in the order the tests used to count them
const PROFILE_ROWS: Key[] = ['uiWalletTitle', 'uiAiTitle', 'uiAchTitle', 'uiRegionTitle', 'uiLanguage', 'uiDataTitle', 'uiHelpTitle', 'uiAboutTitle', 'uiBlockedTitle'];
const rowLabel = async (p: Page, row: number) => DICTS[(await p.locator('html').getAttribute('lang')) as Lang][PROFILE_ROWS[row]!]; // the row text in the page's own language
const profileRow = (row: number | null, ready: string, tree: typeof LONG_TREE = LONG_TREE) => async (p: Page) => {
  await onboarded(p);
  await p.addInitScript(() => localStorage.setItem('archajon.jobs', '["j1"]'));
  await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/me': { json: tree } });
  await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor();
  await p.locator('nav a').nth(4).click();
  if (row !== null) {
    await p.locator('main').getByRole('button', { name: new RegExp(`^${await rowLabel(p, row)}`) }).click();
    // leave the profile before looking for the target's marker: a loose marker ('h1', 'main ul button') would match the profile itself
    await p.waitForURL((u) => u.pathname !== '/profile');
  }
  if (ready === '@title' && row !== null) await p.getByRole('heading', { level: 1, name: new RegExp(`^${await rowLabel(p, row)}`) }).waitFor();
  else await p.locator(ready).first().waitFor();
};
const afterWallet = (n: number, ready: string) => async (p: Page) => { await profileRow(0, 'h1')(p); await p.locator('main ul button').nth(n).click(); await p.waitForURL((u) => u.pathname !== '/wallet'); await p.locator(ready).first().waitFor(); };

/** `freshLang`: the language step must still be pending (no stored language), so only the Uzbek look exists for it. */
/** `night`: the screen is on the Archa tab, a night scene that is dark whatever look was chosen (2026-12-19). */
export interface ShotScreen { name: string; open: (page: Page) => Promise<void>; freshLang?: boolean; night?: boolean }
export const SCREENS: ShotScreen[] = [
  // the full consent screen is what a person WITH a tree sees when a new version of the terms must be accepted
  { name: 'consent', open: async (p) => { await mockApi(p, { ...AUTH, 'GET /v1/me/consents': GATE_CLOSED, 'GET /v1/me': { json: { ...NEWBIE.json, hasTree: true } } }); await p.goto(`/${launchHash()}`); await p.getByRole('checkbox').first().waitFor(); } },
  // a new person: the first screen, then the terms and age in a sheet at "make my tree"
  { name: 'gate-sheet', night: true, open: async (p) => { await mockApi(p, { ...AUTH, 'GET /v1/me/consents': GATE_CLOSED, 'GET /v1/me': NEWBIE, 'GET /v1/stats': { json: { players: 12480, days: 13 } } }); await p.goto(`/${launchHash()}`); await accent(p).click(); await p.getByRole('dialog').waitFor(); } },
  // the sample chip is disabled while the intro plays, so wait for the screen's own readiness (panel + tree-ready texts) instead
  { name: 'home-empty', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE }); await p.goto(`/${launchHash()}`); await accent(p).waitFor(); await p.getByTestId('sample-tree').waitFor(); await p.getByRole('timer').waitFor(); await p.getByTestId('places-count').waitFor(); } },
  { name: 'home-tree', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); } },
  { name: 'create-topics', night: true, open: async (p) => { await onboarded(p); await p.clock.setFixedTime(new Date('2026-12-21T12:00:00Z')); await mockApi(p, { ...OWNED, 'GET /v1/me': { json: { id: 7, createdAt: Date.parse('2026-12-01T00:00:00Z'), firstName: 'Anvar', username: null, region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: false, draftAnswered: null, invitedBy: null, hidePhoto: false, look: {} } }, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank } } }); await p.goto(`/${launchHash()}`); await accent(p).click(); await p.getByTestId('topic-list').locator('button').first().waitFor(); } },
  { name: 'create-question', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank } } }); await p.goto(`/${launchHash()}`); await accent(p).click(); await p.getByTestId('topic-list').locator('button').first().click(); await answerQuestions(p, 2); await p.getByRole('radio').first().waitFor(); } },
  { name: 'create-preview', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: bank } } }); await p.goto(`/${launchHash()}`); await accent(p).click(); await p.getByTestId('topic-list').locator('button').first().click(); await answerQuestions(p, 10); await p.locator('input').waitFor(); } },
  { name: 'guess-name', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, [`GET /v1/trees/${TREE_ID}`]: { json: { ...LONG_TREE, isOwner: false } }, [`GET /v1/trees/${TREE_ID}/quiz`]: { json: QUIZ }, 'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } } }); await p.goto(`/${launchHash(`tree_${TREE_ID}`)}`); await accent(p).click(); await answerQuestions(p, 10); await p.locator('input').waitFor(); } },
  { name: 'guess-result', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, [`GET /v1/trees/${TREE_ID}`]: { json: { ...LONG_TREE, isOwner: false } }, [`GET /v1/trees/${TREE_ID}/quiz`]: { json: QUIZ }, 'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } }, [`POST /v1/trees/${TREE_ID}/guess`]: { status: 201, json: { score: 9, correctAnswers: [], level: 'plain', guessCount: 5 } } }); await p.goto(`/${launchHash(`tree_${TREE_ID}`)}`); await accent(p).click(); await answerQuestions(p, 10); await accent(p).click(); await p.getByTestId('confetti').waitFor({ state: 'attached' }); } },
  { name: 'share-sheet', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await accent(p).click(); await p.locator('svg[role=img]').waitFor(); } },
  { name: 'tasks', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE }, 'GET /v1/me/daily': { json: DAILY }, 'GET /v1/me/referrals': { json: REFERRALS } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.getByTestId('home-tasks').click(); await p.getByTestId('referrals').getByText(String(REFERRALS.opened)).waitFor(); } },
  { name: 'board', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('nav a').nth(1).click(); await p.getByRole('listitem').first().waitFor(); } },
  // the night globe tab (owner decision 38): the Map chip opens the globe, or its list where WebGL is off or motion is reduced (both answer data-testid=globe)
  { name: 'board-map', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE }, 'GET /v1/leaderboard/places': PLACES }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('nav a').nth(1).click(); await p.getByRole('radio', { name: DICTS[(await p.locator('html').getAttribute('lang')) as Lang].uiCatMap }).click(); await p.getByTestId('globe').waitFor(); } },
  { name: 'store', open:async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('nav a').nth(3).click(); await p.getByRole('listitem').first().waitFor(); } },
  // the profile is grouped rows (no <ul>): ready = the wallet row is there. 'main ul button' used to match the Home tiles by accident and failed whenever the tab switch was quick
  { name: 'profile', open: async (p) => { await profileRow(null, 'main')(p); await p.locator('main').getByRole('button', { name: new RegExp(`^${await rowLabel(p, 0)}`) }).waitFor(); } },
  { name: 'letters', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('nav a').nth(2).click(); await p.getByRole('listitem').first().waitFor(); } },
  { name: 'wallet', open: profileRow(0, 'main ul button') },
  { name: 'promo', open: afterWallet(1, 'input') },
  { name: 'send-points', open: afterWallet(2, 'input') },
  { name: 'refund', open: afterWallet(3, '[role=radio]') },
  { name: 'pro', open: afterWallet(4, 'button[data-variant=accent]') },
  { name: 'transactions', open: afterWallet(5, 'main ul li') },
  { name: 'ai-hub', open: profileRow(1, 'main ul button') },
  { name: 'ai-history', open: async (p) => { await profileRow(1, 'main ul button')(p); await p.locator('main > div > button').last().click(); await p.getByRole('heading', { name: DICTS[(await p.locator('html').getAttribute('lang')) as Lang].uiAiHistory, level: 1 }).waitFor(); await p.getByRole('listitem').first().waitFor(); } }, // the hub's cards are list items too: wait for the history title first
  { name: 'achievements', open: profileRow(2, 'main ul li', ACH_TREE) },
  { name: 'region', open: profileRow(3, '[role=radio]') },
  { name: 'settings', open: profileRow(4, '[role=radio]') },
  { name: 'workshop', night: true, open: async (p) => { await profileRow(4, '[role=radio]')(p); const lang = (await p.locator('html').getAttribute('lang')) as Lang; await p.locator('main').getByRole('button', { name: new RegExp(`^${DICTS[lang].uiWorkshopTitle}`) }).click(); await p.getByTestId('workshop-preview').waitFor(); } },
  { name: 'data', open: profileRow(5, '@title') },
  { name: 'help', open: profileRow(6, 'h1') },
  { name: 'about', open: profileRow(7, 'main a') },
  // decision 87: a restricted account (the sign-in says so); Profil leads to the status page with the appeal form
  { name: 'blocked', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA, 'POST /v1/auth': { json: { token: 'sess.sig', expiresIn: 3600, restricted: true, user: { id: 7, firstName: 'Anvar', languageCode: 'uz', region: null, isNew: false } } }, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.locator('nav a').nth(4).click(); await p.locator('textarea').waitFor(); } },
  { name: 'own-question', night: true, open: async (p) => { await SCREENS.find((s) => s.name === 'create-question')!.open(p); await p.locator('button[data-variant=text]').filter({ has: p.locator('svg') }).first().click(); await p.locator('#own-body').waitFor(); } }, // a page since Stitch 16, no longer a sheet
  { name: 'tree-settings', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('main button[title]:not([role=switch])').first().click(); await p.getByRole('radio').first().waitFor(); } },
  { name: 'maintenance', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...AUTH, 'GET /v1/trees/me': { status: 503, json: { error: 'NOT_CONFIGURED' } } }); await p.goto(`/${launchHash()}`); await accent(p).waitFor(); } },
];

/** Sheets: how to open each one from a fresh start; the visual spec snapshots them open (dark/light, uz/ru) and runs axe. */
export const SHEETS: { name: string; open: (page: Page) => Promise<void> }[] = [
  { name: 'purchase', open: async (p) => { await SCREENS.find((s) => s.name === 'store')!.open(p); await p.getByRole('listitem').first().getByRole('button').click(); await p.getByRole('dialog').waitFor(); } },
  { name: 'share', open: async (p) => { await SCREENS.find((s) => s.name === 'home-tree')!.open(p); await p.locator('main button[data-variant=accent]').first().click(); await p.getByRole('dialog').waitFor(); } },
  { name: 'guess-delete', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': { json: OWNER_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.getByRole('button', { name: /Александра-Константиновна/ }).click(); await p.getByRole('dialog').locator('button[data-variant=ghost]').first().click(); await p.getByRole('dialog').locator('button[data-variant=accent]').waitFor(); } },
  { name: 'ai-report', open: async (p) => { await SCREENS.find((x) => x.name === 'ai-history')!.open(p); await p.getByRole('listitem').first().getByRole('button').click(); await p.getByText(JOB.text.split('\n')[0]!).waitFor(); await p.locator('main button[data-variant=text]').click(); await p.getByRole('dialog').waitFor(); } },
  { name: 'delete-confirm', open: async (p) => { await SCREENS.find((s) => s.name === 'tree-settings')!.open(p); await p.getByRole('button', { name: DICTS[(await p.locator('html').getAttribute('lang')) as Lang].uiDeleteTree }).click(); await p.getByRole('dialog').waitFor(); } },
];

/** Theme + language for one run; an init script, so it applies before the app reads storage. */
export async function chooseLook(page: Page, theme: 'dark' | 'light', lang: 'uz' | 'ru' | 'en' | 'kk' | 'tg' | 'tr' | 'ar', storeLang = true) {
  await e2eMode(page);
  await page.addInitScript(([th, lg, st]) => {
    localStorage.setItem('archajon.theme', th!); if (st === '1') localStorage.setItem('archajon.lang', lg!);
  }, [theme, lang, storeLang ? '1' : '0']);
}
