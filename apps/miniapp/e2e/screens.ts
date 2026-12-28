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
/** Quick mode (idea 1): two picture options per question; the longest real option texts, so the two cards are tested at their widest. */
const QUICK_BANK = Array.from({ length: 12 }, (_, i) => ({ id: 500 + i, body: i % 2 ? 'Mashinada Aleksandra-Konstantinovna musiqani qanday tinglaydi?' : 'Dilnoza ertalab nima ichadi?', options: i % 2 ? ['Karnayda baland', 'Quloqchinda, sekin'] : ['Choy', 'Kofe'], emojis: i % 2 ? ['🔊', '🎧'] : ['🍵', '☕'] }));
const QUICK_QUIZ = { treeId: TREE_ID, title: 'x', alreadyGuessed: false, questions: QUICK_BANK.slice(0, 8).map((q, i) => ({ position: i + 1, ...q })) };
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
const OWNED = { ...AUTH, 'GET /v1/me/friends-trees': { json: { played: [{ treeId: '11111111-2222-4333-8444-555555555555', title: 'Do\'stimning archasi', myScore: 7, ownerName: 'Dilshod' }], answeredMe: [{ name: 'Gulnora', score: 9, treeId: '11111111-2222-4333-8444-555555555556' }, { name: 'Anonim', score: 4, treeId: null }] } }, 'GET /v1/jobs/availability': { json: { kinds: { poem: true, ai_image: true, ai_video: true, greeting_video: true } } }, ...LOOKS_API, 'GET /v1/me/balance': { json: { balance: 15 } }, 'GET /v1/leaderboard': { json: BOARD }, 'GET /v1/stats': { json: { players: 12480, days: 13 } }, 'GET /v1/feed/recent': FEED };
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
/** `pending`: a request of this screen never answers on purpose, so the network is never idle. */
/** `night`: the screen is on the Archa tab, a night scene that is dark whatever look was chosen (2026-12-19). */
export interface ShotScreen { name: string; open: (page: Page) => Promise<void>; freshLang?: boolean; night?: boolean; pending?: boolean }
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
  { name: 'guess-result', open: async (p) => { await MORE_SCREENS.find((s) => s.name === 'guess-gift-box')!.open(p); await byName(p, 'guess-gift-box.open-button').click(); await byName(p, 'guess-result.score').waitFor(); } },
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
  { name: 'rounds', open: async (p) => { await profileRow(null, 'main')(p); await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/me': { json: TREE }, [`GET /v1/trees/${TREE_ID}/rounds`]: { json: { origin: TREE_ID as string, rounds: [{ treeId: '11111111-2222-4333-8444-555555555556', round: 2, guessCount: 0, current: true }, { treeId: '11111111-2222-4333-8444-555555555555', round: 1, guessCount: 3, current: false }] } } }); await byName(p, 'profile.rounds-row').click(); await byName(p, 'rounds.list').waitFor(); } },
  { name: 'spin', open: async (p) => { await profileRow(null, 'main')(p); await byName(p, 'profile.spin-row').click(); await byName(p, 'spin.panel').waitFor(); } },
  { name: 'find', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/by-number/:id': { json: { treeId: '11111111-2222-4333-8444-555555555556', title: 'Do\'stimning archasi', guessCount: 4, ownerName: 'Dilshod' } } }); await p.goto(`/${launchHash('find')}`); await byName(p, 'find.screen').waitFor(); } },
  { name: 'friends-trees', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA }); await p.goto(`/${launchHash('friends')}`); await byName(p, 'friends.screen').waitFor(); } },
  { name: 'region', open: profileRow(3, '[role=radio]') },
  { name: 'settings', open: profileRow(4, '[role=radio]') },
  { name: 'workshop', night: true, open: async (p) => { await profileRow(4, '[role=radio]')(p); const lang = (await p.locator('html').getAttribute('lang')) as Lang; await p.locator('main').getByRole('button', { name: new RegExp(`^${DICTS[lang].uiWorkshopTitle}`) }).click(); await p.getByTestId('workshop-preview').waitFor(); } },
  { name: 'data', open: profileRow(5, '@title') },
  { name: 'help', open: profileRow(6, 'h1') },
  { name: 'about', open: profileRow(7, 'main a') },
  // decision 87: a restricted account (the sign-in says so); Profil leads to the status page with the appeal form
  { name: 'blocked', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA, 'POST /v1/auth': { json: { token: 'sess.sig', expiresIn: 3600, restricted: true, user: { id: 7, firstName: 'Anvar', languageCode: 'uz', region: null, isNew: false } } }, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.locator('nav a').nth(4).click(); await p.locator('textarea').waitFor(); } },
  { name: 'own-question', night: true, open: async (p) => { await SCREENS.find((s) => s.name === 'create-question')!.open(p); await p.locator('button[data-variant=text]').filter({ has: p.locator('svg') }).first().click(); await p.locator('#own-body').waitFor(); } }, // a page since Stitch 16, no longer a sheet
  { name: 'tree-settings', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/me': { json: LONG_TREE } }); await p.goto(`/${launchHash()}`); await p.getByTestId('tree').waitFor(); await p.locator('[data-name="home.tree-settings-button"]').click(); await p.getByRole('radio').first().waitFor(); } },
  { name: 'maintenance', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...AUTH, 'GET /v1/trees/me': { status: 503, json: { error: 'NOT_CONFIGURED' } } }); await p.goto(`/${launchHash()}`); await accent(p).waitFor(); } },
];

