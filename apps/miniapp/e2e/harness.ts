import type { Page } from '@playwright/test';

// Mocked Telegram + mocked API for the flow specs. No real Telegram, no real server: this proves the Mini App's own behaviour
// (screens, requests it sends, error handling), not the initData signature (services/api tests) and not a device.
export const TREE_ID = '11111111-1111-4111-8111-111111111111';
export const bank = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, body: `Savol ${i + 1}?`, options: ['a', 'b', 'c', 'd'] }));
export const TREE = { id: TREE_ID, title: 'Anvarning archasi', topic: 'friends', level: 'plain', ownerName: 'Anvar', isOwner: true, guessCount: 2,
  ornaments: [{ displayName: 'Dilnoza', score: 9, slot: 0 }, { displayName: 'Jasur', score: 7, slot: 1 }] };

/** ARCHA.51c: what GET /v1/me/daily answers (day 3 streak, one task claimable, one claimed, one open) and GET /v1/me/referrals (counts only). */
export const DAILY = { enabled: true, day: '2026-12-15', timezone: 'Asia/Tashkent',
  gift: { claimed: false, claimable: true, needsTree: false, streak: 2, best: 5, points: 2, bonus: 1, milestones: [{ days: 3, bonus: 1 }, { days: 7, bonus: 2 }, { days: 14, bonus: 3 }, { days: 30, bonus: 5 }] },
  tasks: [
    { code: 'guess_1', target: 1, progress: 1, points: 1, state: 'claimable' },
    { code: 'friends_guessed_3', target: 3, progress: 1, points: 1, state: 'open' },
    { code: 'wish_1', target: 1, progress: 1, points: 1, state: 'claimed' },
  ] };
export const REFERRALS = { opened: 12, joined: 5, guessed: 3, treeLevels: { plain: 3, silver: 1, gold: 1, diamond: 0 }, rewards: { credited: 5, points: 5 } };

export function launchHash(startParam?: string): string {
  const init = `query_id=AAH&user=%7B%22id%22%3A7%2C%22first_name%22%3A%22Anvar%22%2C%22language_code%22%3A%22uz%22%7D&auth_date=1700000000${startParam ? `&start_param=${startParam}` : ''}&signature=c2ln&hash=00`;
  return `#tgWebAppData=${encodeURIComponent(init)}&tgWebAppVersion=8.0&tgWebAppPlatform=android&tgWebAppThemeParams=${encodeURIComponent(JSON.stringify({ bg_color: '#ffffff' }))}`;
}

/** E2E builds skip the splash concept animation (and allow the test-only `?splash=N`); set before the app reads it. */
export async function e2eMode(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__ = true;
    // no music in the tests: the tune would start on open and the browser may ask for a tap (chip); a spec can still choose it
    if (localStorage.getItem('archajon.muted') === null) localStorage.setItem('archajon.muted', '1');
  });
}

/** Language chosen and consent + age stored, so a spec starts on the screen it tests. */
export async function onboarded(page: Page) {
  await e2eMode(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem('archajon.lang')) localStorage.setItem('archajon.lang', 'uz'); // a spec's chosen look (ru) must survive
    localStorage.setItem('archajon.onboarding', JSON.stringify({ consent: true, age: '18' }));
    localStorage.setItem('archajon.muted', '1');
  });
}

export interface Seen { posts: { path: string; body: unknown }[] }
type Reply = { status?: number; json: unknown; delayMs?: number };
/** Routes /v1/* to `table` ("METHOD /v1/path" -> reply or function); anything else answers 404 NOT_FOUND. */
export async function mockApi(page: Page, table: Record<string, Reply | (() => Reply)>): Promise<Seen> {
  const seen: Seen = { posts: [] };
  await page.route('**/v1/**', async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') seen.posts.push({ path, body: req.postDataJSON() });
    // onboarding v2: the Home screen asks the server for the gate first; open unless a spec says otherwise
    const gateOpen: Reply = { json: { required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: null, privacy: null, marketing: null }, accepted: true, age: { band: '18plus', allowed: true } } };
    const hit = table[`${req.method()} ${path}`] ?? (req.method() === 'GET' && path === '/v1/me/consents' ? gateOpen : undefined);
    const reply = typeof hit === 'function' ? hit() : hit ?? { status: 404, json: { error: 'NOT_FOUND' } };
    if (reply.delayMs) await new Promise((res) => setTimeout(res, reply.delayMs));
    await r.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  return seen;
}
export const AUTH: Record<string, Reply> = { 'POST /v1/auth': { json: { token: 'sess.sig', expiresIn: 3600, user: { id: 7, firstName: 'Anvar', languageCode: 'uz', region: null, isNew: false } } } };