const LONG_NAME = 'Александра-Константиновна';
const ROOM_ID = TREE_ID.replaceAll('1111', '5555');
const ROOM = { id: ROOM_ID, title: 'Новогодний Тайный Санта нашего отдела', inviteCode: 'AbCdEf1234', budgetNote: null, state: 'open', isOrganizer: true, revealAt: '2027-01-01T00:00:00Z', revealed: false, rounds: 0,
  members: [{ userId: 7, name: 'Anvar', hasWish: true }, { userId: 8, name: LONG_NAME, hasWish: false }, { userId: 9, name: 'Dilnoza', hasWish: true }], myWish: 'Iliq qo\'lqop', myTarget: null, pairs: null, exclusions: [[7, 8]] };
const REVEALED = { ...ROOM, state: 'closed', revealed: true, rounds: 1, myTarget: { name: LONG_NAME, wish: 'Kitob' }, pairs: [{ giver: 'Anvar', target: LONG_NAME, wish: 'Kitob' }, { giver: LONG_NAME, target: 'Dilnoza', wish: null }, { giver: 'Dilnoza', target: 'Anvar', wish: 'Shokolad' }], exclusions: null };
const COMPAT = { id: ROOM_ID, state: 'answering', isInviter: true, partnerName: LONG_NAME, myAnswers: [{ position: 1, answer: 0 }], partnerAnsweredCount: 4, score: null, labels: null };
const SECRET = { createdAt: '2026-12-20T09:00:00Z', closed: false, guessCount: 3, isMine: false, mine: null, revealed: null };
const SECRETS = { secrets: [{ ...SECRET, id: 's1', body: 'Men har kuni ertalab muzqaymoq yeyman.' }, { ...SECRET, id: 's2', body: 'Men qorqaman.', isMine: true }, { ...SECRET, id: 's3', body: 'Men gitara chalaman.', closed: true, revealed: { id: 8, name: LONG_NAME } }] };
const LINK_LETTERS = { sent: [{ id: 1, code: 'abcdef', body: 'Yangi yil muborak!', anonymous: false, opened: false, status: 'waiting', expiresAt: '2027-01-05T00:00:00Z' }, { id: 2, code: 'abcdeg', body: 'Baxtli bo\'l!', anonymous: true, opened: true, status: 'opened' }], received: [{ id: 3, anonymous: false, opened: true, body: 'Salom!' }, { id: 4, anonymous: true, opened: false }] };
/** Opens a screen by its Telegram deep link (`startapp=...`) for a person with a tree. */
const deepLink = (startParam: string, ready: string, api: Record<string, { status?: number; json: unknown }>) => async (p: Page) => {
  await onboarded(p);
  await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/me': { json: LONG_TREE }, ...api });
  await p.goto(`/${launchHash(startParam)}`); await p.locator(ready).first().waitFor();
};
const byName = (page: Page, name: string) => page.locator(`[data-name="${name}"]`);
const from = (screen: string, click: string, ready: string) => async (p: Page) => {
  await SCREENS.find((s) => s.name === screen)!.open(p);
  await byName(p, click).first().click(); await byName(p, ready).first().waitFor();
};
const noTreeLetters = async (p: Page) => {
  await onboarded(p); await mockApi(p, { ...OWNED, ...EXTRA, 'GET /v1/trees/me': NO_TREE, 'GET /v1/trees/me/letters': NO_TREE, 'GET /v1/link-letters': { json: LINK_LETTERS } });
  await p.goto(`/${launchHash('letters')}`); await byName(p, 'letters.no-tree').waitFor();
};
const age = async (p: Page) => {
  await SCREENS.find((s) => s.name === 'consent')!.open(p);
  await p.route('**/v1/me/consents', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 201, json: { id: 1, created: true } }) : r.fallback()));
  for (const box of await p.getByRole('checkbox').all()) if (!(await box.isChecked())) await box.click();
  await accent(p).click(); await byName(p, 'age.screen').waitFor();
};
/** The rest of the routes, checked by the layout and accessibility gates only (no picture baselines). Together with SCREENS every route of App.tsx is here. */
export const MORE_SCREENS: ShotScreen[] = [
  { name: 'age', open: age },
  { name: 'create-quick', night: true, open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, 'GET /v1/questions': { json: { questions: QUICK_BANK } } }); await p.goto(`/${launchHash()}`); await accent(p).click(); await p.getByTestId('topic-quick').click(); await p.getByRole('radio').nth(1).click(); await byName(p, 'create.quick-back-button').waitFor(); } },
  { name: 'guess-quick', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, [`GET /v1/trees/${TREE_ID}`]: { json: { ...LONG_TREE, isOwner: false } }, [`GET /v1/trees/${TREE_ID}/quiz`]: { json: QUICK_QUIZ } }); await p.goto(`/${launchHash(`tree_${TREE_ID}`)}`); await byName(p, 'guess-intro.start-button').click(); await p.getByRole('radio').first().click(); await byName(p, 'guess-quick.back-button').waitFor(); } },
  { name: 'guess-gift-box', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, [`GET /v1/trees/${TREE_ID}`]: { json: { ...LONG_TREE, isOwner: false } }, [`GET /v1/trees/${TREE_ID}/quiz`]: { json: QUIZ }, 'GET /v1/me': { json: { id: 7, firstName: 'Dilnoza', username: null, region: null, languageCode: 'uz', hasTree: false } }, [`POST /v1/trees/${TREE_ID}/guess`]: { status: 201, json: { score: 9, correctAnswers: [], level: 'plain', guessCount: 5 } } }); await p.goto(`/${launchHash(`tree_${TREE_ID}`)}`); await accent(p).click(); await answerQuestions(p, 10); await accent(p).click(); await byName(p, 'guess-gift-box.box').waitFor(); } },
  { name: 'guess-intro', open: async (p) => { await onboarded(p); await mockApi(p, { ...OWNED, 'GET /v1/trees/me': NO_TREE, [`GET /v1/trees/${TREE_ID}`]: { json: { ...LONG_TREE, isOwner: false } }, [`GET /v1/trees/${TREE_ID}/quiz`]: { json: QUIZ } }); await p.goto(`/${launchHash(`tree_${TREE_ID}`)}`); await byName(p, 'guess-intro.start-button').waitFor(); } },
  { name: 'under-13', open: async (p) => { await age(p); await p.route('**/v1/me/age', (r) => r.fulfill({ json: { band: 'u13', allowed: false, blocked: true } })); await p.getByRole('radio').first().click(); await accent(p).click(); await byName(p, 'under-13.screen').waitFor(); } },
  { name: 'devices', open: async (p) => {
    await SCREENS.find((s) => s.name === 'settings')!.open(p);
    const at = '2026-12-20T09:00:00Z';
    await p.route('**/v1/me/sessions', (r) => r.fulfill({ json: { sessions: [{ id: 's1', platform: 'android', issuedAt: at, lastSeenAt: at, current: true }, { id: 's2', platform: 'tdesktop', issuedAt: at, lastSeenAt: at, current: false }] } }));
    await byName(p, 'settings.devices-row').click(); await byName(p, 'devices.revoke-others').waitFor(); } },
  { name: 'my-trees', open: async (p) => {
    await SCREENS.find((s) => s.name === 'home-tree')!.open(p);
    const tree = (id: string, topic: string, title: string, guessCount: number, level: string, current: boolean) => ({ id, title, topic, level, visibility: 'link', guessCount, createdAt: '2026-12-20T09:00:00Z', current });
    await p.route('**/v1/me/trees', (r) => r.fulfill({ json: { trees: [tree(TREE_ID, 'friends', LONG_TREE.title, 5, 'silver', true), tree(ROOM_ID, 'family', 'Oilam archasi', 12, 'gold', false), tree(ROOM_ID.replace('5555', '6666'), 'playful', 'Hazil archam', 0, 'plain', false)] } }));
    await byName(p, 'home.trees-button').click(); await byName(p, 'my-trees.new-button').waitFor(); } },
  { name: 'portrait', open: deepLink('portrait', '[data-name="portrait.need"]', { 'GET /v1/trees/me': { json: { id: TREE_ID, title: 'Archam' } }, [`GET /v1/trees/${TREE_ID}/portrait`]: { json: { ready: false, answers: 3, need: 5 } } }) },
  { name: 'santa-room', open: deepLink(`santa_${ROOM_ID}`, '[data-name="santa.body"]', { [`GET /v1/santa/rooms/${ROOM_ID}`]: { json: ROOM } }) },
  { name: 'santa-revealed', open: deepLink(`santa_${ROOM_ID}`, '[data-name="santa.pairs"]', { [`GET /v1/santa/rooms/${ROOM_ID}`]: { json: REVEALED } }) },
  { name: 'santa-list', open: async (p) => {
    await p.addInitScript(() => { (window as unknown as { TelegramWebviewProxy: unknown }).TelegramWebviewProxy = { postEvent: () => {} }; }); // a Telegram client that has the BackButton
    await deepLink(`santa_${ROOM_ID}`, '[data-name="santa.body"]', { [`GET /v1/santa/rooms/${ROOM_ID}`]: { json: ROOM }, 'GET /v1/santa/rooms': { json: { rooms: [{ id: ROOM_ID, title: ROOM.title, state: 'open', members: 3 }] } } })(p);
    // Telegram's own BackButton leads from the room to the list
    await p.evaluate(() => (window as unknown as { TelegramGameProxy_receiveEvent: (e: string, d: unknown) => void }).TelegramGameProxy_receiveEvent('back_button_pressed', {}));
    await byName(p, 'santa.room-open').waitFor(); } },
  { name: 'compat-list', open: deepLink('moslik', '[data-name="compat.row"]', { 'GET /v1/compat': { json: { tests: [{ id: ROOM_ID, state: 'done', score: 80, isInviter: true, createdAt: '2026-12-20T09:00:00Z' }, { id: TREE_ID, state: 'invited', score: null, isInviter: true, createdAt: '2026-12-20T09:00:00Z' }] } } }) },
  { name: 'compat-question', open: deepLink(`moslik_${TREE_ID}`, '[data-name="compat.question"]', { [`GET /v1/compat/${TREE_ID}`]: { json: { ...COMPAT, id: TREE_ID } } }) },
  // idea 31: the claim screen after the browser play (the token is a shape-valid placeholder; nothing is sent until the button)
  { name: 'guest-claim', open: deepLink(`p_${'A'.repeat(59)}`, '[data-name="guest.save"]', {}) },
  { name: 'compat-result', open: deepLink(`moslik_${TREE_ID}`, '[data-name="compat.result"]', { [`GET /v1/compat/${TREE_ID}`]: { json: { ...COMPAT, id: TREE_ID, state: 'done', score: 80, labels: ['same', 'same', 'close', 'apart', 'same', 'close', 'same', 'same', 'apart', 'close'], categories: [{ key: 'rhythm', score: 89 }, { key: 'talk', score: 78 }, { key: 'home', score: 100 }, { key: 'choices', score: 50 }] } } }) },
  { name: 'group-secrets', open: async (p) => { await deepLink('g_-100123', '[data-name="secrets.card"]', { 'GET /v1/groups/-100123/secrets': { json: SECRETS }, 'GET /v1/groups/-100123/members': { json: { members: [{ id: 8, name: LONG_NAME }, { id: 9, name: 'Dilnoza' }] } } })(p); await byName(p, 'secrets.guess-button').click(); await byName(p, 'secrets.pick-member').first().waitFor(); } },
  { name: 'letters-no-tree', open: noTreeLetters },
  { name: 'link-letter-write', open: async (p) => { await noTreeLetters(p); await byName(p, 'letters.no-tree-link-button').click(); await byName(p, 'letters.link-form').waitFor(); } },
  { name: 'link-letter-mine', open: async (p) => { await noTreeLetters(p); await byName(p, 'letters.link-mine-entry').click(); await byName(p, 'letters.link-received').waitFor(); } },
  { name: 'letter-view', open: from('letters', 'letters.item-link', 'letter-view.delete-button') },
  { name: 'write-letter', open: from('guess-result', 'guess-result.wish-button', 'write-letter.panel') },
  { name: 'ai-new', open: from('ai-hub', 'ai.kind-poem-button', 'ai-new.prompt-input') },
  { name: 'ai-new-video', open: from('ai-hub', 'ai.kind-greeting-button', 'ai-new.name-input') },
  { name: 'ai-job', open: from('ai-history', 'ai-history.job-button', 'ai-job-done.text') },
  { name: 'splash', night: true, pending: true, open: async (p) => { await onboarded(p); await p.route('**/v1/auth', () => {}); await p.goto(`/${launchHash()}`); await byName(p, 'splash.loading-text').waitFor(); } }, // the sign-in never answers: the splash stays with its loading line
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
